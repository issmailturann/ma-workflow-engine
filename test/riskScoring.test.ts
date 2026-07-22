import { describe, expect, it } from 'vitest';

import {
  MAX_SCORE,
  MIN_SCORE,
  assessRisk,
  isRiskRating,
  severityForScore,
  summarizeRisks,
  type Risk,
  type RiskBand,
  type RiskRating,
  type RiskSeverity,
  type RiskStatus,
} from '../src/index.js';

const T0 = new Date('2026-03-02T09:00:00Z');

let riskCounter = 0;

function makeRisk(likelihood: RiskRating, impact: RiskRating, status: RiskStatus = 'open'): Risk {
  riskCounter += 1;
  return {
    id: `00000000-0000-4000-8000-${String(riskCounter).padStart(12, '0')}`,
    dealId: '00000000-0000-4000-8000-000000000001',
    category: 'financial',
    title: `Risk ${riskCounter}`,
    description: null,
    likelihood,
    impact,
    status,
    mitigation: null,
    ownerRole: null,
    identifiedAt: T0,
    createdAt: T0,
    updatedAt: T0,
  };
}

describe('assessRisk', () => {
  it.each<[RiskRating, RiskRating, number, RiskSeverity]>([
    [1, 1, 1, 'low'],
    [2, 2, 4, 'low'],
    [1, 4, 4, 'low'],
    [1, 5, 5, 'moderate'],
    [2, 3, 6, 'moderate'],
    [3, 3, 9, 'moderate'],
    [2, 5, 10, 'high'],
    [3, 4, 12, 'high'],
    [3, 5, 15, 'high'],
    [4, 4, 16, 'critical'],
    [4, 5, 20, 'critical'],
    [5, 5, 25, 'critical'],
  ])('scores likelihood %i and impact %i as %i (%s)', (likelihood, impact, score, severity) => {
    const assessment = assessRisk(likelihood, impact);
    expect(assessment.score).toBe(score);
    expect(assessment.severity).toBe(severity);
    expect(assessment.likelihood).toBe(likelihood);
    expect(assessment.impact).toBe(impact);
  });

  it.each([0, 6, -1, 2.5, Number.NaN])('rejects likelihood %d', (likelihood) => {
    expect(() => assessRisk(likelihood, 3)).toThrow(RangeError);
  });

  it.each([0, 6, -1, 2.5, Number.NaN])('rejects impact %d', (impact) => {
    expect(() => assessRisk(3, impact)).toThrow(RangeError);
  });
});

describe('isRiskRating', () => {
  it('accepts integers 1 through 5 and nothing else', () => {
    for (const value of [1, 2, 3, 4, 5]) {
      expect(isRiskRating(value)).toBe(true);
    }
    for (const value of [0, 6, -3, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(isRiskRating(value)).toBe(false);
    }
  });
});

describe('severityForScore', () => {
  it('maps band boundaries exactly', () => {
    expect(severityForScore(MIN_SCORE)).toBe('low');
    expect(severityForScore(4)).toBe('low');
    expect(severityForScore(5)).toBe('moderate');
    expect(severityForScore(9)).toBe('moderate');
    expect(severityForScore(10)).toBe('high');
    expect(severityForScore(15)).toBe('high');
    expect(severityForScore(16)).toBe('critical');
    expect(severityForScore(MAX_SCORE)).toBe('critical');
  });

  it.each([0, 26, -5, 3.5, Number.NaN])('rejects score %d', (score) => {
    expect(() => severityForScore(score)).toThrow(RangeError);
  });

  it('supports custom bands from configuration', () => {
    const bands: readonly RiskBand[] = [
      { severity: 'low', minScore: 1 },
      { severity: 'critical', minScore: 20 },
    ];
    expect(severityForScore(19, bands)).toBe('low');
    expect(severityForScore(20, bands)).toBe('critical');
  });

  it('rejects empty band lists', () => {
    expect(() => severityForScore(5, [])).toThrow(RangeError);
  });

  it('rejects scores no band covers', () => {
    const bands: readonly RiskBand[] = [{ severity: 'critical', minScore: 10 }];
    expect(() => severityForScore(3, bands)).toThrow(RangeError);
  });
});

describe('summarizeRisks', () => {
  it('returns an empty summary for an empty register', () => {
    const summary = summarizeRisks([]);
    expect(summary.total).toBe(0);
    expect(summary.openCount).toBe(0);
    expect(summary.bySeverity).toEqual({ low: 0, moderate: 0, high: 0, critical: 0 });
    expect(summary.highestOpenSeverity).toBeNull();
  });

  it('counts severities and open risks', () => {
    const summary = summarizeRisks([
      makeRisk(1, 2, 'open'), // low
      makeRisk(2, 3, 'mitigating'), // moderate
      makeRisk(3, 4, 'open'), // high
      makeRisk(4, 4, 'accepted'), // critical, not open
      makeRisk(5, 5, 'closed'), // critical, not open
    ]);
    expect(summary.total).toBe(5);
    expect(summary.openCount).toBe(3);
    expect(summary.bySeverity).toEqual({ low: 1, moderate: 1, high: 1, critical: 2 });
  });

  it('derives the highest open severity from open and mitigating risks only', () => {
    const summary = summarizeRisks([
      makeRisk(5, 5, 'closed'),
      makeRisk(4, 4, 'accepted'),
      makeRisk(2, 5, 'mitigating'), // high
      makeRisk(1, 3, 'open'), // low
    ]);
    expect(summary.highestOpenSeverity).toBe('high');
  });

  it('reports null highest severity when every risk is closed or accepted', () => {
    const summary = summarizeRisks([makeRisk(5, 5, 'closed'), makeRisk(3, 3, 'accepted')]);
    expect(summary.openCount).toBe(0);
    expect(summary.highestOpenSeverity).toBeNull();
  });
});
