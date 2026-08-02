/**
 * Sell-side surface: the seller's half of the engine.
 *
 * Where `src/domain` models a buyer evaluating a company, this models an owner
 * preparing to sell one — normalization, valuation, the proceeds bridge, exit
 * readiness, the value bridge and the learning layer that binds to all of it.
 */

export * from './types.js';
export * from './saleStages.js';
export * from './normalization.js';
export * from './valuation.js';
export * from './proceeds.js';
export * from './readiness.js';
export * from './valueBridge.js';
export * from './curriculum.js';
