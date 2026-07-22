/**
 * Public surface of ma-workflow-engine: configuration, the typed data model
 * and the pure domain functions (deal stage state machine, risk scoring and
 * due-diligence checklist calculations).
 */

export * from './config.js';
export * from './domain/types.js';
export * from './domain/dealStages.js';
export * from './domain/riskScoring.js';
export * from './domain/checklist.js';
