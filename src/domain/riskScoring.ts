/**
 * Risk scoring: likelihood times impact on a 5 by 5 matrix, mapped to
 * severity bands. All functions are pure. Band boundaries live in
 * `src/config.ts` and can be overridden per call.
 */

import { defaultConfig, type RiskBand } from '../config.js';
import {
  RISK_SEVERITIES,
  type Risk,
  type RiskRating,
  type RiskSeverity,
  type RiskStatus,
} from './types.js';

export const MIN_RATING = 1;
export const MAX_RATING = 5;
export const MIN_SCORE = MIN_RATING * MIN_RATING;
export const MAX_SCORE = MAX_RATING * MAX_RATING;

/** True if `value` is an integer rating between 1 and 5. */
export function isRiskRating(value: number): value is RiskRating {
  return Number.isInteger(value) && value >= MIN_RATING && value <= MAX_RATING;
}

export interface RiskAssessment {
  readonly likelihood: RiskRating;
  readonly impact: RiskRating;
  /** likelihood times impact, in the closed range [1, 25]. */
  readonly score: number;
  readonly severity: RiskSeverity;
}

/**
 * Score a single risk. Throws `RangeError` when likelihood or impact is not
 * an integer between 1 and 5; ratings usually arrive from external input, so
 * they are validated here rather than trusted.
 */
export function assessRisk(
  likelihood: number,
  impact: number,
  bands: readonly RiskBand[] = defaultConfig.riskBands,
): RiskAssessment {
  if (!isRiskRating(likelihood)) {
    throw new RangeError(
      `likelihood must be an integer between ${MIN_RATING} and ${MAX_RATING}, received ${likelihood}`,
    );
  }
  if (!isRiskRating(impact)) {
    throw new RangeError(
      `impact must be an integer between ${MIN_RATING} and ${MAX_RATING}, received ${impact}`,
    );
  }
  const score = likelihood * impact;
  return { likelihood, impact, score, severity: severityForScore(score, bands) };
}

/**
 * Map a score in [1, 25] to a severity band: the band with the highest
 * `minScore` that does not exceed the score. Throws `RangeError` for scores
 * outside the matrix or when no band covers the score.
 */
export function severityForScore(
  score: number,
  bands: readonly RiskBand[] = defaultConfig.riskBands,
): RiskSeverity {
  if (!Number.isInteger(score) || score < MIN_SCORE || score > MAX_SCORE) {
    throw new RangeError(
      `score must be an integer between ${MIN_SCORE} and ${MAX_SCORE}, received ${score}`,
    );
  }
  if (bands.length === 0) {
    throw new RangeError('bands must not be empty');
  }
  const match = [...bands]
    .sort((a, b) => b.minScore - a.minScore)
    .find((band) => band.minScore <= score);
  if (match === undefined) {
    throw new RangeError(`no severity band covers score ${score}`);
  }
  return match.severity;
}

/** Statuses that count as open in register summaries. */
const OPEN_STATUSES: readonly RiskStatus[] = ['open', 'mitigating'];

export interface RiskRegisterSummary {
  readonly total: number;
  /** Risks with status `open` or `mitigating`. */
  readonly openCount: number;
  readonly bySeverity: Readonly<Record<RiskSeverity, number>>;
  /** Highest severity among open and mitigating risks; null when none are open. */
  readonly highestOpenSeverity: RiskSeverity | null;
}

/** Summarize a deal's risk register. Severity is derived per risk, never stored. */
export function summarizeRisks(
  risks: readonly Risk[],
  bands: readonly RiskBand[] = defaultConfig.riskBands,
): RiskRegisterSummary {
  const bySeverity: Record<RiskSeverity, number> = {
    low: 0,
    moderate: 0,
    high: 0,
    critical: 0,
  };
  let openCount = 0;
  let highestOpenSeverity: RiskSeverity | null = null;

  for (const risk of risks) {
    const severity = severityForScore(risk.likelihood * risk.impact, bands);
    bySeverity[severity] += 1;
    if (OPEN_STATUSES.includes(risk.status)) {
      openCount += 1;
      if (
        highestOpenSeverity === null ||
        severityRank(severity) > severityRank(highestOpenSeverity)
      ) {
        highestOpenSeverity = severity;
      }
    }
  }

  return { total: risks.length, openCount, bySeverity, highestOpenSeverity };
}

function severityRank(severity: RiskSeverity): number {
  return RISK_SEVERITIES.indexOf(severity);
}
