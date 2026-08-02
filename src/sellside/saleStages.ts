/**
 * Sale mandate stage machine.
 *
 * Mirrors `src/domain/dealStages.ts` in shape — pure functions, result objects
 * instead of exceptions, an explicit transition map — but not in rules. Two
 * differences matter:
 *
 * 1. The early stages are not strictly forward. A mandate loops between
 *    `preparation` and `valuation` for as long as the owner keeps fixing
 *    things and re-pricing, which is the behaviour the product is designed to
 *    encourage.
 * 2. `due_diligence` can fall back to `agreement_negotiation` and a buyer
 *    conversation can collapse back to `buyer_outreach` without the mandate
 *    dying. In a sale, losing a buyer is a normal event, not a terminal one.
 */

import { type SaleMandate, type SaleStage } from './types.js';

/** Ordered main pipeline, excluding the special stages `on_hold` and `abandoned`. */
export const SALE_PIPELINE_STAGES: readonly SaleStage[] = [
  'preparation',
  'valuation',
  'materials',
  'buyer_outreach',
  'indications',
  'management_meetings',
  'letter_of_intent',
  'due_diligence',
  'agreement_negotiation',
  'signing',
  'closing',
  'post_closing',
];

/** Stages a mandate can be put on hold from, and resumed back to. */
const HOLDABLE_STAGES: readonly SaleStage[] = [
  'preparation',
  'valuation',
  'materials',
  'buyer_outreach',
  'indications',
  'management_meetings',
  'letter_of_intent',
  'due_diligence',
  'agreement_negotiation',
  'signing',
  'closing',
];

/** Stages with no outgoing transitions. */
export const TERMINAL_SALE_STAGES: readonly SaleStage[] = ['post_closing', 'abandoned'];

/**
 * Complete transition map.
 *
 * Backward edges are deliberate and enumerated rather than blanket-allowed:
 * each one represents a real event (a buyer withdraws, diligence reopens a
 * term, the owner returns to preparation after a disappointing round).
 */
export const ALLOWED_SALE_TRANSITIONS: Readonly<Record<SaleStage, readonly SaleStage[]>> = {
  preparation: ['valuation', 'on_hold', 'abandoned'],
  // Back to preparation is the core product loop: price it, see the gap, fix it.
  valuation: ['preparation', 'materials', 'on_hold', 'abandoned'],
  materials: ['valuation', 'buyer_outreach', 'on_hold', 'abandoned'],
  buyer_outreach: ['indications', 'on_hold', 'abandoned'],
  // No indications at the asking price sends the owner back to prepare or re-price.
  indications: ['management_meetings', 'buyer_outreach', 'valuation', 'on_hold', 'abandoned'],
  management_meetings: ['letter_of_intent', 'buyer_outreach', 'on_hold', 'abandoned'],
  // A signed LOI that dies returns the mandate to the buyer list, not to zero.
  letter_of_intent: ['due_diligence', 'buyer_outreach', 'on_hold', 'abandoned'],
  due_diligence: ['agreement_negotiation', 'buyer_outreach', 'on_hold', 'abandoned'],
  // Confirmatory diligence reopening a term is routine.
  agreement_negotiation: ['signing', 'due_diligence', 'buyer_outreach', 'on_hold', 'abandoned'],
  signing: ['closing', 'on_hold', 'abandoned'],
  closing: ['post_closing', 'on_hold'],
  post_closing: [],
  on_hold: [...HOLDABLE_STAGES, 'abandoned'],
  abandoned: [],
};

export function isTerminalSaleStage(stage: SaleStage): boolean {
  return TERMINAL_SALE_STAGES.includes(stage);
}

/** Targets permitted by the transition map for the given stage. */
export function allowedSaleTargets(stage: SaleStage): readonly SaleStage[] {
  return ALLOWED_SALE_TRANSITIONS[stage];
}

/** True if the transition map permits `from` to `to`. Does not apply resume guards. */
export function canTransitionSale(from: SaleStage, to: SaleStage): boolean {
  return ALLOWED_SALE_TRANSITIONS[from].includes(to);
}

/**
 * Stages from which a buyer is already engaged.
 *
 * Used to gate actions that must not happen once a company is in the market:
 * changing the valuation basis, editing normalization adjustments or rewriting
 * the information memorandum after buyers have relied on it.
 */
export const IN_MARKET_STAGES: readonly SaleStage[] = [
  'buyer_outreach',
  'indications',
  'management_meetings',
  'letter_of_intent',
  'due_diligence',
  'agreement_negotiation',
  'signing',
  'closing',
];

/** True once the company has been shown to buyers. */
export function isInMarket(stage: SaleStage): boolean {
  return IN_MARKET_STAGES.includes(stage);
}

/** Machine-readable reason a transition was refused. */
export type SaleTransitionBlockCode =
  'terminal_stage' | 'same_stage' | 'transition_not_allowed' | 'resume_stage_mismatch';

export interface SaleTransitionSuccess {
  readonly ok: true;
  readonly from: SaleStage;
  readonly to: SaleStage;
  /** Copy of the input mandate with the transition applied. The input is not mutated. */
  readonly mandate: SaleMandate;
}

export interface SaleTransitionBlocked {
  readonly ok: false;
  readonly code: SaleTransitionBlockCode;
  /** Human-readable explanation of the guard that refused the transition. */
  readonly reason: string;
}

export type SaleTransitionResult = SaleTransitionSuccess | SaleTransitionBlocked;

/**
 * Attempt to move a mandate to `target`.
 *
 * On success the returned mandate has `stage`, `previousStage`,
 * `stageEnteredAt` and `updatedAt` updated; `previousStage` records the
 * held-from stage when moving to `on_hold` and is null otherwise. `at`
 * defaults to the current time and exists so callers and tests can supply a
 * deterministic clock.
 */
export function transitionSale(
  mandate: SaleMandate,
  target: SaleStage,
  at: Date = new Date(),
): SaleTransitionResult {
  const from = mandate.stage;

  if (isTerminalSaleStage(from)) {
    return blocked(
      'terminal_stage',
      `Mandate ${mandate.code} is in terminal stage "${from}"; no further transitions are allowed.`,
    );
  }

  if (target === from) {
    return blocked('same_stage', `Mandate ${mandate.code} is already in stage "${from}".`);
  }

  if (!canTransitionSale(from, target)) {
    return blocked(
      'transition_not_allowed',
      `Cannot move mandate ${mandate.code} from "${from}" to "${target}". ` +
        `Allowed targets: ${formatStageList(ALLOWED_SALE_TRANSITIONS[from])}.`,
    );
  }

  if (from === 'on_hold' && target !== 'abandoned') {
    if (mandate.previousStage === null) {
      return blocked(
        'resume_stage_mismatch',
        `Mandate ${mandate.code} is on hold but has no recorded previous stage; ` +
          `it can only be abandoned.`,
      );
    }
    if (mandate.previousStage !== target) {
      return blocked(
        'resume_stage_mismatch',
        `Mandate ${mandate.code} was put on hold in stage "${mandate.previousStage}" ` +
          `and must resume there, not in "${target}".`,
      );
    }
  }

  const next: SaleMandate = {
    ...mandate,
    stage: target,
    previousStage: target === 'on_hold' ? from : null,
    stageEnteredAt: at,
    updatedAt: at,
  };

  return { ok: true, from, to: target, mandate: next };
}

function blocked(code: SaleTransitionBlockCode, reason: string): SaleTransitionBlocked {
  return { ok: false, code, reason };
}

function formatStageList(stages: readonly SaleStage[]): string {
  return stages.map((stage) => `"${stage}"`).join(', ');
}
