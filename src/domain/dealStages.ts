/**
 * Deal stage state machine.
 *
 * The main pipeline moves strictly forward, one stage at a time. Any stage
 * before integration can be put on hold or dropped. A deal on hold resumes
 * exactly where it left off, or is dropped. `integration` and `dropped` are
 * terminal.
 *
 * `transition` is a pure function: it never mutates the input deal and
 * returns a `TransitionResult` instead of throwing, so callers can surface
 * guard reasons to users and audit logs.
 */

import { type Deal, type DealStage } from './types.js';

/** Ordered main pipeline, excluding the special stages `on_hold` and `dropped`. */
export const PIPELINE_STAGES: readonly DealStage[] = [
  'sourcing',
  'screening',
  'indicative_offer',
  'due_diligence',
  'negotiation',
  'signing',
  'closing',
  'integration',
];

/** Stages a deal can be put on hold from, and resumed back to. */
const HOLDABLE_STAGES: readonly DealStage[] = [
  'sourcing',
  'screening',
  'indicative_offer',
  'due_diligence',
  'negotiation',
  'signing',
  'closing',
];

/** Stages with no outgoing transitions. */
export const TERMINAL_STAGES: readonly DealStage[] = ['integration', 'dropped'];

/**
 * Complete transition map. A transition is permitted only if the target is
 * listed here for the current stage; `transition` applies further guards for
 * resuming from hold.
 */
export const ALLOWED_TRANSITIONS: Readonly<Record<DealStage, readonly DealStage[]>> = {
  sourcing: ['screening', 'on_hold', 'dropped'],
  screening: ['indicative_offer', 'on_hold', 'dropped'],
  indicative_offer: ['due_diligence', 'on_hold', 'dropped'],
  due_diligence: ['negotiation', 'on_hold', 'dropped'],
  negotiation: ['signing', 'on_hold', 'dropped'],
  signing: ['closing', 'on_hold', 'dropped'],
  closing: ['integration', 'on_hold', 'dropped'],
  integration: [],
  on_hold: [...HOLDABLE_STAGES, 'dropped'],
  dropped: [],
};

export function isTerminalStage(stage: DealStage): boolean {
  return TERMINAL_STAGES.includes(stage);
}

/** Targets permitted by the transition map for the given stage. */
export function allowedTargets(stage: DealStage): readonly DealStage[] {
  return ALLOWED_TRANSITIONS[stage];
}

/** True if the transition map permits `from` to `to`. Does not apply resume guards. */
export function canTransition(from: DealStage, to: DealStage): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

/** Machine-readable reason a transition was refused. */
export type TransitionBlockCode =
  'terminal_stage' | 'same_stage' | 'transition_not_allowed' | 'resume_stage_mismatch';

export interface TransitionSuccess {
  readonly ok: true;
  readonly from: DealStage;
  readonly to: DealStage;
  /** Copy of the input deal with the transition applied. The input is not mutated. */
  readonly deal: Deal;
}

export interface TransitionBlocked {
  readonly ok: false;
  readonly code: TransitionBlockCode;
  /** Human-readable explanation of the guard that refused the transition. */
  readonly reason: string;
}

export type TransitionResult = TransitionSuccess | TransitionBlocked;

/**
 * Attempt to move a deal to `target`.
 *
 * On success the returned deal has `stage`, `previousStage`, `stageEnteredAt`
 * and `updatedAt` updated; `previousStage` records the held-from stage when
 * moving to `on_hold` and is null otherwise. `at` defaults to the current
 * time and exists so callers and tests can supply a deterministic clock.
 */
export function transition(deal: Deal, target: DealStage, at: Date = new Date()): TransitionResult {
  const from = deal.stage;

  if (isTerminalStage(from)) {
    return blocked(
      'terminal_stage',
      `Deal ${deal.code} is in terminal stage "${from}"; no further transitions are allowed.`,
    );
  }

  if (target === from) {
    return blocked('same_stage', `Deal ${deal.code} is already in stage "${from}".`);
  }

  if (!canTransition(from, target)) {
    return blocked(
      'transition_not_allowed',
      `Cannot move deal ${deal.code} from "${from}" to "${target}". ` +
        `Allowed targets: ${formatStageList(ALLOWED_TRANSITIONS[from])}.`,
    );
  }

  if (from === 'on_hold' && target !== 'dropped') {
    if (deal.previousStage === null) {
      return blocked(
        'resume_stage_mismatch',
        `Deal ${deal.code} is on hold but has no recorded previous stage; it can only be dropped.`,
      );
    }
    if (deal.previousStage !== target) {
      return blocked(
        'resume_stage_mismatch',
        `Deal ${deal.code} was put on hold in stage "${deal.previousStage}" ` +
          `and must resume there, not in "${target}".`,
      );
    }
  }

  const next: Deal = {
    ...deal,
    stage: target,
    previousStage: target === 'on_hold' ? from : null,
    stageEnteredAt: at,
    updatedAt: at,
  };

  return { ok: true, from, to: target, deal: next };
}

function blocked(code: TransitionBlockCode, reason: string): TransitionBlocked {
  return { ok: false, code, reason };
}

function formatStageList(stages: readonly DealStage[]): string {
  return stages.map((stage) => `"${stage}"`).join(', ');
}
