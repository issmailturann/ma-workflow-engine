import { describe, expect, it } from 'vitest';

import {
  ALLOWED_TRANSITIONS,
  DEAL_STAGES,
  PIPELINE_STAGES,
  TERMINAL_STAGES,
  allowedTargets,
  canTransition,
  isTerminalStage,
  transition,
  type Deal,
  type DealStage,
  type TransitionResult,
  type TransitionSuccess,
} from '../src/index.js';

const T0 = new Date('2026-03-02T09:00:00Z');
const T1 = new Date('2026-03-09T09:00:00Z');

function makeDeal(stage: DealStage, previousStage: DealStage | null = null): Deal {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    code: 'TST-2026-001',
    name: 'Project Test',
    targetCompanyId: '00000000-0000-4000-8000-000000000002',
    stage,
    previousStage,
    enterpriseValue: 10_000_000,
    currency: 'EUR',
    summary: null,
    stageEnteredAt: T0,
    createdAt: T0,
    updatedAt: T0,
  };
}

function expectOk(result: TransitionResult): TransitionSuccess {
  if (!result.ok) {
    throw new Error(`expected transition to succeed, got: ${result.reason}`);
  }
  return result;
}

describe('transition map', () => {
  it('covers every stage', () => {
    for (const stage of DEAL_STAGES) {
      expect(ALLOWED_TRANSITIONS[stage]).toBeDefined();
    }
  });

  it('contains exactly the expected number of allowed pairs', () => {
    const total = DEAL_STAGES.reduce((sum, stage) => sum + ALLOWED_TRANSITIONS[stage].length, 0);
    // 7 pre-integration stages with 3 targets each, plus 8 targets from on_hold.
    expect(total).toBe(29);
  });

  it('only lists valid stages as targets', () => {
    for (const stage of DEAL_STAGES) {
      for (const target of ALLOWED_TRANSITIONS[stage]) {
        expect(DEAL_STAGES).toContain(target);
      }
    }
  });

  it('gives terminal stages no outgoing transitions', () => {
    for (const stage of TERMINAL_STAGES) {
      expect(allowedTargets(stage)).toHaveLength(0);
      expect(isTerminalStage(stage)).toBe(true);
    }
  });
});

describe('valid transitions', () => {
  it('accepts every pair permitted by the map', () => {
    for (const from of DEAL_STAGES) {
      for (const to of ALLOWED_TRANSITIONS[from]) {
        // Resuming from hold requires the recorded previous stage to match.
        const previousStage = from === 'on_hold' && to !== 'dropped' ? to : null;
        const result = transition(makeDeal(from, previousStage), to, T1);
        const success = expectOk(result);
        expect(success.from).toBe(from);
        expect(success.to).toBe(to);
        expect(success.deal.stage).toBe(to);
      }
    }
  });

  it('walks the full pipeline from sourcing to integration', () => {
    let deal = makeDeal('sourcing');
    for (const next of PIPELINE_STAGES.slice(1)) {
      deal = expectOk(transition(deal, next, T1)).deal;
    }
    expect(deal.stage).toBe('integration');
    expect(isTerminalStage(deal.stage)).toBe(true);
  });

  it('updates stageEnteredAt and updatedAt to the supplied clock', () => {
    const success = expectOk(transition(makeDeal('sourcing'), 'screening', T1));
    expect(success.deal.stageEnteredAt).toBe(T1);
    expect(success.deal.updatedAt).toBe(T1);
    expect(success.deal.previousStage).toBeNull();
  });

  it('does not mutate the input deal', () => {
    const deal = Object.freeze(makeDeal('sourcing'));
    const success = expectOk(transition(deal, 'screening', T1));
    expect(deal.stage).toBe('sourcing');
    expect(deal.updatedAt).toBe(T0);
    expect(success.deal).not.toBe(deal);
  });
});

describe('invalid transitions', () => {
  it('blocks every pair the map does not permit', () => {
    for (const from of DEAL_STAGES) {
      for (const to of DEAL_STAGES) {
        if (canTransition(from, to)) {
          continue;
        }
        const result = transition(makeDeal(from), to, T1);
        expect(result.ok).toBe(false);
      }
    }
  });

  it('blocks skipping stages forward', () => {
    const result = transition(makeDeal('due_diligence'), 'signing', T1);
    expect(result).toMatchObject({ ok: false, code: 'transition_not_allowed' });
    if (!result.ok) {
      expect(result.reason).toContain('due_diligence');
      expect(result.reason).toContain('signing');
    }
  });

  it('blocks moving backward', () => {
    const result = transition(makeDeal('negotiation'), 'screening', T1);
    expect(result).toMatchObject({ ok: false, code: 'transition_not_allowed' });
  });

  it('blocks staying in the same stage', () => {
    const result = transition(makeDeal('screening'), 'screening', T1);
    expect(result).toMatchObject({ ok: false, code: 'same_stage' });
  });
});

describe('terminal stages', () => {
  it('blocks every transition out of integration', () => {
    for (const to of DEAL_STAGES) {
      const result = transition(makeDeal('integration'), to, T1);
      expect(result).toMatchObject({ ok: false, code: 'terminal_stage' });
    }
  });

  it('blocks every transition out of dropped', () => {
    for (const to of DEAL_STAGES) {
      const result = transition(makeDeal('dropped'), to, T1);
      expect(result).toMatchObject({ ok: false, code: 'terminal_stage' });
    }
  });
});

describe('hold and resume', () => {
  it('records the held-from stage when moving to on_hold', () => {
    const success = expectOk(transition(makeDeal('due_diligence'), 'on_hold', T1));
    expect(success.deal.stage).toBe('on_hold');
    expect(success.deal.previousStage).toBe('due_diligence');
  });

  it('resumes to the held-from stage and clears previousStage', () => {
    const held = expectOk(transition(makeDeal('due_diligence'), 'on_hold', T1)).deal;
    const resumed = expectOk(transition(held, 'due_diligence', T1)).deal;
    expect(resumed.stage).toBe('due_diligence');
    expect(resumed.previousStage).toBeNull();
  });

  it('refuses to resume to a different stage', () => {
    const result = transition(makeDeal('on_hold', 'due_diligence'), 'negotiation', T1);
    expect(result).toMatchObject({ ok: false, code: 'resume_stage_mismatch' });
    if (!result.ok) {
      expect(result.reason).toContain('due_diligence');
    }
  });

  it('refuses to resume when no previous stage is recorded', () => {
    const result = transition(makeDeal('on_hold', null), 'screening', T1);
    expect(result).toMatchObject({ ok: false, code: 'resume_stage_mismatch' });
  });

  it('allows dropping a deal that is on hold', () => {
    const success = expectOk(transition(makeDeal('on_hold', 'negotiation'), 'dropped', T1));
    expect(success.deal.stage).toBe('dropped');
    expect(success.deal.previousStage).toBeNull();
  });

  it('can hold and resume at every pre-integration stage', () => {
    for (const stage of PIPELINE_STAGES.filter((s) => s !== 'integration')) {
      const held = expectOk(transition(makeDeal(stage), 'on_hold', T1)).deal;
      const resumed = expectOk(transition(held, stage, T1)).deal;
      expect(resumed.stage).toBe(stage);
    }
  });
});
