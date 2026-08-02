/**
 * Earnings normalization: reported EBITDA to adjusted EBITDA.
 *
 * This is the step where owner-managed companies gain or lose the most value,
 * and the step owners most often skip. A company reporting 1.0m of EBITDA with
 * 400k of genuine add-backs is a 1.4m company; priced off reported profit at a
 * 5x multiple, the owner leaves 2m on the table.
 *
 * The engine reports three figures rather than one:
 *
 * - `reportedEbitda`  — what the statutory accounts say.
 * - `adjustedEbitda`  — every adjustment the seller claims.
 * - `defensibleEbitda` — adjustments weighted by how likely a buyer accepts
 *   them.
 *
 * `defensibleEbitda` is the honest basis for valuation. Pricing off
 * `adjustedEbitda` produces a number the seller cannot hold in diligence, and
 * a re-trade three months into an exclusive process is far more expensive than
 * a lower opening expectation.
 *
 * All functions are pure.
 */

import { defaultConfig } from '../config.js';
import {
  ADJUSTMENT_CATEGORIES,
  type AdjustmentCategory,
  type AdjustmentDefensibility,
  type EarningsAdjustment,
} from './types.js';

/** Weight applied to each adjustment when computing defensible earnings. */
function defensibilityWeight(defensibility: AdjustmentDefensibility, mediumWeight: number): number {
  switch (defensibility) {
    case 'high':
      return 1;
    case 'medium':
      return mediumWeight;
    case 'low':
      return 0;
  }
}

export interface NormalizationResult {
  readonly reportedEbitda: number;
  /** Reported EBITDA plus every adjustment, regardless of defensibility. */
  readonly adjustedEbitda: number;
  /** Reported EBITDA plus defensibility-weighted adjustments. */
  readonly defensibleEbitda: number;
  /** Sum of all adjustments; `adjustedEbitda - reportedEbitda`. */
  readonly totalAdjustment: number;
  /**
   * Value the seller is claiming but cannot yet evidence:
   * `adjustedEbitda - defensibleEbitda`. The size of the argument the seller
   * will have with the buyer's quality-of-earnings adviser.
   */
  readonly atRiskAdjustment: number;
  readonly byCategory: Readonly<Record<AdjustmentCategory, number>>;
  readonly byDefensibility: Readonly<Record<AdjustmentDefensibility, number>>;
  /** Adjustments with no `evidenceDocumentId`, in descending order of amount. */
  readonly unevidenced: readonly EarningsAdjustment[];
}

/**
 * Normalize reported EBITDA over a set of adjustments.
 *
 * Throws `RangeError` when `reportedEbitda` is not finite; adjustment amounts
 * are validated the same way because both usually arrive from extracted
 * documents or user input rather than from trusted internal calculation.
 */
export function normalizeEarnings(
  reportedEbitda: number,
  adjustments: readonly EarningsAdjustment[],
  mediumWeight: number = defaultConfig.mediumDefensibilityWeight,
): NormalizationResult {
  if (!Number.isFinite(reportedEbitda)) {
    throw new RangeError(`reportedEbitda must be a finite number, received ${reportedEbitda}`);
  }
  if (!Number.isFinite(mediumWeight) || mediumWeight < 0 || mediumWeight > 1) {
    throw new RangeError(`mediumWeight must be between 0 and 1, received ${mediumWeight}`);
  }

  const byCategory = emptyCategoryTotals();
  const byDefensibility: Record<AdjustmentDefensibility, number> = { high: 0, medium: 0, low: 0 };

  let totalAdjustment = 0;
  let weightedAdjustment = 0;

  for (const adjustment of adjustments) {
    if (!Number.isFinite(adjustment.amount)) {
      throw new RangeError(
        `adjustment "${adjustment.title}" must have a finite amount, received ${adjustment.amount}`,
      );
    }
    totalAdjustment += adjustment.amount;
    byCategory[adjustment.category] += adjustment.amount;
    byDefensibility[adjustment.defensibility] += adjustment.amount;
    weightedAdjustment +=
      adjustment.amount * defensibilityWeight(adjustment.defensibility, mediumWeight);
  }

  const adjustedEbitda = reportedEbitda + totalAdjustment;
  const defensibleEbitda = reportedEbitda + weightedAdjustment;

  const unevidenced = adjustments
    .filter((adjustment) => adjustment.evidenceDocumentId === null)
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));

  return {
    reportedEbitda,
    adjustedEbitda,
    defensibleEbitda,
    totalAdjustment,
    atRiskAdjustment: adjustedEbitda - defensibleEbitda,
    byCategory,
    byDefensibility,
    unevidenced,
  };
}

/**
 * Share of adjusted EBITDA that comes from adjustments rather than reported
 * profit, as a ratio in [0, 1] — or null when adjusted EBITDA is zero or
 * negative, where the ratio carries no meaning.
 *
 * A useful credibility signal: above roughly 0.3, buyers stop treating the
 * add-back schedule as housekeeping and start treating it as the main event.
 */
export function adjustmentDensity(result: NormalizationResult): number | null {
  if (result.adjustedEbitda <= 0) {
    return null;
  }
  return Math.abs(result.totalAdjustment) / result.adjustedEbitda;
}

/** A category of adjustment a buyer's adviser tends to challenge first. */
export interface AdjustmentChallenge {
  readonly category: AdjustmentCategory;
  readonly amount: number;
  /** What the buyer's adviser will ask for. */
  readonly expectedChallenge: string;
}

/**
 * Standing challenges by adjustment category.
 *
 * Deliberately hard-coded rather than generated: these are the questions asked
 * in every quality-of-earnings review, and a seller who has an answer ready
 * for each keeps the multiple they opened with.
 */
const CATEGORY_CHALLENGES: Readonly<Record<AdjustmentCategory, string>> = {
  owner_compensation:
    'Evidence of the market rate for the role, from a salary benchmark or the cost of the ' +
    'manager who will actually replace the owner.',
  related_party_rent:
    'An independent valuation of the market rent, and confirmation the lease will continue ' +
    'on arm’s-length terms after closing.',
  personal_expense:
    'A line-by-line schedule tied to the general ledger, not a summary. Expect every item ' +
    'without an invoice to be rejected.',
  non_recurring:
    'Proof the item genuinely will not recur. Items described as one-off in more than one ' +
    'year are treated as operating cost.',
  discontinued_operation:
    'Evidence the operation is closed or sold, and that its overhead allocation has been ' +
    'removed from the continuing business as well.',
  non_operating_result:
    'Confirmation the asset generating the result is excluded from the transaction perimeter.',
  accounting_policy:
    'A reconciliation to the buyer’s own policy, and confirmation the change is applied ' +
    'to every comparative period shown.',
  pro_forma:
    'Realised evidence of the change, such as invoiced months at the new price. Forecast ' +
    'pro-forma adjustments are rarely accepted.',
};

/**
 * The challenges a seller should prepare for, ordered by amount at stake.
 *
 * Only categories with a non-zero net adjustment appear.
 */
export function anticipatedChallenges(result: NormalizationResult): readonly AdjustmentChallenge[] {
  return ADJUSTMENT_CATEGORIES.filter((category) => result.byCategory[category] !== 0)
    .map((category) => ({
      category,
      amount: result.byCategory[category],
      expectedChallenge: CATEGORY_CHALLENGES[category],
    }))
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
}

function emptyCategoryTotals(): Record<AdjustmentCategory, number> {
  return {
    owner_compensation: 0,
    related_party_rent: 0,
    personal_expense: 0,
    non_recurring: 0,
    discontinued_operation: 0,
    non_operating_result: 0,
    accounting_policy: 0,
    pro_forma: 0,
  };
}
