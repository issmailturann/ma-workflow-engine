import { describe, expect, it } from 'vitest';

import {
  READINESS_DIMENSIONS,
  assessMarketReadiness,
  isDimensionScore,
  levelForScore,
  levelRank,
  readinessModifiers,
  scoreReadiness,
  summarizeFindings,
  type DimensionAssessment,
  type ReadinessDimension,
  type ReadinessFinding,
} from '../src/index.js';

const T0 = new Date('2026-03-02T09:00:00Z');

let findingCounter = 0;

function makeFinding(
  dimension: ReadinessDimension,
  multipleImpact: number,
  overrides: Partial<ReadinessFinding> = {},
): ReadinessFinding {
  findingCounter += 1;
  return {
    id: `00000000-0000-4000-8000-${String(findingCounter).padStart(12, '0')}`,
    mandateId: '00000000-0000-4000-8000-000000000001',
    dimension,
    title: `Finding ${findingCounter}`,
    observation: 'Synthetic test finding.',
    multipleImpact,
    remediation: 'Fix it.',
    effort: 'moderate',
    estimatedMonths: 3,
    lessonId: null,
    resolved: false,
    createdAt: T0,
    updatedAt: T0,
    ...overrides,
  };
}

function allDimensions(score: number): DimensionAssessment[] {
  return READINESS_DIMENSIONS.map((dimension) => ({ dimension, score }));
}

describe('isDimensionScore', () => {
  it('accepts integers from 0 to 100', () => {
    expect(isDimensionScore(0)).toBe(true);
    expect(isDimensionScore(100)).toBe(true);
    expect(isDimensionScore(57)).toBe(true);
  });

  it('rejects fractions and out-of-range values', () => {
    expect(isDimensionScore(57.5)).toBe(false);
    expect(isDimensionScore(-1)).toBe(false);
    expect(isDimensionScore(101)).toBe(false);
  });
});

describe('levelForScore', () => {
  it('maps the default bands', () => {
    expect(levelForScore(0)).toBe('not_ready');
    expect(levelForScore(39)).toBe('not_ready');
    expect(levelForScore(40)).toBe('early');
    expect(levelForScore(59)).toBe('early');
    expect(levelForScore(60)).toBe('progressing');
    expect(levelForScore(79)).toBe('progressing');
    expect(levelForScore(80)).toBe('market_ready');
    expect(levelForScore(100)).toBe('market_ready');
  });

  it('rejects scores outside 0 to 100', () => {
    expect(() => levelForScore(-1)).toThrow(RangeError);
    expect(() => levelForScore(101)).toThrow(RangeError);
  });

  it('rejects an empty band list', () => {
    expect(() => levelForScore(50, [])).toThrow(RangeError);
  });
});

describe('scoreReadiness', () => {
  it('returns the uniform score when every dimension scores the same', () => {
    const result = scoreReadiness(allDimensions(70));
    expect(result.score).toBeCloseTo(70, 10);
    expect(result.level).toBe('progressing');
    expect(result.coverage).toBe(1);
    expect(result.unassessed).toEqual([]);
  });

  it('weights dimensions by configuration', () => {
    // earnings_quality carries weight 15, systems_and_data weight 3.
    const result = scoreReadiness([
      { dimension: 'earnings_quality', score: 100 },
      { dimension: 'systems_and_data', score: 0 },
    ]);
    expect(result.score).toBeCloseTo((100 * 15) / 18, 10);
  });

  it('renormalizes weights over the assessed dimensions only', () => {
    const result = scoreReadiness([{ dimension: 'earnings_quality', score: 80 }]);
    expect(result.score).toBe(80);
    expect(result.dimensions[0]?.weight).toBe(1);
  });

  it('reports coverage and the unassessed dimensions', () => {
    const result = scoreReadiness([
      { dimension: 'financial_records', score: 80 },
      { dimension: 'earnings_quality', score: 80 },
    ]);
    // 15 + 15 out of a total configured weight of 110.
    expect(result.coverage).toBeCloseTo(30 / 110, 10);
    expect(result.unassessed).toHaveLength(READINESS_DIMENSIONS.length - 2);
    expect(result.unassessed).toContain('customer_concentration');
  });

  it('ranks the weakest dimensions by points lost, not by raw score', () => {
    const result = scoreReadiness([
      // Low score but low weight: 3/33 * 50 points lost.
      { dimension: 'systems_and_data', score: 50 },
      // Higher score but high weight: 15/33 * 30 points lost.
      { dimension: 'earnings_quality', score: 70 },
      { dimension: 'customer_concentration', score: 100 },
    ]);
    expect(result.weakest[0]?.dimension).toBe('earnings_quality');
  });

  it('rejects a duplicate dimension', () => {
    expect(() =>
      scoreReadiness([
        { dimension: 'earnings_quality', score: 80 },
        { dimension: 'earnings_quality', score: 40 },
      ]),
    ).toThrow(RangeError);
  });

  it('rejects a non-integer or out-of-range score', () => {
    expect(() => scoreReadiness([{ dimension: 'earnings_quality', score: 80.5 }])).toThrow(
      RangeError,
    );
    expect(() => scoreReadiness([{ dimension: 'earnings_quality', score: 120 }])).toThrow(
      RangeError,
    );
  });

  it('rejects an empty assessment', () => {
    expect(() => scoreReadiness([])).toThrow(RangeError);
  });
});

describe('summarizeFindings', () => {
  it('counts open and resolved findings separately', () => {
    const summary = summarizeFindings([
      makeFinding('earnings_quality', -0.5),
      makeFinding('contracts', -0.3, { resolved: true }),
    ]);
    expect(summary.total).toBe(2);
    expect(summary.open).toBe(1);
    expect(summary.resolved).toBe(1);
  });

  it('excludes resolved findings from the impact total', () => {
    const summary = summarizeFindings([
      makeFinding('earnings_quality', -0.5),
      makeFinding('contracts', -0.3, { resolved: true }),
    ]);
    expect(summary.openMultipleImpact).toBeCloseTo(-0.5, 10);
  });

  it('ranks open findings worst first', () => {
    const mild = makeFinding('contracts', -0.2);
    const severe = makeFinding('customer_concentration', -0.9);
    const summary = summarizeFindings([mild, severe]);
    expect(summary.ranked[0]?.id).toBe(severe.id);
  });

  it('ignores positive impacts when totalling', () => {
    // Findings only reduce value; a positive number is a data error and must
    // not inflate the multiple.
    const summary = summarizeFindings([makeFinding('growth_story', 0.5)]);
    expect(summary.openMultipleImpact).toBe(0);
  });

  it('counts by dimension', () => {
    const summary = summarizeFindings([
      makeFinding('contracts', -0.1),
      makeFinding('contracts', -0.2),
      makeFinding('tax_compliance', -0.3),
    ]);
    expect(summary.byDimension.contracts).toBe(2);
    expect(summary.byDimension.tax_compliance).toBe(1);
  });
});

describe('readinessModifiers', () => {
  it('groups impacts by dimension', () => {
    const modifiers = readinessModifiers([
      makeFinding('customer_concentration', -0.5),
      makeFinding('customer_concentration', -0.3),
      makeFinding('owner_dependency', -0.4),
    ]);

    expect(modifiers).toHaveLength(2);
    const concentration = modifiers.find((m) => m.source === 'readiness:customer_concentration');
    expect(concentration?.deltaMultiple).toBeCloseTo(-0.8, 10);
    expect(concentration?.label).toBe('Customer concentration');
  });

  it('excludes resolved findings', () => {
    const modifiers = readinessModifiers([
      makeFinding('contracts', -0.5, { resolved: true }),
      makeFinding('owner_dependency', -0.4),
    ]);
    expect(modifiers).toHaveLength(1);
    expect(modifiers[0]?.source).toBe('readiness:owner_dependency');
  });

  it('produces no modifier for a finding with no valuation impact', () => {
    expect(readinessModifiers([makeFinding('contracts', 0)])).toEqual([]);
  });

  it('never returns a positive modifier', () => {
    const modifiers = readinessModifiers([makeFinding('growth_story', 0.7)]);
    expect(modifiers).toEqual([]);
  });

  it('is empty for an empty finding list', () => {
    expect(readinessModifiers([])).toEqual([]);
  });
});

describe('assessMarketReadiness', () => {
  it('clears a well-prepared company', () => {
    const readiness = scoreReadiness(allDimensions(85));
    const verdict = assessMarketReadiness(readiness, []);
    expect(verdict.ready).toBe(true);
    expect(verdict.blockers).toEqual([]);
  });

  it('blocks on a low overall level', () => {
    const readiness = scoreReadiness(allDimensions(45));
    const verdict = assessMarketReadiness(readiness, []);
    expect(verdict.ready).toBe(false);
    expect(verdict.blockers.some((b) => b.includes('early'))).toBe(true);
  });

  it('blocks on incomplete coverage even when the assessed scores are strong', () => {
    const readiness = scoreReadiness([{ dimension: 'earnings_quality', score: 95 }]);
    const verdict = assessMarketReadiness(readiness, []);
    expect(verdict.ready).toBe(false);
    expect(verdict.blockers.some((b) => b.includes('percent of the assessment'))).toBe(true);
  });

  it('blocks on an unresolved structural finding', () => {
    const readiness = scoreReadiness(allDimensions(85));
    const verdict = assessMarketReadiness(readiness, [
      makeFinding('legal_corporate', -0.5, { effort: 'structural', title: 'Unregistered shares' }),
    ]);
    expect(verdict.ready).toBe(false);
    expect(verdict.blockers.some((b) => b.includes('Unregistered shares'))).toBe(true);
  });

  it('ignores a resolved structural finding', () => {
    const readiness = scoreReadiness(allDimensions(85));
    const verdict = assessMarketReadiness(readiness, [
      makeFinding('legal_corporate', -0.5, { effort: 'structural', resolved: true }),
    ]);
    expect(verdict.ready).toBe(true);
  });

  it('blocks when financial records cannot support diligence', () => {
    const assessments = READINESS_DIMENSIONS.map((dimension) => ({
      dimension,
      score: dimension === 'financial_records' ? 40 : 95,
    }));
    const verdict = assessMarketReadiness(scoreReadiness(assessments), []);
    expect(verdict.ready).toBe(false);
    expect(verdict.blockers.some((b) => b.includes('Financial records'))).toBe(true);
  });
});

describe('levelRank', () => {
  it('orders levels worst to best', () => {
    expect(levelRank('not_ready')).toBeLessThan(levelRank('early'));
    expect(levelRank('early')).toBeLessThan(levelRank('progressing'));
    expect(levelRank('progressing')).toBeLessThan(levelRank('market_ready'));
  });
});
