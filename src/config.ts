import { type RiskSeverity } from './domain/types.js';

/**
 * One severity band. A band applies to every score greater than or equal to
 * its `minScore`, up to the next band's `minScore`.
 */
export interface RiskBand {
  readonly severity: RiskSeverity;
  readonly minScore: number;
}

/**
 * Central configuration surface of the engine.
 *
 * The engine has no runtime environment dependencies yet (no database client,
 * no network services), so configuration is limited to domain tunables.
 * Connection settings arrive with the persistence layer on the roadmap.
 */
export interface EngineConfig {
  /** Severity bands for likelihood times impact scores, ordered by ascending `minScore`. */
  readonly riskBands: readonly RiskBand[];
}

/**
 * Default configuration.
 *
 * Risk bands over the score range 1 to 25:
 * low 1 to 4, moderate 5 to 9, high 10 to 15, critical 16 to 25.
 */
export const defaultConfig: EngineConfig = {
  riskBands: [
    { severity: 'low', minScore: 1 },
    { severity: 'moderate', minScore: 5 },
    { severity: 'high', minScore: 10 },
    { severity: 'critical', minScore: 16 },
  ],
};
