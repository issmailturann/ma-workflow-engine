/**
 * Due-diligence checklist calculations. All functions are pure and operate on
 * checklist item rows as defined in `db/schema.sql`.
 *
 * An item counts toward completion unless its status is `not_applicable`.
 * A checklist with no applicable items is treated as vacuously complete;
 * callers should require a populated checklist before relying on that signal.
 */

import {
  type ChecklistItemStatus,
  type DueDiligenceCategory,
  type DueDiligenceChecklistItem,
} from './types.js';

export interface ChecklistProgress {
  readonly total: number;
  /** Items that count toward completion: every status except `not_applicable`. */
  readonly applicable: number;
  readonly completed: number;
  readonly byStatus: Readonly<Record<ChecklistItemStatus, number>>;
  /** completed / applicable, in [0, 1]. Defined as 1 when nothing is applicable. */
  readonly completionRatio: number;
  /** True when every applicable item is complete (vacuously true when none are applicable). */
  readonly complete: boolean;
}

/** Compute progress over a set of checklist items. */
export function checklistProgress(items: readonly DueDiligenceChecklistItem[]): ChecklistProgress {
  const byStatus: Record<ChecklistItemStatus, number> = {
    pending: 0,
    in_progress: 0,
    blocked: 0,
    complete: 0,
    not_applicable: 0,
  };
  for (const item of items) {
    byStatus[item.status] += 1;
  }

  const applicable = items.length - byStatus.not_applicable;
  const completed = byStatus.complete;
  const completionRatio = applicable === 0 ? 1 : completed / applicable;

  return {
    total: items.length,
    applicable,
    completed,
    byStatus,
    completionRatio,
    complete: completed === applicable,
  };
}

/** Progress per category. Only categories that actually have items appear in the result. */
export function progressByCategory(
  items: readonly DueDiligenceChecklistItem[],
): Partial<Record<DueDiligenceCategory, ChecklistProgress>> {
  const groups = new Map<DueDiligenceCategory, DueDiligenceChecklistItem[]>();
  for (const item of items) {
    const group = groups.get(item.category);
    if (group === undefined) {
      groups.set(item.category, [item]);
    } else {
      group.push(item);
    }
  }

  const result: Partial<Record<DueDiligenceCategory, ChecklistProgress>> = {};
  for (const [category, groupItems] of groups) {
    result[category] = checklistProgress(groupItems);
  }
  return result;
}

/** Applicable items that are not yet complete, ordered by `sortOrder`, then title. */
export function outstandingItems(
  items: readonly DueDiligenceChecklistItem[],
): DueDiligenceChecklistItem[] {
  return items
    .filter((item) => item.status !== 'complete' && item.status !== 'not_applicable')
    .sort((a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title));
}
