import { describe, expect, it } from 'vitest';

import {
  VALUATION_DISCLAIMER,
  applyModifiers,
  discountedCashFlow,
  expectationGap,
  impliedMultiple,
  valueByAssets,
  valueByDcf,
  valueByMultiple,
  valueCompany,
  type MultipleModifier,
  type ValuationWeights,
} from '../src/index.js';

const SECTOR_MULTIPLE = { low: 4, base: 5, high: 6 };

describe('applyModifiers', () => {
  it('returns the multiple unchanged when there are no modifiers', () => {
    expect(applyModifiers(SECTOR_MULTIPLE)).toEqual(SECTOR_MULTIPLE);
  });

  it('adds modifiers rather than compounding them', () => {
    const modifiers: MultipleModifier[] = [
      { label: 'Customer concentration', deltaMultiple: -0.5, source: 'readiness' },
      { label: 'Recurring revenue', deltaMultiple: +0.75, source: 'readiness' },
    ];
    expect(applyModifiers(SECTOR_MULTIPLE, modifiers)).toEqual({
      low: 4.25,
      base: 5.25,
      high: 6.25,
    });
  });

  it('floors the result at zero rather than returning a negative multiple', () => {
    const modifiers: MultipleModifier[] = [
      { label: 'Everything wrong', deltaMultiple: -10, source: 'readiness' },
    ];
    expect(applyModifiers(SECTOR_MULTIPLE, modifiers)).toEqual({ low: 0, base: 0, high: 0 });
  });
});

describe('valueByMultiple', () => {
  it('multiplies the metric by each bound', () => {
    const { enterpriseValue } = valueByMultiple({
      metricValue: 1_000_000,
      multiple: SECTOR_MULTIPLE,
    });
    expect(enterpriseValue).toEqual({ low: 4_000_000, base: 5_000_000, high: 6_000_000 });
  });

  it('reports the effective multiple after modifiers', () => {
    const { enterpriseValue, effectiveMultiple } = valueByMultiple({
      metricValue: 1_000_000,
      multiple: SECTOR_MULTIPLE,
      modifiers: [{ label: 'Owner dependency', deltaMultiple: -1, source: 'readiness' }],
    });
    expect(effectiveMultiple).toEqual({ low: 3, base: 4, high: 5 });
    expect(enterpriseValue.base).toBe(4_000_000);
  });

  it('keeps the range ordered when the metric is negative', () => {
    // A loss-making company: the high multiple produces the most negative
    // value, so the bounds have to be re-sorted rather than assumed.
    const { enterpriseValue } = valueByMultiple({
      metricValue: -200_000,
      multiple: SECTOR_MULTIPLE,
    });
    expect(enterpriseValue.low).toBeLessThanOrEqual(enterpriseValue.base);
    expect(enterpriseValue.base).toBeLessThanOrEqual(enterpriseValue.high);
    expect(enterpriseValue).toEqual({ low: -1_200_000, base: -1_000_000, high: -800_000 });
  });

  it('rejects an unordered multiple range', () => {
    expect(() =>
      valueByMultiple({ metricValue: 1_000, multiple: { low: 6, base: 5, high: 4 } }),
    ).toThrow(RangeError);
  });

  it('rejects a negative multiple bound', () => {
    expect(() =>
      valueByMultiple({ metricValue: 1_000, multiple: { low: -1, base: 5, high: 6 } }),
    ).toThrow(RangeError);
  });

  it('rejects a non-finite metric', () => {
    expect(() => valueByMultiple({ metricValue: Number.NaN, multiple: SECTOR_MULTIPLE })).toThrow(
      RangeError,
    );
  });
});

describe('discountedCashFlow', () => {
  it('discounts a flat perpetuity to the textbook value', () => {
    // One year of 100 at r = 0.10, g = 0: PV of the year is 100/1.1 and the
    // terminal value is 100/0.10 = 1000, discounted once. Total 1000.
    expect(discountedCashFlow([100], 0.1, 0)).toBeCloseTo(100 / 1.1 + 1000 / 1.1, 8);
  });

  it('produces a higher value at a lower discount rate', () => {
    const low = discountedCashFlow([100, 110, 120], 0.12, 0.02);
    const high = discountedCashFlow([100, 110, 120], 0.2, 0.02);
    expect(low).toBeGreaterThan(high);
  });

  it('produces a higher value at a higher terminal growth rate', () => {
    const slow = discountedCashFlow([100], 0.15, 0.0);
    const fast = discountedCashFlow([100], 0.15, 0.03);
    expect(fast).toBeGreaterThan(slow);
  });

  it('rejects a terminal growth rate at or above the discount rate', () => {
    expect(() => discountedCashFlow([100], 0.1, 0.1)).toThrow(RangeError);
    expect(() => discountedCashFlow([100], 0.1, 0.15)).toThrow(RangeError);
  });

  it('rejects an empty forecast', () => {
    expect(() => discountedCashFlow([], 0.1, 0.02)).toThrow(RangeError);
  });

  it('rejects a non-positive discount rate', () => {
    expect(() => discountedCashFlow([100], 0, 0)).toThrow(RangeError);
    expect(() => discountedCashFlow([100], -0.1, -0.2)).toThrow(RangeError);
  });

  it('rejects a non-finite cash flow', () => {
    expect(() => discountedCashFlow([100, Number.NaN], 0.1, 0.02)).toThrow(RangeError);
  });
});

describe('valueByDcf', () => {
  it('derives the range from the discount rate spread', () => {
    const range = valueByDcf({
      freeCashFlows: [100, 110, 120],
      discountRate: 0.15,
      terminalGrowthRate: 0.02,
      discountRateSpread: 0.03,
    });
    expect(range.low).toBeLessThan(range.base);
    expect(range.base).toBeLessThan(range.high);
    expect(range.low).toBeCloseTo(discountedCashFlow([100, 110, 120], 0.18, 0.02), 8);
    expect(range.high).toBeCloseTo(discountedCashFlow([100, 110, 120], 0.12, 0.02), 8);
  });

  it('rejects a spread that would drive the discount rate to zero or below', () => {
    expect(() =>
      valueByDcf({
        freeCashFlows: [100],
        discountRate: 0.1,
        terminalGrowthRate: 0.02,
        discountRateSpread: 0.1,
      }),
    ).toThrow(RangeError);
  });
});

describe('valueByAssets', () => {
  it('deducts non-debt liabilities and applies the uncertainty band', () => {
    const range = valueByAssets({
      adjustedAssetValue: 5_000_000,
      nonDebtLiabilities: 1_000_000,
      uncertainty: 0.1,
    });
    expect(range).toEqual({ low: 3_600_000, base: 4_000_000, high: 4_400_000 });
  });

  it('rejects an uncertainty of 1 or more', () => {
    expect(() =>
      valueByAssets({ adjustedAssetValue: 100, nonDebtLiabilities: 0, uncertainty: 1 }),
    ).toThrow(RangeError);
  });
});

describe('valueCompany', () => {
  it('requires at least one method', () => {
    expect(() => valueCompany({})).toThrow(RangeError);
  });

  it('returns a single method at full weight', () => {
    const result = valueCompany({
      ebitdaMultiple: { metricValue: 1_000_000, multiple: SECTOR_MULTIPLE },
    });
    expect(result.methods).toHaveLength(1);
    expect(result.methods[0]?.weight).toBe(1);
    expect(result.enterpriseValue).toEqual({
      low: 4_000_000,
      base: 5_000_000,
      high: 6_000_000,
    });
  });

  it('renormalizes weights over the supplied methods only', () => {
    const result = valueCompany({
      ebitdaMultiple: { metricValue: 1_000_000, multiple: SECTOR_MULTIPLE },
      assetBased: { adjustedAssetValue: 2_000_000, nonDebtLiabilities: 0, uncertainty: 0 },
    });
    // Default weights: ebitda 45, asset 10 -> 45/55 and 10/55.
    expect(result.methods[0]?.weight).toBeCloseTo(45 / 55, 10);
    expect(result.methods[1]?.weight).toBeCloseTo(10 / 55, 10);
    expect(result.enterpriseValue.base).toBeCloseTo(
      5_000_000 * (45 / 55) + 2_000_000 * (10 / 55),
      6,
    );
  });

  it('sums the weights to one', () => {
    const result = valueCompany({
      ebitdaMultiple: { metricValue: 1_000_000, multiple: SECTOR_MULTIPLE },
      revenueMultiple: { metricValue: 4_000_000, multiple: { low: 0.8, base: 1, high: 1.2 } },
      discountedCashFlow: {
        freeCashFlows: [700_000, 750_000, 800_000],
        discountRate: 0.16,
        terminalGrowthRate: 0.02,
      },
    });
    const total = result.methods.reduce((sum, method) => sum + method.weight, 0);
    expect(total).toBeCloseTo(1, 10);
  });

  it('rejects a weight set that gives the supplied methods no weight', () => {
    const weights: ValuationWeights = {
      ebitda_multiple: 0,
      revenue_multiple: 10,
      discounted_cash_flow: 10,
      asset_based: 10,
      precedent_transactions: 10,
    };
    expect(() =>
      valueCompany({ ebitdaMultiple: { metricValue: 1_000, multiple: SECTOR_MULTIPLE } }, weights),
    ).toThrow(RangeError);
  });

  it('carries modifiers through to the method result', () => {
    const modifiers: MultipleModifier[] = [
      { label: 'Customer concentration', deltaMultiple: -0.5, source: 'readiness' },
    ];
    const result = valueCompany({
      ebitdaMultiple: { metricValue: 1_000_000, multiple: SECTOR_MULTIPLE, modifiers },
    });
    expect(result.methods[0]?.modifiers).toEqual(modifiers);
    expect(result.methods[0]?.effectiveMultiple?.base).toBe(4.5);
  });

  it('attaches the disclaimer', () => {
    const result = valueCompany({
      ebitdaMultiple: { metricValue: 1_000_000, multiple: SECTOR_MULTIPLE },
    });
    expect(result.disclaimer).toBe(VALUATION_DISCLAIMER);
  });
});

describe('impliedMultiple', () => {
  it('divides value by earnings', () => {
    expect(impliedMultiple(5_000_000, 1_000_000)).toBe(5);
  });

  it('is null for zero or negative earnings', () => {
    expect(impliedMultiple(5_000_000, 0)).toBeNull();
    expect(impliedMultiple(5_000_000, -100)).toBeNull();
  });
});

describe('expectationGap', () => {
  const range = { low: 4_000_000, base: 5_000_000, high: 6_000_000 };

  it('recognises an expectation inside the range', () => {
    const gap = expectationGap(5_500_000, range);
    expect(gap.verdict).toBe('within_range');
    expect(gap.gap).toBe(0);
  });

  it('measures the distance above the high bound', () => {
    const gap = expectationGap(8_000_000, range);
    expect(gap.verdict).toBe('above_range');
    expect(gap.gap).toBe(2_000_000);
  });

  it('measures the distance below the low bound', () => {
    const gap = expectationGap(3_000_000, range);
    expect(gap.verdict).toBe('below_range');
    expect(gap.gap).toBe(-1_000_000);
  });

  it('treats the bounds themselves as inside the range', () => {
    expect(expectationGap(4_000_000, range).verdict).toBe('within_range');
    expect(expectationGap(6_000_000, range).verdict).toBe('within_range');
  });

  it('rejects a non-finite expectation', () => {
    expect(() => expectationGap(Number.NaN, range)).toThrow(RangeError);
  });
});
