import { describe, expect, it } from 'vitest';

import {
  checklistProgress,
  outstandingItems,
  progressByCategory,
  type ChecklistItemStatus,
  type DueDiligenceCategory,
  type DueDiligenceChecklistItem,
} from '../src/index.js';

const T0 = new Date('2026-03-02T09:00:00Z');

let itemCounter = 0;

function makeItem(
  status: ChecklistItemStatus,
  category: DueDiligenceCategory = 'financial',
  sortOrder = 0,
  title?: string,
): DueDiligenceChecklistItem {
  itemCounter += 1;
  return {
    id: `00000000-0000-4000-8000-${String(itemCounter).padStart(12, '0')}`,
    dealId: '00000000-0000-4000-8000-000000000001',
    category,
    title: title ?? `Item ${itemCounter}`,
    description: null,
    status,
    documentRequestId: null,
    sortOrder,
    completedAt: status === 'complete' ? T0 : null,
    createdAt: T0,
    updatedAt: T0,
  };
}

describe('checklistProgress', () => {
  it('treats an empty checklist as vacuously complete', () => {
    const progress = checklistProgress([]);
    expect(progress.total).toBe(0);
    expect(progress.applicable).toBe(0);
    expect(progress.completed).toBe(0);
    expect(progress.completionRatio).toBe(1);
    expect(progress.complete).toBe(true);
  });

  it('treats a checklist with only not-applicable items as vacuously complete', () => {
    const progress = checklistProgress([makeItem('not_applicable'), makeItem('not_applicable')]);
    expect(progress.total).toBe(2);
    expect(progress.applicable).toBe(0);
    expect(progress.completionRatio).toBe(1);
    expect(progress.complete).toBe(true);
  });

  it('computes ratio and status counts over applicable items only', () => {
    const progress = checklistProgress([
      makeItem('complete'),
      makeItem('complete'),
      makeItem('in_progress'),
      makeItem('blocked'),
      makeItem('pending'),
      makeItem('not_applicable'),
    ]);
    expect(progress.total).toBe(6);
    expect(progress.applicable).toBe(5);
    expect(progress.completed).toBe(2);
    expect(progress.completionRatio).toBeCloseTo(0.4, 10);
    expect(progress.complete).toBe(false);
    expect(progress.byStatus).toEqual({
      pending: 1,
      in_progress: 1,
      blocked: 1,
      complete: 2,
      not_applicable: 1,
    });
  });

  it('reports complete when every applicable item is complete', () => {
    const progress = checklistProgress([
      makeItem('complete'),
      makeItem('complete'),
      makeItem('not_applicable'),
    ]);
    expect(progress.applicable).toBe(2);
    expect(progress.completionRatio).toBe(1);
    expect(progress.complete).toBe(true);
  });

  it('counts blocked items as applicable and incomplete', () => {
    const progress = checklistProgress([makeItem('blocked')]);
    expect(progress.applicable).toBe(1);
    expect(progress.completed).toBe(0);
    expect(progress.completionRatio).toBe(0);
    expect(progress.complete).toBe(false);
  });
});

describe('progressByCategory', () => {
  it('groups progress by category and omits categories without items', () => {
    const byCategory = progressByCategory([
      makeItem('complete', 'financial'),
      makeItem('pending', 'financial'),
      makeItem('complete', 'legal'),
    ]);
    expect(Object.keys(byCategory).sort()).toEqual(['financial', 'legal']);
    expect(byCategory.financial?.completed).toBe(1);
    expect(byCategory.financial?.applicable).toBe(2);
    expect(byCategory.financial?.complete).toBe(false);
    expect(byCategory.legal?.complete).toBe(true);
    expect(byCategory.tax).toBeUndefined();
  });

  it('returns an empty object for an empty checklist', () => {
    expect(progressByCategory([])).toEqual({});
  });
});

describe('outstandingItems', () => {
  it('excludes complete and not-applicable items', () => {
    const outstanding = outstandingItems([
      makeItem('complete'),
      makeItem('not_applicable'),
      makeItem('pending'),
      makeItem('blocked'),
      makeItem('in_progress'),
    ]);
    expect(outstanding).toHaveLength(3);
    for (const item of outstanding) {
      expect(['pending', 'blocked', 'in_progress']).toContain(item.status);
    }
  });

  it('orders by sortOrder, then title', () => {
    const outstanding = outstandingItems([
      makeItem('pending', 'financial', 2, 'B item'),
      makeItem('pending', 'financial', 1, 'C item'),
      makeItem('pending', 'financial', 2, 'A item'),
    ]);
    expect(outstanding.map((item) => item.title)).toEqual(['C item', 'A item', 'B item']);
  });

  it('returns an empty list when nothing is outstanding', () => {
    expect(outstandingItems([makeItem('complete'), makeItem('not_applicable')])).toEqual([]);
  });
});
