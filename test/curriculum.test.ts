import { describe, expect, it } from 'vitest';

import {
  CURRICULUM,
  lesson,
  lessonsForDimension,
  lessonsForFindings,
  lessonsForStage,
  totalMinutes,
  withPrerequisites,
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

describe('catalog integrity', () => {
  it('has unique ids', () => {
    const ids = new Set(CURRICULUM.map((module) => module.id));
    expect(ids.size).toBe(CURRICULUM.length);
  });

  it('only references prerequisites that exist', () => {
    const ids = new Set(CURRICULUM.map((module) => module.id));
    for (const module of CURRICULUM) {
      for (const prerequisite of module.prerequisites) {
        expect(ids).toContain(prerequisite);
      }
    }
  });

  it('never lists a module as its own prerequisite', () => {
    for (const module of CURRICULUM) {
      expect(module.prerequisites).not.toContain(module.id);
    }
  });

  it('binds every module to at least one stage', () => {
    for (const module of CURRICULUM) {
      expect(module.stages.length).toBeGreaterThan(0);
    }
  });

  it('gives every module a positive duration', () => {
    for (const module of CURRICULUM) {
      expect(module.estimatedMinutes).toBeGreaterThan(0);
    }
  });
});

describe('lesson', () => {
  it('finds a module by id', () => {
    expect(lesson('deal-structure')?.title).toBe('Cash, escrow, deferred, earn-out');
  });

  it('returns undefined for an unknown id', () => {
    expect(lesson('no-such-module')).toBeUndefined();
  });
});

describe('lessonsForStage', () => {
  it('returns modules bound to the stage, shortest first', () => {
    const modules = lessonsForStage('preparation');
    expect(modules.length).toBeGreaterThan(0);
    for (const module of modules) {
      expect(module.stages).toContain('preparation');
    }
    for (const [index, module] of modules.entries()) {
      const next = modules[index + 1];
      if (next !== undefined) {
        expect(module.estimatedMinutes).toBeLessThanOrEqual(next.estimatedMinutes);
      }
    }
  });

  it('surfaces the earn-out module when negotiating, not during preparation', () => {
    expect(lessonsForStage('agreement_negotiation').map((m) => m.id)).toContain('earn-out-design');
    expect(lessonsForStage('preparation').map((m) => m.id)).not.toContain('earn-out-design');
  });

  it('returns an empty list for a stage with no bound modules', () => {
    expect(lessonsForStage('abandoned')).toEqual([]);
  });
});

describe('lessonsForDimension', () => {
  it('returns modules addressing the dimension', () => {
    const modules = lessonsForDimension('customer_concentration');
    expect(modules.map((m) => m.id)).toContain('customer-concentration');
  });
});

describe('lessonsForFindings', () => {
  it('prefers an explicitly bound lesson', () => {
    const modules = lessonsForFindings([
      makeFinding('contracts', -0.5, { lessonId: 'earn-out-design' }),
    ]);
    expect(modules.map((m) => m.id)).toEqual(['earn-out-design']);
  });

  it('falls back to the dimension when no lesson is bound', () => {
    const modules = lessonsForFindings([makeFinding('customer_concentration', -0.5)]);
    expect(modules.map((m) => m.id)).toContain('customer-concentration');
  });

  it('ignores an unknown lesson id and falls back to the dimension', () => {
    const modules = lessonsForFindings([
      makeFinding('customer_concentration', -0.5, { lessonId: 'no-such-module' }),
    ]);
    expect(modules.map((m) => m.id)).toContain('customer-concentration');
  });

  it('skips resolved findings', () => {
    expect(lessonsForFindings([makeFinding('contracts', -0.5, { resolved: true })])).toEqual([]);
  });

  it('deduplicates modules triggered by several findings', () => {
    const modules = lessonsForFindings([
      makeFinding('customer_concentration', -0.2),
      makeFinding('customer_concentration', -0.4),
    ]);
    const ids = modules.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('orders modules by the severity of the finding that triggered them', () => {
    const modules = lessonsForFindings([
      makeFinding('customer_concentration', -0.2, { lessonId: 'customer-concentration' }),
      makeFinding('owner_dependency', -0.9, { lessonId: 'owner-dependency' }),
    ]);
    expect(modules[0]?.id).toBe('owner-dependency');
  });
});

describe('withPrerequisites', () => {
  it('places prerequisites before the modules that need them', () => {
    const target = lesson('reading-an-loi');
    expect(target).toBeDefined();
    const ordered = withPrerequisites(target === undefined ? [] : [target]);
    const ids = ordered.map((m) => m.id);

    expect(ids).toContain('reading-an-loi');
    expect(ids).toContain('deal-structure');
    expect(ids.indexOf('deal-structure')).toBeLessThan(ids.indexOf('reading-an-loi'));
    // Transitive: deal-structure requires multiples-explained.
    expect(ids.indexOf('multiples-explained')).toBeLessThan(ids.indexOf('deal-structure'));
  });

  it('does not repeat a module reachable by two paths', () => {
    const ordered = withPrerequisites(CURRICULUM);
    const ids = ordered.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('returns every module when given the whole catalog', () => {
    expect(withPrerequisites(CURRICULUM)).toHaveLength(CURRICULUM.length);
  });

  it('is empty for an empty input', () => {
    expect(withPrerequisites([])).toEqual([]);
  });
});

describe('totalMinutes', () => {
  it('sums the durations', () => {
    const modules = [lesson('why-buyers-pay'), lesson('multiples-explained')].flatMap((m) =>
      m === undefined ? [] : [m],
    );
    expect(totalMinutes(modules)).toBe(30);
  });

  it('is zero for an empty list', () => {
    expect(totalMinutes([])).toBe(0);
  });
});
