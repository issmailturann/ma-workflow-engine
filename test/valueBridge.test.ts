import { describe, expect, it } from 'vitest';

import {
  buildValueBridge,
  deriveActions,
  earliestMarketDate,
  prioritiseActions,
  upliftPerMonthOfDelay,
  type ReadinessDimension,
  type ReadinessFinding,
  type RemediationAction,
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

function makeAction(overrides: Partial<RemediationAction> = {}): RemediationAction {
  return {
    findingId: '00000000-0000-4000-8000-000000000009',
    title: 'Action',
    effort: 'moderate',
    estimatedMonths: 3,
    expectedUplift: 0.5,
    likelihood: 1,
    ...overrides,
  };
}

describe('deriveActions', () => {
  it('skips resolved findings and findings with no remediation', () => {
    const actions = deriveActions([
      makeFinding('contracts', -0.4),
      makeFinding('contracts', -0.4, { resolved: true }),
      makeFinding('growth_story', -0.2, { remediation: null }),
    ]);
    expect(actions).toHaveLength(1);
  });

  it('caps uplift at the value the finding destroyed', () => {
    const actions = deriveActions([makeFinding('owner_dependency', -0.6)]);
    expect(actions[0]?.expectedUplift).toBeCloseTo(0.6, 10);
  });

  it('gives a positive-impact finding no uplift', () => {
    const actions = deriveActions([makeFinding('growth_story', 0.8)]);
    expect(actions[0]?.expectedUplift).toBe(0);
  });

  it('prefers the estimate on the finding over the effort default', () => {
    const actions = deriveActions([
      makeFinding('contracts', -0.3, { effort: 'major', estimatedMonths: 4 }),
    ]);
    expect(actions[0]?.estimatedMonths).toBe(4);
  });

  it('falls back to the effort default when no estimate is recorded', () => {
    const actions = deriveActions([
      makeFinding('contracts', -0.3, { effort: 'major', estimatedMonths: 0 }),
    ]);
    // defaultConfig.effortMonths.major
    expect(actions[0]?.estimatedMonths).toBe(9);
  });

  it('assigns a lower likelihood to heavier work', () => {
    const quick = deriveActions([makeFinding('contracts', -0.3, { effort: 'quick_win' })]);
    const structural = deriveActions([makeFinding('contracts', -0.3, { effort: 'structural' })]);
    expect(quick[0]?.likelihood ?? 0).toBeGreaterThan(structural[0]?.likelihood ?? 1);
  });
});

describe('prioritiseActions', () => {
  it('ranks by uplift per month, not by size of prize', () => {
    const big = makeAction({ title: 'Big and slow', expectedUplift: 1.0, estimatedMonths: 18 });
    const small = makeAction({ title: 'Small and fast', expectedUplift: 0.3, estimatedMonths: 1 });
    const ranked = prioritiseActions([big, small], 1_000_000);
    expect(ranked[0]?.title).toBe('Small and fast');
  });

  it('weights uplift by likelihood', () => {
    const ranked = prioritiseActions(
      [makeAction({ expectedUplift: 0.8, likelihood: 0.5, estimatedMonths: 1 })],
      1_000_000,
    );
    expect(ranked[0]?.weightedUplift).toBeCloseTo(0.4, 10);
    expect(ranked[0]?.valueUplift).toBeCloseTo(400_000, 6);
  });

  it('breaks ties toward the shorter task', () => {
    const slow = makeAction({ title: 'Slow', expectedUplift: 1.0, estimatedMonths: 10 });
    const fast = makeAction({ title: 'Fast', expectedUplift: 0.5, estimatedMonths: 5 });
    // Both return 0.1 turns per month.
    const ranked = prioritiseActions([slow, fast], 1_000_000);
    expect(ranked[0]?.title).toBe('Fast');
  });

  it('treats a zero-month estimate as one month rather than dividing by zero', () => {
    const ranked = prioritiseActions([makeAction({ estimatedMonths: 0 })], 1_000_000);
    expect(Number.isFinite(ranked[0]?.upliftPerMonth ?? Infinity)).toBe(true);
  });

  it('rejects non-finite earnings', () => {
    expect(() => prioritiseActions([makeAction()], Number.NaN)).toThrow(RangeError);
  });
});

describe('buildValueBridge', () => {
  const current = { low: 4_000_000, base: 5_000_000, high: 6_000_000 };

  it('returns the current range unchanged when there is nothing to fix', () => {
    const bridge = buildValueBridge(current, [], 1_000_000);
    expect(bridge.target).toEqual(current);
    expect(bridge.steps).toEqual([]);
    expect(bridge.totalUplift).toBe(0);
    expect(bridge.sequentialMonths).toBe(0);
  });

  it('shifts every point of the range by the total uplift', () => {
    const bridge = buildValueBridge(
      current,
      [makeAction({ expectedUplift: 0.5, likelihood: 1, estimatedMonths: 3 })],
      1_000_000,
    );
    expect(bridge.totalUplift).toBeCloseTo(500_000, 6);
    expect(bridge.target.low).toBeCloseTo(4_500_000, 6);
    expect(bridge.target.base).toBeCloseTo(5_500_000, 6);
    expect(bridge.target.high).toBeCloseTo(6_500_000, 6);
  });

  it('accumulates value across steps in priority order', () => {
    const bridge = buildValueBridge(
      current,
      [
        makeAction({ title: 'Slow', expectedUplift: 1.0, likelihood: 1, estimatedMonths: 20 }),
        makeAction({ title: 'Fast', expectedUplift: 0.4, likelihood: 1, estimatedMonths: 2 }),
      ],
      1_000_000,
    );
    expect(bridge.steps[0]?.title).toBe('Fast');
    expect(bridge.steps[0]?.cumulativeValue).toBeCloseTo(5_400_000, 6);
    expect(bridge.steps[1]?.cumulativeValue).toBeCloseTo(6_400_000, 6);
  });

  it('caps the plan at the requested number of actions', () => {
    const actions = Array.from({ length: 20 }, (_, index) =>
      makeAction({ title: `Action ${index}`, estimatedMonths: 1 }),
    );
    expect(buildValueBridge(current, actions, 1_000_000).steps).toHaveLength(8);
    expect(buildValueBridge(current, actions, 1_000_000, 3).steps).toHaveLength(3);
  });

  it('includes every action when the limit is Infinity', () => {
    const actions = Array.from({ length: 12 }, () => makeAction());
    expect(buildValueBridge(current, actions, 1_000_000, Infinity).steps).toHaveLength(12);
  });

  it('sums months sequentially and takes the maximum in parallel', () => {
    const bridge = buildValueBridge(
      current,
      [makeAction({ estimatedMonths: 3 }), makeAction({ estimatedMonths: 9 })],
      1_000_000,
    );
    expect(bridge.sequentialMonths).toBe(12);
    expect(bridge.parallelMonths).toBe(9);
  });

  it('rejects a negative limit', () => {
    expect(() => buildValueBridge(current, [], 1_000_000, -1)).toThrow(RangeError);
  });
});

describe('earliestMarketDate', () => {
  it('adds the sequential months to the start date', () => {
    const bridge = buildValueBridge(
      { low: 1, base: 1, high: 1 },
      [makeAction({ estimatedMonths: 6 })],
      1_000_000,
    );
    const date = earliestMarketDate(bridge, new Date('2026-03-02T00:00:00Z'));
    expect(date.getUTCFullYear()).toBe(2026);
    expect(date.getUTCMonth()).toBe(8); // September, zero-indexed
  });

  it('returns the start date when there is no work to do', () => {
    const bridge = buildValueBridge({ low: 1, base: 1, high: 1 }, [], 1_000_000);
    const from = new Date('2026-03-02T00:00:00Z');
    expect(earliestMarketDate(bridge, from).getTime()).toBe(from.getTime());
  });
});

describe('upliftPerMonthOfDelay', () => {
  it('divides the total uplift by the sequential months', () => {
    const bridge = buildValueBridge(
      { low: 0, base: 5_000_000, high: 0 },
      [makeAction({ expectedUplift: 0.6, likelihood: 1, estimatedMonths: 6 })],
      1_000_000,
    );
    expect(upliftPerMonthOfDelay(bridge)).toBeCloseTo(100_000, 6);
  });

  it('is zero when there is no plan', () => {
    const bridge = buildValueBridge({ low: 0, base: 0, high: 0 }, [], 1_000_000);
    expect(upliftPerMonthOfDelay(bridge)).toBe(0);
  });
});
