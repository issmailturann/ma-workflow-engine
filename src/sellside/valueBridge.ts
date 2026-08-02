/**
 * The value bridge: what the company is worth today, what each fix is worth,
 * and what it is worth once the fixes land.
 *
 * This is the screen the whole product exists to draw. A valuation alone tells
 * an owner a number they cannot change. A readiness score alone tells them a
 * grade they cannot price. The bridge connects them: every finding becomes a
 * task with a value attached, sorted by what it returns per month of work.
 *
 * Two design choices keep it honest:
 *
 * - Uplift is probability-weighted. A fix worth half a turn that lands 60
 *   percent of the time is worth 0.3 turns in the plan, not half a turn.
 * - Uplift is capped at the value the finding destroyed. Fixing customer
 *   concentration recovers the discount it caused; it does not make the
 *   company better than one that never had the problem. Without the cap the
 *   bridge becomes a wish list, which is how these tools lose credibility.
 *
 * All functions are pure.
 */

import { defaultConfig, type EffortMonths } from '../config.js';
import { type ReadinessFinding, type RemediationAction, type ValueRange } from './types.js';

// ---------------------------------------------------------------------------
// From findings to actions
// ---------------------------------------------------------------------------

/**
 * Default probability that a fix lands, by effort class.
 *
 * Declines with effort for the obvious reason: the further out the work, the
 * more likely the owner's attention moves on. Deployments should replace these
 * with observed completion rates.
 */
const DEFAULT_LIKELIHOOD: Readonly<Record<RemediationAction['effort'], number>> = {
  quick_win: 0.9,
  moderate: 0.75,
  major: 0.55,
  structural: 0.35,
};

/**
 * Derive remediation actions from open findings.
 *
 * Findings with no remediation are informational and produce no action. The
 * expected uplift of an action is the multiple the finding costs — capped, as
 * described above — so a finding that costs 0.6 turns can return at most 0.6.
 *
 * `estimatedMonths` on the finding wins when set; otherwise the effort class
 * supplies a default, so an assessment can be captured quickly and refined
 * later.
 */
export function deriveActions(
  findings: readonly ReadinessFinding[],
  effortMonths: EffortMonths = defaultConfig.effortMonths,
): readonly RemediationAction[] {
  return findings
    .filter((finding) => !finding.resolved && finding.remediation !== null)
    .map((finding) => ({
      findingId: finding.id,
      title: finding.remediation ?? finding.title,
      effort: finding.effort,
      estimatedMonths:
        finding.estimatedMonths > 0 ? finding.estimatedMonths : effortMonths[finding.effort],
      expectedUplift: Math.abs(Math.min(0, finding.multipleImpact)),
      likelihood: DEFAULT_LIKELIHOOD[finding.effort],
    }));
}

// ---------------------------------------------------------------------------
// Prioritisation
// ---------------------------------------------------------------------------

export interface PrioritisedAction extends RemediationAction {
  /** `expectedUplift * likelihood`: turns of multiple this action is worth in the plan. */
  readonly weightedUplift: number;
  /** Money value of `weightedUplift` at the current earnings figure. */
  readonly valueUplift: number;
  /** `weightedUplift / estimatedMonths`: the ordering key. */
  readonly upliftPerMonth: number;
}

/**
 * Rank actions by value returned per month of work.
 *
 * Not by size of prize: an owner with eighteen months before they want to exit
 * needs the sequence that compounds fastest, and the largest single item is
 * usually the slowest. Ties break toward the shorter task.
 */
export function prioritiseActions(
  actions: readonly RemediationAction[],
  earnings: number,
): readonly PrioritisedAction[] {
  if (!Number.isFinite(earnings)) {
    throw new RangeError(`earnings must be a finite number, received ${earnings}`);
  }

  return actions
    .map((action) => {
      const months = action.estimatedMonths > 0 ? action.estimatedMonths : 1;
      const weightedUplift = action.expectedUplift * action.likelihood;
      return {
        ...action,
        weightedUplift,
        valueUplift: weightedUplift * earnings,
        upliftPerMonth: weightedUplift / months,
      };
    })
    .sort((a, b) => b.upliftPerMonth - a.upliftPerMonth || a.estimatedMonths - b.estimatedMonths);
}

// ---------------------------------------------------------------------------
// The bridge
// ---------------------------------------------------------------------------

export interface BridgeStep {
  readonly title: string;
  /** Turns of multiple added by this step. */
  readonly weightedUplift: number;
  readonly valueUplift: number;
  /** Cumulative base-case value once this step and every step before it land. */
  readonly cumulativeValue: number;
  readonly estimatedMonths: number;
}

export interface ValueBridgeResult {
  /** Value as the company stands today. */
  readonly current: ValueRange;
  /** Value once every included action lands, probability-weighted. */
  readonly target: ValueRange;
  /** Ordered steps between the two. */
  readonly steps: readonly BridgeStep[];
  /** `target.base - current.base`. */
  readonly totalUplift: number;
  /** Turns of multiple recovered in total, probability-weighted. */
  readonly totalMultipleUplift: number;
  /**
   * Months to work through the plan, assuming actions run sequentially. The
   * pessimistic reading, and the right one to plan an exit date against: these
   * tasks compete for the same owner.
   */
  readonly sequentialMonths: number;
  /** Longest single action, the floor on elapsed time if everything runs in parallel. */
  readonly parallelMonths: number;
}

/**
 * Build the bridge from the current valuation to the achievable one.
 *
 * `earnings` is the figure the multiple applies to — normally
 * `defensibleEbitda` from `src/sellside/normalization.ts`. Using adjusted
 * rather than defensible earnings here inflates every step of the bridge and
 * is the most likely way to make this output dishonest.
 *
 * `limit` caps how many actions enter the plan. An owner handed thirty tasks
 * does none of them; the default of eight is a plan, not a backlog. Pass
 * `Infinity` for the full list.
 */
export function buildValueBridge(
  current: ValueRange,
  actions: readonly RemediationAction[],
  earnings: number,
  limit = 8,
): ValueBridgeResult {
  if (!Number.isFinite(earnings)) {
    throw new RangeError(`earnings must be a finite number, received ${earnings}`);
  }
  if (limit < 0) {
    throw new RangeError(`limit must not be negative, received ${limit}`);
  }

  const prioritised = prioritiseActions(actions, earnings).slice(
    0,
    limit === Infinity ? undefined : limit,
  );

  const steps: BridgeStep[] = [];
  let cumulativeValue = current.base;
  let totalMultipleUplift = 0;
  let sequentialMonths = 0;
  let parallelMonths = 0;

  for (const action of prioritised) {
    cumulativeValue += action.valueUplift;
    totalMultipleUplift += action.weightedUplift;
    sequentialMonths += action.estimatedMonths;
    parallelMonths = Math.max(parallelMonths, action.estimatedMonths);
    steps.push({
      title: action.title,
      weightedUplift: action.weightedUplift,
      valueUplift: action.valueUplift,
      cumulativeValue,
      estimatedMonths: action.estimatedMonths,
    });
  }

  const totalValueUplift = prioritised.reduce((sum, action) => sum + action.valueUplift, 0);

  return {
    current,
    target: {
      low: current.low + totalValueUplift,
      base: current.base + totalValueUplift,
      high: current.high + totalValueUplift,
    },
    steps,
    totalUplift: totalValueUplift,
    totalMultipleUplift,
    sequentialMonths,
    parallelMonths,
  };
}

/**
 * The earliest date the company could credibly go to market.
 *
 * Uses the sequential estimate, because the tasks compete for the same owner's
 * attention, and adds no buffer: the estimate is already optimistic.
 */
export function earliestMarketDate(bridge: ValueBridgeResult, from: Date): Date {
  const result = new Date(from.getTime());
  result.setMonth(result.getMonth() + Math.ceil(bridge.sequentialMonths));
  return result;
}

/**
 * What waiting costs, per month, expressed as value forgone.
 *
 * The counterweight to the bridge. Preparation is not free — an owner who
 * spends three years perfecting a company they wanted to leave has paid for
 * the uplift with the thing they were trying to buy. Returned so the interface
 * can show both sides of the decision rather than only the upside.
 */
export function upliftPerMonthOfDelay(bridge: ValueBridgeResult): number {
  if (bridge.sequentialMonths <= 0) {
    return 0;
  }
  return bridge.totalUplift / bridge.sequentialMonths;
}
