import { describe, expect, it } from 'vitest';

import {
  ALL_CASH_STRUCTURE,
  DEFAULT_REALIZATION,
  compareOffers,
  expectedConsideration,
  netProceeds,
  splitConsideration,
  toEquityValue,
  type ConsiderationStructure,
  type TransactionCosts,
} from '../src/index.js';

const NO_COSTS: TransactionCosts = {
  advisoryFeePercent: 0,
  legalFeeAmount: 0,
  otherFeeAmount: 0,
  capitalGainsTaxPercent: 0,
  taxCostBasis: 0,
};

const TYPICAL_COSTS: TransactionCosts = {
  advisoryFeePercent: 3,
  legalFeeAmount: 120_000,
  otherFeeAmount: 40_000,
  capitalGainsTaxPercent: 20,
  taxCostBasis: 500_000,
};

const HEAVY_EARN_OUT: ConsiderationStructure = {
  cashAtClosePercent: 50,
  escrowPercent: 10,
  deferredPercent: 0,
  earnOutPercent: 40,
};

describe('toEquityValue', () => {
  const ev = { low: 8_000_000, base: 10_000_000, high: 12_000_000 };

  it('deducts net debt from every point of the range', () => {
    const equity = toEquityValue(ev, { netDebt: 2_000_000, workingCapitalAdjustment: 0 });
    expect(equity).toEqual({ low: 6_000_000, base: 8_000_000, high: 10_000_000 });
  });

  it('adds a working capital surplus and deducts a deficit', () => {
    const surplus = toEquityValue(ev, { netDebt: 0, workingCapitalAdjustment: 500_000 });
    expect(surplus.base).toBe(10_500_000);

    const deficit = toEquityValue(ev, { netDebt: 0, workingCapitalAdjustment: -500_000 });
    expect(deficit.base).toBe(9_500_000);
  });

  it('adds net cash when net debt is negative', () => {
    const equity = toEquityValue(ev, { netDebt: -1_000_000, workingCapitalAdjustment: 0 });
    expect(equity.base).toBe(11_000_000);
  });

  it('applies other adjustments', () => {
    const equity = toEquityValue(ev, {
      netDebt: 0,
      workingCapitalAdjustment: 0,
      otherAdjustments: -250_000,
    });
    expect(equity.base).toBe(9_750_000);
  });

  it('rejects non-finite inputs', () => {
    expect(() => toEquityValue(ev, { netDebt: Number.NaN, workingCapitalAdjustment: 0 })).toThrow(
      RangeError,
    );
  });
});

describe('splitConsideration', () => {
  it('splits by percentage', () => {
    const split = splitConsideration(10_000_000, HEAVY_EARN_OUT);
    expect(split.cashAtClose).toBe(5_000_000);
    expect(split.escrow).toBe(1_000_000);
    expect(split.deferred).toBe(0);
    expect(split.earnOut).toBe(4_000_000);
    expect(split.headline).toBe(10_000_000);
  });

  it('accepts percentages that sum to 100 with binary rounding error', () => {
    expect(() =>
      splitConsideration(1_000_000, {
        cashAtClosePercent: 70,
        escrowPercent: 10,
        deferredPercent: 10,
        earnOutPercent: 10,
      }),
    ).not.toThrow();
  });

  it('rejects percentages that do not sum to 100', () => {
    expect(() =>
      splitConsideration(1_000_000, {
        cashAtClosePercent: 50,
        escrowPercent: 10,
        deferredPercent: 0,
        earnOutPercent: 10,
      }),
    ).toThrow(RangeError);
  });

  it('rejects a negative percentage', () => {
    expect(() =>
      splitConsideration(1_000_000, {
        cashAtClosePercent: 110,
        escrowPercent: -10,
        deferredPercent: 0,
        earnOutPercent: 0,
      }),
    ).toThrow(RangeError);
  });
});

describe('expectedConsideration', () => {
  it('leaves an all-cash structure untouched', () => {
    const split = splitConsideration(10_000_000, ALL_CASH_STRUCTURE);
    expect(expectedConsideration(split)).toBe(10_000_000);
  });

  it('discounts the contingent slices', () => {
    const split = splitConsideration(10_000_000, HEAVY_EARN_OUT);
    const expected =
      5_000_000 +
      1_000_000 * DEFAULT_REALIZATION.escrowRelease +
      4_000_000 * DEFAULT_REALIZATION.earnOutRealization;
    expect(expectedConsideration(split)).toBeCloseTo(expected, 6);
    expect(expectedConsideration(split)).toBeLessThan(10_000_000);
  });

  it('rejects a realization probability outside [0, 1]', () => {
    const split = splitConsideration(1_000_000, ALL_CASH_STRUCTURE);
    expect(() =>
      expectedConsideration(split, {
        escrowRelease: 1.5,
        deferredRealization: 1,
        earnOutRealization: 1,
      }),
    ).toThrow(RangeError);
  });
});

describe('netProceeds', () => {
  it('returns the headline when there is no structure risk and no cost', () => {
    const result = netProceeds(10_000_000, ALL_CASH_STRUCTURE, NO_COSTS, {
      escrowRelease: 1,
      deferredRealization: 1,
      earnOutRealization: 1,
    });
    expect(result.netProceeds).toBe(10_000_000);
    expect(result.retentionRatio).toBe(1);
  });

  it('charges the advisory fee on the headline, not on what is collected', () => {
    const result = netProceeds(10_000_000, HEAVY_EARN_OUT, TYPICAL_COSTS);
    expect(result.advisoryFee).toBe(300_000);
  });

  it('taxes the gain over the cost basis, not the whole consideration', () => {
    const result = netProceeds(10_000_000, ALL_CASH_STRUCTURE, TYPICAL_COSTS, {
      escrowRelease: 1,
      deferredRealization: 1,
      earnOutRealization: 1,
    });
    expect(result.taxableGain).toBe(9_500_000);
    expect(result.tax).toBe(1_900_000);
  });

  it('never produces a negative taxable gain', () => {
    const result = netProceeds(100_000, ALL_CASH_STRUCTURE, {
      ...TYPICAL_COSTS,
      taxCostBasis: 500_000,
    });
    expect(result.taxableGain).toBe(0);
    expect(result.tax).toBe(0);
  });

  it('shows the gap between headline and net proceeds', () => {
    const result = netProceeds(10_000_000, HEAVY_EARN_OUT, TYPICAL_COSTS);
    expect(result.netProceeds).toBeLessThan(result.headline);
    expect(result.retentionRatio).not.toBeNull();
    expect(result.retentionRatio ?? 1).toBeLessThan(0.75);
  });

  it('reports cash in hand at closing below total net proceeds when value is deferred', () => {
    const result = netProceeds(10_000_000, HEAVY_EARN_OUT, TYPICAL_COSTS);
    expect(result.netAtClose).toBeLessThan(result.netProceeds);
  });

  it('equates closing cash and net proceeds for an all-cash deal', () => {
    const result = netProceeds(10_000_000, ALL_CASH_STRUCTURE, TYPICAL_COSTS, {
      escrowRelease: 1,
      deferredRealization: 1,
      earnOutRealization: 1,
    });
    expect(result.netAtClose).toBeCloseTo(result.netProceeds, 6);
  });

  it('returns a null retention ratio for a zero headline', () => {
    expect(netProceeds(0, ALL_CASH_STRUCTURE, NO_COSTS).retentionRatio).toBeNull();
  });

  it('rejects a negative fee or tax rate', () => {
    expect(() =>
      netProceeds(1_000_000, ALL_CASH_STRUCTURE, { ...NO_COSTS, advisoryFeePercent: -1 }),
    ).toThrow(RangeError);
    expect(() =>
      netProceeds(1_000_000, ALL_CASH_STRUCTURE, { ...NO_COSTS, capitalGainsTaxPercent: -1 }),
    ).toThrow(RangeError);
  });
});

describe('compareOffers', () => {
  it('ranks by net proceeds rather than by headline', () => {
    const ranked = compareOffers(
      [
        { label: 'Trade buyer', headline: 11_000_000, structure: HEAVY_EARN_OUT },
        { label: 'Private equity', headline: 9_500_000, structure: ALL_CASH_STRUCTURE },
      ],
      TYPICAL_COSTS,
    );

    expect(ranked[0]?.label).toBe('Private equity');
    expect(ranked[0]?.result.netProceeds).toBeGreaterThan(
      ranked[1]?.result.netProceeds ?? Infinity,
    );
  });

  it('flags the offer whose headline is misleading', () => {
    const ranked = compareOffers(
      [
        { label: 'Trade buyer', headline: 11_000_000, structure: HEAVY_EARN_OUT },
        { label: 'Private equity', headline: 9_500_000, structure: ALL_CASH_STRUCTURE },
      ],
      TYPICAL_COSTS,
    );

    const trade = ranked.find((entry) => entry.label === 'Trade buyer');
    const equity = ranked.find((entry) => entry.label === 'Private equity');
    expect(trade?.headlineIsMisleading).toBe(true);
    expect(equity?.headlineIsMisleading).toBe(false);
  });

  it('does not flag the top offer when it also pays the most', () => {
    const ranked = compareOffers(
      [
        { label: 'High and clean', headline: 12_000_000, structure: ALL_CASH_STRUCTURE },
        { label: 'Low and clean', headline: 9_000_000, structure: ALL_CASH_STRUCTURE },
      ],
      TYPICAL_COSTS,
    );
    expect(ranked[0]?.headlineIsMisleading).toBe(false);
  });

  it('honours per-offer realization assumptions', () => {
    const ranked = compareOffers(
      [
        {
          label: 'Credible earn-out',
          headline: 10_000_000,
          structure: HEAVY_EARN_OUT,
          realization: { escrowRelease: 1, deferredRealization: 1, earnOutRealization: 1 },
        },
        {
          label: 'Doubtful earn-out',
          headline: 10_000_000,
          structure: HEAVY_EARN_OUT,
          realization: { escrowRelease: 1, deferredRealization: 1, earnOutRealization: 0.2 },
        },
      ],
      NO_COSTS,
    );
    expect(ranked[0]?.label).toBe('Credible earn-out');
  });

  it('rejects an empty offer list', () => {
    expect(() => compareOffers([], NO_COSTS)).toThrow(RangeError);
  });
});
