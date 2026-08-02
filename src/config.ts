import { type RiskSeverity } from './domain/types.js';
import {
  type ReadinessDimension,
  type ReadinessLevel,
  type RemediationEffort,
  type ValuationMethod,
} from './sellside/types.js';

/**
 * One severity band. A band applies to every score greater than or equal to
 * its `minScore`, up to the next band's `minScore`.
 */
export interface RiskBand {
  readonly severity: RiskSeverity;
  readonly minScore: number;
}

/** One readiness band over the weighted readiness score, on the same pattern as `RiskBand`. */
export interface ReadinessBand {
  readonly level: ReadinessLevel;
  readonly minScore: number;
}

/**
 * Relative weight of each readiness dimension in the overall score.
 *
 * Weights are unnormalized: `scoreReadiness` divides by the sum of the weights
 * of the dimensions actually assessed, so a partial assessment stays
 * meaningful rather than silently scoring a missing dimension as zero.
 */
export type ReadinessWeights = Readonly<Record<ReadinessDimension, number>>;

/** Weight of each valuation method in the blended range. Unnormalized. */
export type ValuationWeights = Readonly<Record<ValuationMethod, number>>;

/** Typical calendar months to resolve a finding, by effort class. */
export type EffortMonths = Readonly<Record<RemediationEffort, number>>;

/**
 * Central configuration surface of the engine.
 *
 * The engine has no runtime environment dependencies yet (no database client,
 * no network services), so configuration is limited to domain tunables.
 * Connection settings arrive with the persistence layer on the roadmap.
 *
 * Every sell-side default below is a starting assumption, not a market
 * observation. Deployments are expected to override them from their own
 * transaction evidence; see `docs/product-vision.md`.
 */
export interface EngineConfig {
  /** Severity bands for likelihood times impact scores, ordered by ascending `minScore`. */
  readonly riskBands: readonly RiskBand[];
  /** Bands over the weighted readiness score, ordered by ascending `minScore`. */
  readonly readinessBands: readonly ReadinessBand[];
  readonly readinessWeights: ReadinessWeights;
  readonly valuationWeights: ValuationWeights;
  readonly effortMonths: EffortMonths;
  /**
   * Weight applied to a `medium` defensibility adjustment when computing
   * defensible EBITDA. `high` counts fully, `low` not at all.
   */
  readonly mediumDefensibilityWeight: number;
}

/**
 * Default configuration.
 *
 * Risk bands over the score range 1 to 25:
 * low 1 to 4, moderate 5 to 9, high 10 to 15, critical 16 to 25.
 *
 * Readiness bands over 0 to 100:
 * not_ready 0 to 39, early 40 to 59, progressing 60 to 79, market_ready 80 to 100.
 */
export const defaultConfig: EngineConfig = {
  riskBands: [
    { severity: 'low', minScore: 1 },
    { severity: 'moderate', minScore: 5 },
    { severity: 'high', minScore: 10 },
    { severity: 'critical', minScore: 16 },
  ],

  readinessBands: [
    { level: 'not_ready', minScore: 0 },
    { level: 'early', minScore: 40 },
    { level: 'progressing', minScore: 60 },
    { level: 'market_ready', minScore: 80 },
  ],

  /**
   * Earnings quality and financial records carry the most weight because they
   * gate everything downstream: a buyer who cannot trust the numbers does not
   * negotiate the multiple, they walk or re-trade.
   */
  readinessWeights: {
    financial_records: 15,
    earnings_quality: 15,
    customer_concentration: 12,
    owner_dependency: 12,
    management_depth: 8,
    legal_corporate: 10,
    contracts: 8,
    intellectual_property: 5,
    tax_compliance: 8,
    hr_employment: 4,
    systems_and_data: 3,
    growth_story: 10,
  },

  /**
   * Default blend for an established, profitable owner-managed company.
   * Multiples dominate because that is how private mid-market buyers price;
   * DCF is a sense check, asset value a floor. Callers should re-weight for
   * loss-making, asset-heavy or high-growth companies.
   */
  valuationWeights: {
    ebitda_multiple: 45,
    revenue_multiple: 5,
    discounted_cash_flow: 20,
    asset_based: 10,
    precedent_transactions: 20,
  },

  effortMonths: {
    quick_win: 1,
    moderate: 3,
    major: 9,
    structural: 18,
  },

  mediumDefensibilityWeight: 0.5,
};
