/**
 * Sell-side types: the seller's mirror of the buy-side model in
 * `src/domain/types.ts`.
 *
 * The buy-side model answers "should we acquire this company, and on what
 * terms". The sell-side model answers the owner's two questions: "what is my
 * company worth" and "what do I have to fix before a buyer will pay it".
 *
 * Conventions follow the buy-side model: `uuid` columns are `Uuid`,
 * `timestamptz` columns are `Date`, `date` columns are `IsoDate`, and money is
 * `number` (a persistence layer needing exact decimals should map to a decimal
 * type). Percentages are whole numbers unless a field is documented as a
 * ratio in [0, 1].
 */

import { type IsoDate, type Uuid } from '../domain/types.js';

// ---------------------------------------------------------------------------
// Sale pipeline
// ---------------------------------------------------------------------------

/**
 * Ordered sell-side pipeline, plus the two special stages.
 *
 * Deliberately not the reverse of `DEAL_STAGES`: a seller spends most of the
 * calendar in `preparation`, long before any buyer exists, and that is exactly
 * the window where value is created or lost.
 */
export const SALE_STAGES = [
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
  'on_hold',
  'abandoned',
] as const;

export type SaleStage = (typeof SALE_STAGES)[number];

/** How the owner intends to exit. Drives buyer set, valuation weights and structure. */
export const EXIT_ROUTES = [
  'strategic_sale',
  'financial_sale',
  'management_buyout',
  'partial_stake',
  'merger',
  'undecided',
] as const;

export type ExitRoute = (typeof EXIT_ROUTES)[number];

// ---------------------------------------------------------------------------
// Earnings normalization
// ---------------------------------------------------------------------------

/**
 * Why a reported earnings figure is being adjusted.
 *
 * These are the adjustment types buyers actually see in a quality-of-earnings
 * report. Owner compensation, related-party rent and personal expenses are the
 * three that matter most for owner-managed companies, and the three most often
 * missed by owners valuing themselves off reported profit.
 */
export const ADJUSTMENT_CATEGORIES = [
  'owner_compensation',
  'related_party_rent',
  'personal_expense',
  'non_recurring',
  'discontinued_operation',
  'non_operating_result',
  'accounting_policy',
  'pro_forma',
] as const;

export type AdjustmentCategory = (typeof ADJUSTMENT_CATEGORIES)[number];

/**
 * How likely a buyer is to accept the adjustment.
 *
 * Modelled explicitly because an add-back a buyer rejects is not value: it is
 * a negotiation the seller loses late, after the price is anchored. See
 * `defensibleEbitda` in `src/sellside/normalization.ts`.
 */
export const ADJUSTMENT_DEFENSIBILITIES = ['high', 'medium', 'low'] as const;

export type AdjustmentDefensibility = (typeof ADJUSTMENT_DEFENSIBILITIES)[number];

/** A single normalization entry against reported EBITDA. */
export interface EarningsAdjustment {
  readonly id: Uuid;
  readonly mandateId: Uuid;
  category: AdjustmentCategory;
  title: string;
  /**
   * Signed effect on EBITDA in the mandate currency. Positive increases
   * adjusted EBITDA (an expense the buyer will not inherit), negative reduces
   * it (an expense the buyer will incur that the seller did not).
   */
  amount: number;
  defensibility: AdjustmentDefensibility;
  /** Why the adjustment is justified, in the words a buyer's adviser will test. */
  rationale: string;
  /** Document that evidences the adjustment; null until one is attached. */
  evidenceDocumentId: Uuid | null;
  periodStart: IsoDate;
  periodEnd: IsoDate;
  readonly createdAt: Date;
  updatedAt: Date;
}

// ---------------------------------------------------------------------------
// Valuation
// ---------------------------------------------------------------------------

export const VALUATION_METHODS = [
  'ebitda_multiple',
  'revenue_multiple',
  'discounted_cash_flow',
  'asset_based',
  'precedent_transactions',
] as const;

export type ValuationMethod = (typeof VALUATION_METHODS)[number];

/**
 * A low/base/high value triple.
 *
 * Every figure this engine produces is a range. A single-point valuation of a
 * private company communicates a precision that does not exist.
 */
export interface ValueRange {
  readonly low: number;
  readonly base: number;
  readonly high: number;
}

/**
 * A named adjustment to a valuation multiple, in turns of the multiple.
 *
 * Practitioners reason additively here — "customer concentration costs you
 * half a turn" — so modifiers add rather than compound.
 */
export interface MultipleModifier {
  readonly label: string;
  /** Turns of the multiple, e.g. -0.5 or +0.75. */
  readonly deltaMultiple: number;
  /** Where the modifier came from, e.g. a readiness dimension. */
  readonly source: string;
}

// ---------------------------------------------------------------------------
// Consideration and proceeds
// ---------------------------------------------------------------------------

/**
 * How the headline price is actually paid.
 *
 * The single largest gap between what owners think they sold for and what they
 * received. Percentages are whole numbers and must sum to 100.
 */
export interface ConsiderationStructure {
  readonly cashAtClosePercent: number;
  /** Held back against warranty claims, released after an agreed period. */
  readonly escrowPercent: number;
  /** Vendor note or deferred instalments, payable regardless of performance. */
  readonly deferredPercent: number;
  /** Contingent on post-closing performance. */
  readonly earnOutPercent: number;
}

/** Probability, in [0, 1], that each contingent slice is ultimately received. */
export interface RealizationAssumptions {
  readonly escrowRelease: number;
  readonly deferredRealization: number;
  readonly earnOutRealization: number;
}

/** Costs between the headline price and the owner's bank account. */
export interface TransactionCosts {
  /** Sell-side adviser success fee as a percentage of headline consideration. */
  readonly advisoryFeePercent: number;
  readonly legalFeeAmount: number;
  readonly otherFeeAmount: number;
  /** Applied to the gain over `taxCostBasis`. Jurisdiction-specific; see docs. */
  readonly capitalGainsTaxPercent: number;
  /** Owner's acquisition cost of the shares, used as the tax base. */
  readonly taxCostBasis: number;
}

// ---------------------------------------------------------------------------
// Exit readiness
// ---------------------------------------------------------------------------

/**
 * The dimensions a buyer forms a view on.
 *
 * Chosen to map onto what the buy-side engine already models: each dimension
 * corresponds to diligence work a buyer will do (`dd_category`) and to risks a
 * buyer will register (`risk_category`). Readiness is the seller running that
 * examination on themselves first.
 */
export const READINESS_DIMENSIONS = [
  'financial_records',
  'earnings_quality',
  'customer_concentration',
  'owner_dependency',
  'management_depth',
  'legal_corporate',
  'contracts',
  'intellectual_property',
  'tax_compliance',
  'hr_employment',
  'systems_and_data',
  'growth_story',
] as const;

export type ReadinessDimension = (typeof READINESS_DIMENSIONS)[number];

/** Readiness band derived from a weighted score. Not stored; see `readiness.ts`. */
export const READINESS_LEVELS = ['not_ready', 'early', 'progressing', 'market_ready'] as const;

export type ReadinessLevel = (typeof READINESS_LEVELS)[number];

/** How hard a finding is to fix. Drives sequencing and the realistic exit date. */
export const REMEDIATION_EFFORTS = ['quick_win', 'moderate', 'major', 'structural'] as const;

export type RemediationEffort = (typeof REMEDIATION_EFFORTS)[number];

/**
 * Something a buyer will find, expressed before the buyer finds it.
 *
 * A finding is the join between analysis and action: it carries the valuation
 * consequence (`multipleImpact`), the fix (`remediation`) and the teaching
 * moment (`lessonId`).
 */
export interface ReadinessFinding {
  readonly id: Uuid;
  readonly mandateId: Uuid;
  dimension: ReadinessDimension;
  title: string;
  /** What the buyer will conclude, stated plainly. */
  observation: string;
  /**
   * Effect on the achievable EBITDA multiple in turns, at most 0. Findings
   * reduce value; upside lives in `RemediationAction.expectedUplift`.
   */
  multipleImpact: number;
  /** What to do about it. Null when the finding is informational only. */
  remediation: string | null;
  effort: RemediationEffort;
  /** Working months to resolve, used to compute the earliest credible exit. */
  estimatedMonths: number;
  /** Curriculum module that explains this finding; null when none applies. */
  lessonId: string | null;
  resolved: boolean;
  readonly createdAt: Date;
  updatedAt: Date;
}

/** A prioritised fix, with the value it is expected to unlock. */
export interface RemediationAction {
  readonly findingId: Uuid;
  readonly title: string;
  readonly effort: RemediationEffort;
  readonly estimatedMonths: number;
  /** Turns of multiple recovered if the fix lands, at least 0. */
  readonly expectedUplift: number;
  /** Probability in [0, 1] that the fix lands before the sale process starts. */
  readonly likelihood: number;
}

// ---------------------------------------------------------------------------
// Mandate
// ---------------------------------------------------------------------------

/**
 * One owner's sale process, from first thought to post-closing.
 *
 * The sell-side counterpart of `Deal`. A mandate belongs to the seller and
 * outlives any individual buyer conversation.
 */
export interface SaleMandate {
  readonly id: Uuid;
  /** Human-readable mandate identifier, e.g. SM-2026-014. */
  code: string;
  /** The company being sold; reuses the buy-side company record. */
  companyId: Uuid;
  stage: SaleStage;
  /** Stage the mandate was in before being put on hold; set only while on hold. */
  previousStage: SaleStage | null;
  exitRoute: ExitRoute;
  currency: string;
  /** Owner's own expectation, recorded before analysis so the gap is visible. */
  ownerPriceExpectation: number | null;
  /** Date the owner would like to have closed by; null when open-ended. */
  targetCloseDate: IsoDate | null;
  stageEnteredAt: Date;
  readonly createdAt: Date;
  updatedAt: Date;
}
