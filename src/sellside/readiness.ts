/**
 * Exit readiness assessment.
 *
 * Readiness is the seller running the buyer's examination on themselves,
 * early, while there is still time to fix what it finds. The buy-side engine
 * in `src/domain` already encodes what buyers examine and how they score risk;
 * this module points that same apparatus at the seller's own company.
 *
 * The output is not a grade. It is a list of findings, each carrying its
 * valuation consequence and its fix, which is what makes the score actionable
 * rather than decorative. `readinessModifiers` feeds those consequences
 * straight into the valuation engine, so the price the owner sees is the price
 * their current readiness supports — not a sector average they cannot achieve.
 *
 * All functions are pure.
 */

import { defaultConfig, type ReadinessBand, type ReadinessWeights } from '../config.js';
import { type MultipleModifier } from './types.js';
import {
  READINESS_DIMENSIONS,
  READINESS_LEVELS,
  type ReadinessDimension,
  type ReadinessFinding,
  type ReadinessLevel,
} from './types.js';

export const MIN_DIMENSION_SCORE = 0;
export const MAX_DIMENSION_SCORE = 100;

/** One assessed dimension. Dimensions with no assessment are simply omitted. */
export interface DimensionAssessment {
  readonly dimension: ReadinessDimension;
  /** Integer score from 0 to 100. */
  readonly score: number;
  /** Optional note recorded with the assessment. */
  readonly note?: string;
}

/** True if `value` is an integer dimension score between 0 and 100. */
export function isDimensionScore(value: number): boolean {
  return Number.isInteger(value) && value >= MIN_DIMENSION_SCORE && value <= MAX_DIMENSION_SCORE;
}

export interface DimensionResult {
  readonly dimension: ReadinessDimension;
  readonly score: number;
  /** Share of the overall score this dimension carried, as a ratio in [0, 1]. */
  readonly weight: number;
  readonly level: ReadinessLevel;
  /** Points of the overall score lost here: `weight * (100 - score)`. */
  readonly pointsLost: number;
}

export interface ReadinessResult {
  /** Weighted score from 0 to 100 over the assessed dimensions. */
  readonly score: number;
  readonly level: ReadinessLevel;
  readonly dimensions: readonly DimensionResult[];
  /** Dimensions never assessed. A large list means the score is not yet trustworthy. */
  readonly unassessed: readonly ReadinessDimension[];
  /**
   * Coverage as a ratio in [0, 1]: the share of total configured weight that
   * was actually assessed. Below roughly 0.7 the headline score should be
   * presented as provisional.
   */
  readonly coverage: number;
  /** Assessed dimensions costing the most overall points, worst first. */
  readonly weakest: readonly DimensionResult[];
}

/**
 * Map a score in [0, 100] to a readiness band: the band with the highest
 * `minScore` that does not exceed the score.
 */
export function levelForScore(
  score: number,
  bands: readonly ReadinessBand[] = defaultConfig.readinessBands,
): ReadinessLevel {
  if (!Number.isFinite(score) || score < MIN_DIMENSION_SCORE || score > MAX_DIMENSION_SCORE) {
    throw new RangeError(
      `score must be between ${MIN_DIMENSION_SCORE} and ${MAX_DIMENSION_SCORE}, received ${score}`,
    );
  }
  if (bands.length === 0) {
    throw new RangeError('bands must not be empty');
  }
  const match = [...bands]
    .sort((a, b) => b.minScore - a.minScore)
    .find((band) => band.minScore <= score);
  if (match === undefined) {
    throw new RangeError(`no readiness band covers score ${score}`);
  }
  return match.level;
}

/**
 * Score readiness across the assessed dimensions.
 *
 * Weights are renormalized over what was actually assessed, so an incomplete
 * assessment produces an honest partial score rather than penalising the owner
 * for questions nobody has asked yet. `coverage` reports how much of the
 * picture the score is based on.
 *
 * Throws `RangeError` on a duplicate dimension, a non-integer or out-of-range
 * score, an empty assessment, or an assessment whose dimensions carry no
 * weight.
 */
export function scoreReadiness(
  assessments: readonly DimensionAssessment[],
  weights: ReadinessWeights = defaultConfig.readinessWeights,
  bands: readonly ReadinessBand[] = defaultConfig.readinessBands,
): ReadinessResult {
  if (assessments.length === 0) {
    throw new RangeError('scoreReadiness requires at least one dimension assessment');
  }

  const seen = new Set<ReadinessDimension>();
  for (const assessment of assessments) {
    if (seen.has(assessment.dimension)) {
      throw new RangeError(`dimension "${assessment.dimension}" was assessed more than once`);
    }
    seen.add(assessment.dimension);
    if (!isDimensionScore(assessment.score)) {
      throw new RangeError(
        `score for "${assessment.dimension}" must be an integer between ` +
          `${MIN_DIMENSION_SCORE} and ${MAX_DIMENSION_SCORE}, received ${assessment.score}`,
      );
    }
  }

  const assessedWeight = assessments.reduce((sum, a) => sum + weights[a.dimension], 0);
  if (assessedWeight <= 0) {
    throw new RangeError('the assessed dimensions carry no weight; adjust readinessWeights');
  }

  const totalWeight = READINESS_DIMENSIONS.reduce((sum, d) => sum + weights[d], 0);

  const dimensions: DimensionResult[] = assessments.map((assessment) => {
    const weight = weights[assessment.dimension] / assessedWeight;
    return {
      dimension: assessment.dimension,
      score: assessment.score,
      weight,
      level: levelForScore(assessment.score, bands),
      pointsLost: weight * (MAX_DIMENSION_SCORE - assessment.score),
    };
  });

  const score = dimensions.reduce((sum, d) => sum + d.score * d.weight, 0);

  return {
    score,
    level: levelForScore(score, bands),
    dimensions,
    unassessed: READINESS_DIMENSIONS.filter((d) => !seen.has(d)),
    coverage: totalWeight > 0 ? assessedWeight / totalWeight : 0,
    weakest: [...dimensions].sort((a, b) => b.pointsLost - a.pointsLost),
  };
}

// ---------------------------------------------------------------------------
// Findings
// ---------------------------------------------------------------------------

export interface FindingsSummary {
  readonly total: number;
  readonly open: number;
  readonly resolved: number;
  readonly byDimension: Partial<Record<ReadinessDimension, number>>;
  /** Total turns of multiple at stake across open findings; at most 0. */
  readonly openMultipleImpact: number;
  /** Open findings ordered by impact, worst first. */
  readonly ranked: readonly ReadinessFinding[];
}

/** Summarize a mandate's findings. Resolved findings drop out of the impact total. */
export function summarizeFindings(findings: readonly ReadinessFinding[]): FindingsSummary {
  const byDimension: Partial<Record<ReadinessDimension, number>> = {};
  let open = 0;
  let openMultipleImpact = 0;

  for (const finding of findings) {
    if (finding.resolved) {
      continue;
    }
    open += 1;
    openMultipleImpact += Math.min(0, finding.multipleImpact);
    byDimension[finding.dimension] = (byDimension[finding.dimension] ?? 0) + 1;
  }

  const ranked = findings
    .filter((finding) => !finding.resolved)
    .sort((a, b) => a.multipleImpact - b.multipleImpact || a.title.localeCompare(b.title));

  return {
    total: findings.length,
    open,
    resolved: findings.length - open,
    byDimension,
    openMultipleImpact,
    ranked,
  };
}

/**
 * Turn open findings into valuation multiple modifiers.
 *
 * The join between the two halves of the product: what a buyer will find
 * becomes what a buyer will pay. Feed the result to `valueByMultiple` as
 * `modifiers` and the valuation reflects the company as it stands today.
 *
 * Findings are grouped by dimension so the owner sees "customer concentration:
 * -0.8x" rather than a list of twelve fractions, and each modifier names its
 * source dimension so the derivation stays visible.
 */
export function readinessModifiers(
  findings: readonly ReadinessFinding[],
): readonly MultipleModifier[] {
  const byDimension = new Map<ReadinessDimension, number>();

  for (const finding of findings) {
    if (finding.resolved) {
      continue;
    }
    const impact = Math.min(0, finding.multipleImpact);
    if (impact === 0) {
      continue;
    }
    byDimension.set(finding.dimension, (byDimension.get(finding.dimension) ?? 0) + impact);
  }

  return READINESS_DIMENSIONS.filter((dimension) => byDimension.has(dimension)).map(
    (dimension) => ({
      label: DIMENSION_LABELS[dimension],
      deltaMultiple: byDimension.get(dimension) ?? 0,
      source: `readiness:${dimension}`,
    }),
  );
}

/** Human-readable dimension names, used in modifier labels and reports. */
export const DIMENSION_LABELS: Readonly<Record<ReadinessDimension, string>> = {
  financial_records: 'Financial records',
  earnings_quality: 'Earnings quality',
  customer_concentration: 'Customer concentration',
  owner_dependency: 'Owner dependency',
  management_depth: 'Management depth',
  legal_corporate: 'Corporate and legal housekeeping',
  contracts: 'Contracts',
  intellectual_property: 'Intellectual property',
  tax_compliance: 'Tax compliance',
  hr_employment: 'Employment',
  systems_and_data: 'Systems and data',
  growth_story: 'Growth story',
};

/** Readiness levels ordered worst to best, for comparisons and progress display. */
export function levelRank(level: ReadinessLevel): number {
  return READINESS_LEVELS.indexOf(level);
}

/**
 * Whether the company is ready to be shown to buyers.
 *
 * Deliberately conservative, and deliberately not a single number: going to
 * market early is the most expensive mistake in this process. A company that
 * enters a process and withdraws carries that history into every later
 * conversation.
 */
export interface MarketReadinessVerdict {
  readonly ready: boolean;
  /** Reasons the company is not ready. Empty when `ready` is true. */
  readonly blockers: readonly string[];
}

export function assessMarketReadiness(
  readiness: ReadinessResult,
  findings: readonly ReadinessFinding[],
): MarketReadinessVerdict {
  const blockers: string[] = [];

  if (levelRank(readiness.level) < levelRank('progressing')) {
    blockers.push(
      `Overall readiness is "${readiness.level}"; buyers price this as execution risk ` +
        'and open below the range.',
    );
  }

  if (readiness.coverage < 0.7) {
    blockers.push(
      `Only ${Math.round(readiness.coverage * 100)} percent of the assessment is complete; ` +
        'the unassessed areas are where surprises come from.',
    );
  }

  const structural = findings.filter(
    (finding) => !finding.resolved && finding.effort === 'structural',
  );
  if (structural.length > 0) {
    blockers.push(
      `${structural.length} unresolved structural finding(s) remain, including ` +
        `"${structural[0]?.title ?? ''}". These do not get fixed during a live process.`,
    );
  }

  const criticalDimensions: readonly ReadinessDimension[] = [
    'financial_records',
    'legal_corporate',
  ];
  for (const dimension of criticalDimensions) {
    const result = readiness.dimensions.find((d) => d.dimension === dimension);
    if (result !== undefined && result.score < 60) {
      blockers.push(
        `${DIMENSION_LABELS[dimension]} scores ${result.score}; a buyer cannot complete ` +
          'diligence against it.',
      );
    }
  }

  return { ready: blockers.length === 0, blockers };
}
