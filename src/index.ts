/**
 * Public surface of ma-workflow-engine.
 *
 * Two halves over one data model:
 *
 * - Buy-side (`src/domain`) — deal stage state machine, risk scoring and
 *   due-diligence checklist calculations. A buyer evaluating a company.
 * - Sell-side (`src/sellside`) — earnings normalization, valuation, the
 *   proceeds bridge, exit readiness, the value bridge and the learning layer.
 *   An owner preparing to sell one.
 *
 * The halves meet deliberately: readiness findings become valuation modifiers,
 * and the buy-side diligence checklist doubles as the seller's rehearsal of
 * the examination they are about to face.
 */

export * from './config.js';
export * from './domain/types.js';
export * from './domain/dealStages.js';
export * from './domain/riskScoring.js';
export * from './domain/checklist.js';
export * from './sellside/index.js';
