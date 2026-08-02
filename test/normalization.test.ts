import { describe, expect, it } from 'vitest';

import {
  adjustmentDensity,
  anticipatedChallenges,
  normalizeEarnings,
  type AdjustmentCategory,
  type AdjustmentDefensibility,
  type EarningsAdjustment,
} from '../src/index.js';

const T0 = new Date('2026-03-02T09:00:00Z');

let counter = 0;

function makeAdjustment(
  amount: number,
  defensibility: AdjustmentDefensibility = 'high',
  category: AdjustmentCategory = 'owner_compensation',
  evidenceDocumentId: string | null = '00000000-0000-4000-8000-0000000000ff',
): EarningsAdjustment {
  counter += 1;
  return {
    id: `00000000-0000-4000-8000-${String(counter).padStart(12, '0')}`,
    mandateId: '00000000-0000-4000-8000-000000000001',
    category,
    title: `Adjustment ${counter}`,
    amount,
    defensibility,
    rationale: 'Synthetic test adjustment.',
    evidenceDocumentId,
    periodStart: '2025-01-01',
    periodEnd: '2025-12-31',
    createdAt: T0,
    updatedAt: T0,
  };
}

describe('normalizeEarnings', () => {
  it('returns reported earnings unchanged when there are no adjustments', () => {
    const result = normalizeEarnings(1_000_000, []);
    expect(result.reportedEbitda).toBe(1_000_000);
    expect(result.adjustedEbitda).toBe(1_000_000);
    expect(result.defensibleEbitda).toBe(1_000_000);
    expect(result.totalAdjustment).toBe(0);
    expect(result.atRiskAdjustment).toBe(0);
  });

  it('adds every adjustment to adjusted earnings regardless of defensibility', () => {
    const result = normalizeEarnings(1_000_000, [
      makeAdjustment(200_000, 'high'),
      makeAdjustment(100_000, 'medium'),
      makeAdjustment(50_000, 'low'),
    ]);
    expect(result.adjustedEbitda).toBe(1_350_000);
    expect(result.totalAdjustment).toBe(350_000);
  });

  it('weights defensible earnings by defensibility', () => {
    const result = normalizeEarnings(1_000_000, [
      makeAdjustment(200_000, 'high'),
      makeAdjustment(100_000, 'medium'),
      makeAdjustment(50_000, 'low'),
    ]);
    // 200k at full weight, 100k at the default 0.5, 50k discarded.
    expect(result.defensibleEbitda).toBe(1_250_000);
    expect(result.atRiskAdjustment).toBe(100_000);
  });

  it('honours a custom medium weight', () => {
    const result = normalizeEarnings(1_000_000, [makeAdjustment(100_000, 'medium')], 0.25);
    expect(result.defensibleEbitda).toBe(1_025_000);
  });

  it('handles negative adjustments', () => {
    // An expense the buyer will incur that the seller did not: below-market
    // rent from a related party that ends at closing.
    const result = normalizeEarnings(1_000_000, [
      makeAdjustment(-150_000, 'high', 'related_party_rent'),
    ]);
    expect(result.adjustedEbitda).toBe(850_000);
    expect(result.defensibleEbitda).toBe(850_000);
  });

  it('totals by category and by defensibility', () => {
    const result = normalizeEarnings(500_000, [
      makeAdjustment(100_000, 'high', 'owner_compensation'),
      makeAdjustment(40_000, 'medium', 'personal_expense'),
      makeAdjustment(60_000, 'high', 'owner_compensation'),
    ]);
    expect(result.byCategory.owner_compensation).toBe(160_000);
    expect(result.byCategory.personal_expense).toBe(40_000);
    expect(result.byCategory.non_recurring).toBe(0);
    expect(result.byDefensibility.high).toBe(160_000);
    expect(result.byDefensibility.medium).toBe(40_000);
    expect(result.byDefensibility.low).toBe(0);
  });

  it('lists unevidenced adjustments largest first', () => {
    const small = makeAdjustment(10_000, 'high', 'personal_expense', null);
    const large = makeAdjustment(90_000, 'medium', 'non_recurring', null);
    const evidenced = makeAdjustment(50_000, 'high');
    const result = normalizeEarnings(300_000, [small, large, evidenced]);

    expect(result.unevidenced).toHaveLength(2);
    expect(result.unevidenced[0]?.id).toBe(large.id);
    expect(result.unevidenced[1]?.id).toBe(small.id);
  });

  it('rejects non-finite reported earnings', () => {
    expect(() => normalizeEarnings(Number.NaN, [])).toThrow(RangeError);
    expect(() => normalizeEarnings(Number.POSITIVE_INFINITY, [])).toThrow(RangeError);
  });

  it('rejects a non-finite adjustment amount', () => {
    expect(() => normalizeEarnings(1_000, [makeAdjustment(Number.NaN)])).toThrow(RangeError);
  });

  it('rejects a medium weight outside [0, 1]', () => {
    expect(() => normalizeEarnings(1_000, [], 1.5)).toThrow(RangeError);
    expect(() => normalizeEarnings(1_000, [], -0.1)).toThrow(RangeError);
  });
});

describe('adjustmentDensity', () => {
  it('reports the share of adjusted earnings that comes from adjustments', () => {
    const result = normalizeEarnings(800_000, [makeAdjustment(200_000, 'high')]);
    expect(adjustmentDensity(result)).toBeCloseTo(0.2, 10);
  });

  it('is null when adjusted earnings are not positive', () => {
    const result = normalizeEarnings(100_000, [makeAdjustment(-100_000, 'high')]);
    expect(adjustmentDensity(result)).toBeNull();
  });
});

describe('anticipatedChallenges', () => {
  it('lists only categories with a net adjustment, largest first', () => {
    const result = normalizeEarnings(1_000_000, [
      makeAdjustment(50_000, 'high', 'personal_expense'),
      makeAdjustment(300_000, 'high', 'owner_compensation'),
    ]);
    const challenges = anticipatedChallenges(result);

    expect(challenges).toHaveLength(2);
    expect(challenges[0]?.category).toBe('owner_compensation');
    expect(challenges[1]?.category).toBe('personal_expense');
    expect(challenges[0]?.expectedChallenge).toContain('market rate');
  });

  it('ranks by absolute amount so large negative adjustments still surface first', () => {
    const result = normalizeEarnings(1_000_000, [
      makeAdjustment(50_000, 'high', 'personal_expense'),
      makeAdjustment(-400_000, 'high', 'related_party_rent'),
    ]);
    expect(anticipatedChallenges(result)[0]?.category).toBe('related_party_rent');
  });

  it('is empty when nothing has been adjusted', () => {
    expect(anticipatedChallenges(normalizeEarnings(1_000_000, []))).toEqual([]);
  });
});
