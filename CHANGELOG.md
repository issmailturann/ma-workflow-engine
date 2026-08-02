# Changelog

## Unreleased

Adds the sell-side half of the engine: an owner preparing to sell, alongside the existing buyer evaluating a company. Pure domain functions only, in the same style as the buy-side core — no I/O, result objects instead of exceptions, derived values never stored.

- Sale mandate state machine (`src/sellside/saleStages.ts`) with a twelve-stage pipeline and enumerated backward edges, including the `valuation -> preparation` loop the product is built around. Abandonment is refused once a deal reaches `closing`.
- Earnings normalization (`src/sellside/normalization.ts`) reporting reported, adjusted and defensible EBITDA, with the gap between the last two exposed as `atRiskAdjustment`, plus the challenges each adjustment category attracts in a quality-of-earnings review.
- Valuation engine (`src/sellside/valuation.ts`): five methods blended by weights that renormalize over whichever are supplied, ranges rather than point estimates, and named multiple modifiers so every turn has a visible derivation.
- Proceeds bridge (`src/sellside/proceeds.ts`) from enterprise value through equity value, consideration structure and realization probabilities to net proceeds and cash in hand at closing. `compareOffers` ranks offers by what the seller keeps and flags a misleading headline.
- Exit readiness (`src/sellside/readiness.ts`): twelve weighted dimensions with coverage reporting, findings carrying their own valuation cost, and `readinessModifiers` feeding those costs into the valuation engine.
- Value bridge (`src/sellside/valueBridge.ts`) turning findings into a probability-weighted plan ordered by value returned per month, capped at the value each finding destroyed.
- Learning layer (`src/sellside/curriculum.ts`): nineteen modules bound to stages and readiness dimensions, surfaced by a mandate's own findings rather than delivered as a course.
- Sell-side schema (`db/schema.sell-side.sql`): eight tables layered on the base schema and reusing `target_companies`. `document_extractions` is a proposal table — extraction output reaches a mandate only after human confirmation.
- Sell-side tunables in `src/config.ts`, documented as starting assumptions rather than market observations.
- `docs/product-vision.md` explaining the design, the layers still to build, and the regulatory and data-sensitivity constraints that shape them.
- Unit tests across all seven new modules and a runnable synthetic example (`npm run example:seller`).

## 0.1.0 — 2026-07-22

Initial public release: the data model and the domain core, nothing more.

- PostgreSQL schema for deals, target companies, document requests, document metadata, due-diligence checklist items, risks, decisions, ownership entries, financial metrics, integration tasks and an append-only audit log.
- Deal stage state machine with an explicit transition map, hold and resume guards, and result objects carrying guard reasons.
- Risk scoring (likelihood times impact) with configurable severity bands.
- Due-diligence checklist progress calculations.
- Unit tests for the domain core and a runnable synthetic example.

No API, persistence layer, authentication or user interface yet; see the roadmap in the README.
