/**
 * The bridge from enterprise value to money in the owner's account.
 *
 * Owners hear one number and remember it. The number they remember is
 * enterprise value; the number they receive is four subtractions later, and
 * often 30 to 50 percent smaller. The four steps, in order:
 *
 *   enterprise value
 *     - net debt                 -> equity value
 *     +/- working capital        -> headline consideration
 *     x realization              -> expected gross proceeds
 *     - fees and tax             -> net proceeds
 *
 * The realization step is the one no spreadsheet template includes and every
 * seller needs: an offer of 10m with 40 percent in an earn-out is not an offer
 * of 10m, and two offers with the same headline can differ by millions once
 * structure is priced. `compareOffers` exists for exactly that comparison.
 *
 * All functions are pure. Tax handling is a single flat rate over a cost
 * basis: a deliberate simplification, not a tax engine. Jurisdiction-specific
 * treatment — participation exemptions, instalment relief, rollover — belongs
 * with a qualified adviser, and the output says so.
 */

import {
  type ConsiderationStructure,
  type RealizationAssumptions,
  type TransactionCosts,
  type ValueRange,
} from './types.js';

/** Standing disclaimer attached to every proceeds calculation. */
export const PROCEEDS_DISCLAIMER =
  'Illustrative calculation using a single flat tax rate. Not tax, legal or financial advice; ' +
  'actual treatment depends on jurisdiction, holding structure and deal terms.';

/** All-cash at closing with nothing held back. Rarely achievable; useful as a reference point. */
export const ALL_CASH_STRUCTURE: ConsiderationStructure = {
  cashAtClosePercent: 100,
  escrowPercent: 0,
  deferredPercent: 0,
  earnOutPercent: 0,
};

/**
 * Neutral realization assumptions.
 *
 * Escrow usually releases, deferred consideration usually pays, earn-outs
 * frequently do not pay in full — the 0.6 is a starting assumption a
 * deployment should replace with its own outcome data.
 */
export const DEFAULT_REALIZATION: RealizationAssumptions = {
  escrowRelease: 0.9,
  deferredRealization: 0.95,
  earnOutRealization: 0.6,
};

// ---------------------------------------------------------------------------
// Enterprise value to equity value
// ---------------------------------------------------------------------------

export interface EquityBridgeInput {
  /** Interest-bearing debt less cash, at completion. Positive means net debt. */
  readonly netDebt: number;
  /**
   * Actual working capital less the normalized level the parties agree as
   * "normal". Positive adds to the price, negative deducts. Almost always
   * settled after closing, and almost always underestimated by sellers.
   */
  readonly workingCapitalAdjustment: number;
  /** Anything else agreed as a completion adjustment, signed. */
  readonly otherAdjustments?: number;
}

/**
 * Convert an enterprise value range to an equity value range.
 *
 * Applied to all three points of the range, because the debt-like items do not
 * scale with the valuation: a fixed 2m of net debt hurts the low case far more
 * than the high case, and the widening range is the point.
 */
export function toEquityValue(enterpriseValue: ValueRange, bridge: EquityBridgeInput): ValueRange {
  const { netDebt, workingCapitalAdjustment } = bridge;
  const other = bridge.otherAdjustments ?? 0;

  for (const [name, value] of [
    ['netDebt', netDebt],
    ['workingCapitalAdjustment', workingCapitalAdjustment],
    ['otherAdjustments', other],
  ] as const) {
    if (!Number.isFinite(value)) {
      throw new RangeError(`${name} must be a finite number, received ${value}`);
    }
  }

  const delta = -netDebt + workingCapitalAdjustment + other;
  return {
    low: enterpriseValue.low + delta,
    base: enterpriseValue.base + delta,
    high: enterpriseValue.high + delta,
  };
}

// ---------------------------------------------------------------------------
// Structure
// ---------------------------------------------------------------------------

export interface ConsiderationSplit {
  readonly cashAtClose: number;
  readonly escrow: number;
  readonly deferred: number;
  readonly earnOut: number;
  /** Sum of all four slices; equals the headline consideration. */
  readonly headline: number;
}

/**
 * Split a headline price into its four slices.
 *
 * Throws `RangeError` unless the percentages are non-negative and sum to 100.
 * The strictness is intentional: a structure that does not sum to 100 is a
 * data-entry error, and silently normalizing it would hide a term the seller
 * has misunderstood.
 */
export function splitConsideration(
  headline: number,
  structure: ConsiderationStructure,
): ConsiderationSplit {
  if (!Number.isFinite(headline)) {
    throw new RangeError(`headline must be a finite number, received ${headline}`);
  }

  const parts = [
    structure.cashAtClosePercent,
    structure.escrowPercent,
    structure.deferredPercent,
    structure.earnOutPercent,
  ];
  for (const part of parts) {
    if (!Number.isFinite(part) || part < 0) {
      throw new RangeError(`consideration percentages must be non-negative, received ${part}`);
    }
  }

  const total = parts.reduce((sum, part) => sum + part, 0);
  // Tolerance absorbs binary representation error from percentages that are
  // exact in decimal, e.g. 70 + 10 + 10 + 10.
  if (Math.abs(total - 100) > 1e-9) {
    throw new RangeError(`consideration percentages must sum to 100, received ${total}`);
  }

  return {
    cashAtClose: (headline * structure.cashAtClosePercent) / 100,
    escrow: (headline * structure.escrowPercent) / 100,
    deferred: (headline * structure.deferredPercent) / 100,
    earnOut: (headline * structure.earnOutPercent) / 100,
    headline,
  };
}

/**
 * Apply realization probabilities to the contingent slices.
 *
 * Cash at closing is certain; the other three are not. The result is the
 * expected value of the consideration, which is the only basis on which two
 * differently structured offers can be compared.
 */
export function expectedConsideration(
  split: ConsiderationSplit,
  realization: RealizationAssumptions = DEFAULT_REALIZATION,
): number {
  for (const [name, value] of [
    ['escrowRelease', realization.escrowRelease],
    ['deferredRealization', realization.deferredRealization],
    ['earnOutRealization', realization.earnOutRealization],
  ] as const) {
    if (!Number.isFinite(value) || value < 0 || value > 1) {
      throw new RangeError(`${name} must be a ratio in [0, 1], received ${value}`);
    }
  }

  return (
    split.cashAtClose +
    split.escrow * realization.escrowRelease +
    split.deferred * realization.deferredRealization +
    split.earnOut * realization.earnOutRealization
  );
}

// ---------------------------------------------------------------------------
// Net proceeds
// ---------------------------------------------------------------------------

export interface NetProceedsResult {
  /** Headline consideration before structure and costs. */
  readonly headline: number;
  readonly split: ConsiderationSplit;
  /** Consideration after realization probabilities. */
  readonly expectedGross: number;
  readonly advisoryFee: number;
  readonly legalAndOtherFees: number;
  readonly taxableGain: number;
  readonly tax: number;
  /** What the owner keeps, on the expected-value basis. */
  readonly netProceeds: number;
  /**
   * Cash actually in hand on completion day, after fees and the tax on it.
   * Sellers plan their lives around this number, not around `netProceeds`.
   */
  readonly netAtClose: number;
  /** `netProceeds / headline` as a ratio, or null when the headline is not positive. */
  readonly retentionRatio: number | null;
  readonly disclaimer: string;
}

/**
 * Run the full bridge from a headline price to net proceeds.
 *
 * Fees are charged on the headline consideration, because that is how
 * engagement letters are written — the adviser is paid on the number
 * announced, not the number ultimately collected. Tax is charged on the
 * expected gross over the cost basis, floored at zero: a loss produces no
 * refund here, and modelling one would overstate the outcome.
 */
export function netProceeds(
  headline: number,
  structure: ConsiderationStructure,
  costs: TransactionCosts,
  realization: RealizationAssumptions = DEFAULT_REALIZATION,
): NetProceedsResult {
  const split = splitConsideration(headline, structure);
  const expectedGross = expectedConsideration(split, realization);

  if (!Number.isFinite(costs.advisoryFeePercent) || costs.advisoryFeePercent < 0) {
    throw new RangeError(
      `advisoryFeePercent must be non-negative, received ${costs.advisoryFeePercent}`,
    );
  }
  if (!Number.isFinite(costs.capitalGainsTaxPercent) || costs.capitalGainsTaxPercent < 0) {
    throw new RangeError(
      `capitalGainsTaxPercent must be non-negative, received ${costs.capitalGainsTaxPercent}`,
    );
  }
  for (const [name, value] of [
    ['legalFeeAmount', costs.legalFeeAmount],
    ['otherFeeAmount', costs.otherFeeAmount],
    ['taxCostBasis', costs.taxCostBasis],
  ] as const) {
    if (!Number.isFinite(value)) {
      throw new RangeError(`${name} must be a finite number, received ${value}`);
    }
  }

  const advisoryFee = (headline * costs.advisoryFeePercent) / 100;
  const legalAndOtherFees = costs.legalFeeAmount + costs.otherFeeAmount;
  const taxableGain = Math.max(0, expectedGross - costs.taxCostBasis);
  const tax = (taxableGain * costs.capitalGainsTaxPercent) / 100;

  const proceeds = expectedGross - advisoryFee - legalAndOtherFees - tax;

  // Fees and the tax attributable to the closing slice both fall due at
  // completion, so they are charged against the closing cash rather than
  // spread across the contingent slices.
  const closingShare = expectedGross > 0 ? split.cashAtClose / expectedGross : 0;
  const netAtClose = split.cashAtClose - advisoryFee - legalAndOtherFees - tax * closingShare;

  return {
    headline,
    split,
    expectedGross,
    advisoryFee,
    legalAndOtherFees,
    taxableGain,
    tax,
    netProceeds: proceeds,
    netAtClose,
    retentionRatio: headline > 0 ? proceeds / headline : null,
    disclaimer: PROCEEDS_DISCLAIMER,
  };
}

// ---------------------------------------------------------------------------
// Comparing offers
// ---------------------------------------------------------------------------

export interface OfferInput {
  readonly label: string;
  readonly headline: number;
  readonly structure: ConsiderationStructure;
  readonly realization?: RealizationAssumptions;
}

export interface OfferComparison {
  readonly label: string;
  readonly result: NetProceedsResult;
  /** True when this offer has the highest headline but not the highest net proceeds. */
  readonly headlineIsMisleading: boolean;
}

/**
 * Rank offers by what the seller actually keeps.
 *
 * The `headlineIsMisleading` flag exists to make one specific mistake hard to
 * make: accepting the biggest number on the page when a differently structured
 * offer pays more. Results are returned in descending order of net proceeds.
 *
 * Throws `RangeError` when no offers are supplied.
 */
export function compareOffers(
  offers: readonly OfferInput[],
  costs: TransactionCosts,
): readonly OfferComparison[] {
  if (offers.length === 0) {
    throw new RangeError('compareOffers requires at least one offer');
  }

  const evaluated = offers.map((offer) => ({
    label: offer.label,
    result: netProceeds(offer.headline, offer.structure, costs, offer.realization),
  }));

  const bestHeadline = Math.max(...evaluated.map((entry) => entry.result.headline));
  const bestNet = Math.max(...evaluated.map((entry) => entry.result.netProceeds));

  return evaluated
    .map((entry) => ({
      ...entry,
      headlineIsMisleading:
        entry.result.headline === bestHeadline && entry.result.netProceeds < bestNet,
    }))
    .sort((a, b) => b.result.netProceeds - a.result.netProceeds);
}
