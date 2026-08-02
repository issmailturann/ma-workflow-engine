import { describe, expect, it } from 'vitest';

import {
  ALLOWED_SALE_TRANSITIONS,
  SALE_PIPELINE_STAGES,
  SALE_STAGES,
  TERMINAL_SALE_STAGES,
  allowedSaleTargets,
  canTransitionSale,
  isInMarket,
  isTerminalSaleStage,
  transitionSale,
  type SaleMandate,
  type SaleStage,
  type SaleTransitionResult,
  type SaleTransitionSuccess,
} from '../src/index.js';

const T0 = new Date('2026-03-02T09:00:00Z');
const T1 = new Date('2026-03-09T09:00:00Z');

function makeMandate(stage: SaleStage, previousStage: SaleStage | null = null): SaleMandate {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    code: 'SM-2026-001',
    companyId: '00000000-0000-4000-8000-000000000002',
    stage,
    previousStage,
    exitRoute: 'strategic_sale',
    currency: 'EUR',
    ownerPriceExpectation: 12_000_000,
    targetCloseDate: '2027-06-30',
    stageEnteredAt: T0,
    createdAt: T0,
    updatedAt: T0,
  };
}

function expectOk(result: SaleTransitionResult): SaleTransitionSuccess {
  if (!result.ok) {
    throw new Error(`expected transition to succeed, got: ${result.reason}`);
  }
  return result;
}

describe('sale transition map', () => {
  it('covers every stage', () => {
    for (const stage of SALE_STAGES) {
      expect(ALLOWED_SALE_TRANSITIONS[stage]).toBeDefined();
    }
  });

  it('only lists valid stages as targets', () => {
    for (const stage of SALE_STAGES) {
      for (const target of ALLOWED_SALE_TRANSITIONS[stage]) {
        expect(SALE_STAGES).toContain(target);
      }
    }
  });

  it('never lists a stage as its own target', () => {
    for (const stage of SALE_STAGES) {
      expect(ALLOWED_SALE_TRANSITIONS[stage]).not.toContain(stage);
    }
  });

  it('gives terminal stages no outgoing transitions', () => {
    for (const stage of TERMINAL_SALE_STAGES) {
      expect(allowedSaleTargets(stage)).toEqual([]);
      expect(isTerminalSaleStage(stage)).toBe(true);
    }
  });

  it('lets every non-terminal pipeline stage reach the next one', () => {
    for (const [index, stage] of SALE_PIPELINE_STAGES.entries()) {
      const next = SALE_PIPELINE_STAGES[index + 1];
      if (next === undefined) {
        continue;
      }
      expect(canTransitionSale(stage, next)).toBe(true);
    }
  });

  it('allows abandoning from every stage except closing and the terminal ones', () => {
    for (const stage of SALE_PIPELINE_STAGES) {
      if (stage === 'closing' || isTerminalSaleStage(stage)) {
        continue;
      }
      expect(canTransitionSale(stage, 'abandoned')).toBe(true);
    }
  });

  it('does not allow abandoning once the deal has been signed and is closing', () => {
    // Between signing and closing the seller is contractually committed; walking
    // away is a legal event, not a workflow transition.
    expect(canTransitionSale('closing', 'abandoned')).toBe(false);
  });
});

describe('preparation loop', () => {
  it('lets valuation fall back to preparation', () => {
    expect(canTransitionSale('valuation', 'preparation')).toBe(true);
  });

  it('lets weak indications send the owner back to re-price', () => {
    expect(canTransitionSale('indications', 'valuation')).toBe(true);
  });

  it('lets a dead letter of intent return to the buyer list rather than to zero', () => {
    expect(canTransitionSale('letter_of_intent', 'buyer_outreach')).toBe(true);
    expect(canTransitionSale('due_diligence', 'buyer_outreach')).toBe(true);
  });

  it('lets confirmatory diligence reopen from agreement negotiation', () => {
    expect(canTransitionSale('agreement_negotiation', 'due_diligence')).toBe(true);
  });
});

describe('transitionSale', () => {
  it('advances a mandate and stamps the clock', () => {
    const result = expectOk(transitionSale(makeMandate('preparation'), 'valuation', T1));
    expect(result.mandate.stage).toBe('valuation');
    expect(result.mandate.previousStage).toBeNull();
    expect(result.mandate.stageEnteredAt).toEqual(T1);
    expect(result.mandate.updatedAt).toEqual(T1);
  });

  it('does not mutate the input mandate', () => {
    const mandate = makeMandate('preparation');
    transitionSale(mandate, 'valuation', T1);
    expect(mandate.stage).toBe('preparation');
    expect(mandate.updatedAt).toEqual(T0);
  });

  it('records the held-from stage when going on hold', () => {
    const result = expectOk(transitionSale(makeMandate('due_diligence'), 'on_hold', T1));
    expect(result.mandate.stage).toBe('on_hold');
    expect(result.mandate.previousStage).toBe('due_diligence');
  });

  it('resumes only into the held-from stage', () => {
    const held = makeMandate('on_hold', 'materials');
    expect(expectOk(transitionSale(held, 'materials', T1)).mandate.stage).toBe('materials');

    const wrong = transitionSale(held, 'buyer_outreach', T1);
    expect(wrong.ok).toBe(false);
    if (!wrong.ok) {
      expect(wrong.code).toBe('resume_stage_mismatch');
    }
  });

  it('clears previousStage when resuming', () => {
    const held = makeMandate('on_hold', 'materials');
    expect(expectOk(transitionSale(held, 'materials', T1)).mandate.previousStage).toBeNull();
  });

  it('allows only abandonment when a held mandate has no recorded previous stage', () => {
    const orphaned = makeMandate('on_hold', null);

    const resume = transitionSale(orphaned, 'preparation', T1);
    expect(resume.ok).toBe(false);
    if (!resume.ok) {
      expect(resume.code).toBe('resume_stage_mismatch');
    }

    expect(expectOk(transitionSale(orphaned, 'abandoned', T1)).mandate.stage).toBe('abandoned');
  });

  it('refuses transitions out of terminal stages', () => {
    for (const stage of TERMINAL_SALE_STAGES) {
      const result = transitionSale(makeMandate(stage), 'preparation', T1);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.code).toBe('terminal_stage');
      }
    }
  });

  it('refuses a transition to the current stage', () => {
    const result = transitionSale(makeMandate('materials'), 'materials', T1);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('same_stage');
    }
  });

  it('refuses a skipped stage and names the allowed targets', () => {
    const result = transitionSale(makeMandate('preparation'), 'signing', T1);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('transition_not_allowed');
      expect(result.reason).toContain('"valuation"');
    }
  });

  it('walks the full pipeline end to end', () => {
    let mandate = makeMandate('preparation');
    for (const [index, stage] of SALE_PIPELINE_STAGES.entries()) {
      const next = SALE_PIPELINE_STAGES[index + 1];
      if (next === undefined) {
        continue;
      }
      expect(mandate.stage).toBe(stage);
      mandate = expectOk(transitionSale(mandate, next, T1)).mandate;
    }
    expect(mandate.stage).toBe('post_closing');
    expect(isTerminalSaleStage(mandate.stage)).toBe(true);
  });
});

describe('isInMarket', () => {
  it('is false while the owner is still preparing', () => {
    expect(isInMarket('preparation')).toBe(false);
    expect(isInMarket('valuation')).toBe(false);
    expect(isInMarket('materials')).toBe(false);
  });

  it('is true from first buyer contact through closing', () => {
    expect(isInMarket('buyer_outreach')).toBe(true);
    expect(isInMarket('due_diligence')).toBe(true);
    expect(isInMarket('closing')).toBe(true);
  });

  it('is false again after closing', () => {
    expect(isInMarket('post_closing')).toBe(false);
  });
});
