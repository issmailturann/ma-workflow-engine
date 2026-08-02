/**
 * Valuation engine.
 *
 * Five methods, each producing an enterprise value range, blended by
 * configurable weights. Every method is a pure function of its inputs; nothing
 * here reads market data. Sector multiples, discount rates and comparable
 * transactions are inputs the caller supplies, because they are the part that
 * has to come from evidence rather than from code.
 *
 * Three deliberate constraints:
 *
 * - Everything is a range. A private company has no single value; it has a
 *   range in which a rational buyer might land, and a structure that decides
 *   how much of that the seller actually receives (`src/sellside/proceeds.ts`).
 * - Multiples are adjusted by explicit, named modifiers. A number the seller
 *   cannot see the derivation of is a number they cannot defend.
 * - All methods return enterprise value, never equity value. The bridge from
 *   enterprise value to what reaches the owner's account is a separate,
 *   auditable step.
 *
 * This produces an indicative estimate for planning. It is not a valuation
 * opinion, a fairness opinion or investment advice.
 */

import { defaultConfig, type ValuationWeights } from '../config.js';
import { type MultipleModifier, type ValuationMethod, type ValueRange } from './types.js';

/** Standing disclaimer attached to every valuation result. */
export const VALUATION_DISCLAIMER =
  'Indicative estimate produced from user-supplied inputs for planning purposes. ' +
  'Not a valuation opinion, fairness opinion, audit or investment advice.';

// ---------------------------------------------------------------------------
// Method inputs
// ---------------------------------------------------------------------------

/** Low/base/high multiple, before modifiers. */
export interface MultipleRange {
  readonly low: number;
  readonly base: number;
  readonly high: number;
}

/** Input for `ebitda_multiple`, `revenue_multiple` and `precedent_transactions`. */
export interface MultipleInput {
  /** The earnings or revenue figure the multiple applies to. */
  readonly metricValue: number;
  /** Sector multiple range before company-specific modifiers. */
  readonly multiple: MultipleRange;
  /** Named, signed adjustments in turns of the multiple. */
  readonly modifiers?: readonly MultipleModifier[];
}

export interface DcfInput {
  /** Forecast free cash flow for years 1..n, in order. Must be non-empty. */
  readonly freeCashFlows: readonly number[];
  /** Discount rate as a ratio, e.g. 0.18 for 18 percent. */
  readonly discountRate: number;
  /** Perpetual growth rate applied to the final year, as a ratio. Must be below the discount rate. */
  readonly terminalGrowthRate: number;
  /**
   * Added to and subtracted from the discount rate to produce the low and high
   * bounds. Defaults to 0.02.
   */
  readonly discountRateSpread?: number;
}

/**
 * Input for `asset_based`.
 *
 * Stated in enterprise-value terms so it blends with the other methods:
 * adjusted asset value less liabilities that are not part of net debt.
 * Interest-bearing debt is handled once, in the proceeds bridge, and must not
 * be deducted here as well.
 */
export interface AssetBasedInput {
  /** Assets restated to current value, not book value. */
  readonly adjustedAssetValue: number;
  /** Trade payables, provisions and similar. Excludes interest-bearing debt. */
  readonly nonDebtLiabilities: number;
  /** Range half-width as a ratio, e.g. 0.1 for plus or minus 10 percent. Defaults to 0.1. */
  readonly uncertainty?: number;
}

/** The methods a caller can supply. Any subset is valid; at least one is required. */
export interface ValuationInputs {
  readonly ebitdaMultiple?: MultipleInput;
  readonly revenueMultiple?: MultipleInput;
  readonly discountedCashFlow?: DcfInput;
  readonly assetBased?: AssetBasedInput;
  readonly precedentTransactions?: MultipleInput;
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

export interface MethodValuation {
  readonly method: ValuationMethod;
  readonly enterpriseValue: ValueRange;
  /** Weight this method carried in the blend, as a ratio in [0, 1]. */
  readonly weight: number;
  /** Effective multiple range after modifiers; null for methods that use none. */
  readonly effectiveMultiple: MultipleRange | null;
  /** Modifiers applied, in the order supplied; empty for methods that use none. */
  readonly modifiers: readonly MultipleModifier[];
}

export interface ValuationResult {
  readonly methods: readonly MethodValuation[];
  /** Weighted blend across the supplied methods. */
  readonly enterpriseValue: ValueRange;
  readonly disclaimer: string;
}

// ---------------------------------------------------------------------------
// Multiple methods
// ---------------------------------------------------------------------------

/**
 * Apply modifiers to a multiple range.
 *
 * Modifiers add rather than compound, matching how practitioners reason about
 * them ("concentration costs half a turn"). The result is floored at zero: a
 * negative multiple is not a value, it is a sign the modifiers are wrong.
 */
export function applyModifiers(
  multiple: MultipleRange,
  modifiers: readonly MultipleModifier[] = [],
): MultipleRange {
  const delta = modifiers.reduce((sum, modifier) => sum + modifier.deltaMultiple, 0);
  return {
    low: Math.max(0, multiple.low + delta),
    base: Math.max(0, multiple.base + delta),
    high: Math.max(0, multiple.high + delta),
  };
}

/**
 * Value by applying a multiple range to a metric.
 *
 * Throws `RangeError` when the metric is not finite or the multiple range is
 * not ordered low to high with non-negative bounds. A negative metric is
 * permitted and produces a negative range: a loss-making company genuinely has
 * no positive earnings-based value, and hiding that behind a floor of zero
 * would misinform the owner.
 */
export function valueByMultiple(input: MultipleInput): {
  readonly enterpriseValue: ValueRange;
  readonly effectiveMultiple: MultipleRange;
} {
  if (!Number.isFinite(input.metricValue)) {
    throw new RangeError(`metricValue must be a finite number, received ${input.metricValue}`);
  }
  assertOrderedMultiple(input.multiple);

  const effectiveMultiple = applyModifiers(input.multiple, input.modifiers);
  const points = [
    input.metricValue * effectiveMultiple.low,
    input.metricValue * effectiveMultiple.base,
    input.metricValue * effectiveMultiple.high,
  ].sort((a, b) => a - b);

  return {
    // A negative metric inverts the ordering, so sort rather than assume.
    enterpriseValue: { low: points[0] ?? 0, base: points[1] ?? 0, high: points[2] ?? 0 },
    effectiveMultiple,
  };
}

// ---------------------------------------------------------------------------
// Discounted cash flow
// ---------------------------------------------------------------------------

/**
 * Enterprise value from a forecast at a single discount rate.
 *
 * Standard end-of-period discounting with a Gordon growth terminal value.
 * Throws `RangeError` when the forecast is empty, any input is not finite, or
 * the terminal growth rate is not below the discount rate — the case where the
 * formula returns a negative or infinite value that looks like a number but
 * means nothing.
 */
export function discountedCashFlow(
  freeCashFlows: readonly number[],
  discountRate: number,
  terminalGrowthRate: number,
): number {
  if (freeCashFlows.length === 0) {
    throw new RangeError('freeCashFlows must not be empty');
  }
  if (!Number.isFinite(discountRate) || discountRate <= 0) {
    throw new RangeError(`discountRate must be a positive finite number, received ${discountRate}`);
  }
  if (!Number.isFinite(terminalGrowthRate)) {
    throw new RangeError(
      `terminalGrowthRate must be a finite number, received ${terminalGrowthRate}`,
    );
  }
  if (terminalGrowthRate >= discountRate) {
    throw new RangeError(
      `terminalGrowthRate (${terminalGrowthRate}) must be below discountRate (${discountRate}); ` +
        'the Gordon growth terminal value is undefined otherwise',
    );
  }

  let presentValue = 0;
  for (const [index, cashFlow] of freeCashFlows.entries()) {
    if (!Number.isFinite(cashFlow)) {
      throw new RangeError(`freeCashFlows[${index}] must be finite, received ${cashFlow}`);
    }
    presentValue += cashFlow / (1 + discountRate) ** (index + 1);
  }

  const finalCashFlow = freeCashFlows[freeCashFlows.length - 1] ?? 0;
  const terminalValue =
    (finalCashFlow * (1 + terminalGrowthRate)) / (discountRate - terminalGrowthRate);
  presentValue += terminalValue / (1 + discountRate) ** freeCashFlows.length;

  return presentValue;
}

/** Default half-width applied to the discount rate to produce the DCF range. */
export const DEFAULT_DISCOUNT_RATE_SPREAD = 0.02;

/**
 * DCF range.
 *
 * The range comes from the discount rate, which is where the real uncertainty
 * sits: a lower rate gives the high value, a higher rate the low value.
 */
export function valueByDcf(input: DcfInput): ValueRange {
  const spread = input.discountRateSpread ?? DEFAULT_DISCOUNT_RATE_SPREAD;
  if (!Number.isFinite(spread) || spread < 0) {
    throw new RangeError(
      `discountRateSpread must be a non-negative finite number, received ${spread}`,
    );
  }
  if (spread >= input.discountRate) {
    throw new RangeError(
      `discountRateSpread (${spread}) must be below discountRate (${input.discountRate})`,
    );
  }

  return {
    low: discountedCashFlow(
      input.freeCashFlows,
      input.discountRate + spread,
      input.terminalGrowthRate,
    ),
    base: discountedCashFlow(input.freeCashFlows, input.discountRate, input.terminalGrowthRate),
    high: discountedCashFlow(
      input.freeCashFlows,
      input.discountRate - spread,
      input.terminalGrowthRate,
    ),
  };
}

// ---------------------------------------------------------------------------
// Asset based
// ---------------------------------------------------------------------------

/** Default half-width of the asset-based range. */
export const DEFAULT_ASSET_UNCERTAINTY = 0.1;

/**
 * Asset-based enterprise value.
 *
 * Serves as a floor rather than a target: it is what the assets are worth
 * without the business around them.
 */
export function valueByAssets(input: AssetBasedInput): ValueRange {
  const uncertainty = input.uncertainty ?? DEFAULT_ASSET_UNCERTAINTY;
  if (!Number.isFinite(uncertainty) || uncertainty < 0 || uncertainty >= 1) {
    throw new RangeError(`uncertainty must be in [0, 1), received ${uncertainty}`);
  }
  if (!Number.isFinite(input.adjustedAssetValue) || !Number.isFinite(input.nonDebtLiabilities)) {
    throw new RangeError('adjustedAssetValue and nonDebtLiabilities must be finite numbers');
  }

  const base = input.adjustedAssetValue - input.nonDebtLiabilities;
  return {
    low: base * (1 - uncertainty),
    base,
    high: base * (1 + uncertainty),
  };
}

// ---------------------------------------------------------------------------
// Blend
// ---------------------------------------------------------------------------

/**
 * Run every supplied method and blend the results.
 *
 * Weights are taken from configuration and renormalized over the methods
 * actually supplied, so omitting a method redistributes its weight rather than
 * silently dragging the blend toward zero.
 *
 * Throws `RangeError` when no method is supplied, or when the supplied methods
 * carry no weight between them.
 */
export function valueCompany(
  inputs: ValuationInputs,
  weights: ValuationWeights = defaultConfig.valuationWeights,
): ValuationResult {
  const raw: { method: ValuationMethod; result: Omit<MethodValuation, 'weight'> }[] = [];

  if (inputs.ebitdaMultiple !== undefined) {
    const { enterpriseValue, effectiveMultiple } = valueByMultiple(inputs.ebitdaMultiple);
    raw.push({
      method: 'ebitda_multiple',
      result: {
        method: 'ebitda_multiple',
        enterpriseValue,
        effectiveMultiple,
        modifiers: inputs.ebitdaMultiple.modifiers ?? [],
      },
    });
  }

  if (inputs.revenueMultiple !== undefined) {
    const { enterpriseValue, effectiveMultiple } = valueByMultiple(inputs.revenueMultiple);
    raw.push({
      method: 'revenue_multiple',
      result: {
        method: 'revenue_multiple',
        enterpriseValue,
        effectiveMultiple,
        modifiers: inputs.revenueMultiple.modifiers ?? [],
      },
    });
  }

  if (inputs.discountedCashFlow !== undefined) {
    raw.push({
      method: 'discounted_cash_flow',
      result: {
        method: 'discounted_cash_flow',
        enterpriseValue: valueByDcf(inputs.discountedCashFlow),
        effectiveMultiple: null,
        modifiers: [],
      },
    });
  }

  if (inputs.assetBased !== undefined) {
    raw.push({
      method: 'asset_based',
      result: {
        method: 'asset_based',
        enterpriseValue: valueByAssets(inputs.assetBased),
        effectiveMultiple: null,
        modifiers: [],
      },
    });
  }

  if (inputs.precedentTransactions !== undefined) {
    const { enterpriseValue, effectiveMultiple } = valueByMultiple(inputs.precedentTransactions);
    raw.push({
      method: 'precedent_transactions',
      result: {
        method: 'precedent_transactions',
        enterpriseValue,
        effectiveMultiple,
        modifiers: inputs.precedentTransactions.modifiers ?? [],
      },
    });
  }

  if (raw.length === 0) {
    throw new RangeError('valueCompany requires at least one valuation method');
  }

  const weightSum = raw.reduce((sum, entry) => sum + weights[entry.method], 0);
  if (weightSum <= 0) {
    throw new RangeError(
      'the supplied valuation methods carry no weight; adjust valuationWeights or supply another method',
    );
  }

  const methods: MethodValuation[] = raw.map((entry) => ({
    ...entry.result,
    weight: weights[entry.method] / weightSum,
  }));

  const enterpriseValue: ValueRange = {
    low: methods.reduce((sum, m) => sum + m.enterpriseValue.low * m.weight, 0),
    base: methods.reduce((sum, m) => sum + m.enterpriseValue.base * m.weight, 0),
    high: methods.reduce((sum, m) => sum + m.enterpriseValue.high * m.weight, 0),
  };

  return { methods, enterpriseValue, disclaimer: VALUATION_DISCLAIMER };
}

// ---------------------------------------------------------------------------
// Reading a valuation
// ---------------------------------------------------------------------------

/**
 * The multiple a given value implies against an earnings figure.
 *
 * Returns null when earnings are zero or negative, where the implied multiple
 * is meaningless rather than large.
 */
export function impliedMultiple(value: number, earnings: number): number | null {
  if (!Number.isFinite(value) || !Number.isFinite(earnings) || earnings <= 0) {
    return null;
  }
  return value / earnings;
}

/** Where the owner's own price expectation sits against the analysis. */
export type ExpectationVerdict = 'below_range' | 'within_range' | 'above_range';

export interface ExpectationGap {
  readonly expectation: number;
  readonly verdict: ExpectationVerdict;
  /**
   * Distance to the nearest edge of the range: negative when the expectation is
   * below the low bound, positive when above the high bound, zero when inside.
   */
  readonly gap: number;
  /** Plain-language framing for the owner. */
  readonly message: string;
}

/**
 * Compare the owner's price expectation to a valuation range.
 *
 * Recorded on the mandate before any analysis runs, so the conversation starts
 * from the owner's own number rather than from a number the software chose.
 */
export function expectationGap(expectation: number, range: ValueRange): ExpectationGap {
  if (!Number.isFinite(expectation)) {
    throw new RangeError(`expectation must be a finite number, received ${expectation}`);
  }

  if (expectation < range.low) {
    return {
      expectation,
      verdict: 'below_range',
      gap: expectation - range.low,
      message:
        'The expectation sits below the analysed range. Check the inputs before celebrating: ' +
        'an expectation this low usually means the owner is pricing off reported rather than ' +
        'normalized earnings.',
    };
  }

  if (expectation > range.high) {
    return {
      expectation,
      verdict: 'above_range',
      gap: expectation - range.high,
      message:
        'The expectation sits above the analysed range. The gap is the work: either the ' +
        'readiness actions close it, or the expectation moves before buyers are approached.',
    };
  }

  return {
    expectation,
    verdict: 'within_range',
    gap: 0,
    message: 'The expectation falls inside the analysed range.',
  };
}

function assertOrderedMultiple(multiple: MultipleRange): void {
  const { low, base, high } = multiple;
  if (!Number.isFinite(low) || !Number.isFinite(base) || !Number.isFinite(high)) {
    throw new RangeError('multiple bounds must be finite numbers');
  }
  if (low < 0) {
    throw new RangeError(`multiple.low must not be negative, received ${low}`);
  }
  if (!(low <= base && base <= high)) {
    throw new RangeError(
      `multiple bounds must satisfy low <= base <= high, received ${low}, ${base}, ${high}`,
    );
  }
}
