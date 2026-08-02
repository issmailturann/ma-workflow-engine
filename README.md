# ma-workflow-engine

Early-stage modular infrastructure for M&A workflows, from both sides of the table: a buy-side deal pipeline with due diligence, risk register and post-merger integration, and a sell-side engine for owners preparing to sell — valuation, exit readiness and the bridge from a headline price to money in hand. Built on TypeScript and PostgreSQL.

Status: early-stage / experimental — data model and domain core; API and admin panel are on the roadmap.

## Overview

ma-workflow-engine is the data and domain foundation we are building at Quantum Orbit Labs for software that manages merger and acquisition processes end to end.

The repository contains a PostgreSQL data model, a typed TypeScript domain core and unit tests with two runnable synthetic examples. There is no HTTP API, persistence layer or user interface yet. Those are on the roadmap, and we prefer to say so rather than scaffold placeholders.

The engine has two halves over one model:

- **Buy-side** (`src/domain`) — a buyer evaluating a company: deal stages, due-diligence checklists, risk scoring.
- **Sell-side** (`src/sellside`) — an owner preparing to sell one: earnings normalization, valuation, net proceeds, exit readiness, the value bridge and a stage-triggered learning layer.

The halves meet deliberately. Readiness findings become valuation multiple modifiers, so the price an owner sees reflects the company as it actually stands; and the buy-side diligence checklist doubles as the seller's rehearsal of the examination they are about to face. See [docs/product-vision.md](docs/product-vision.md) for the reasoning.

This software models workflow state and produces indicative estimates. It does not provide financial, tax or legal advice.

## Problem

**For buyers,** M&A processes fragment across documents, people, decisions, financial data and tasks. Spreadsheets, mail threads and data rooms each hold a slice of the truth. Stage changes happen implicitly, diligence progress is estimated rather than measured, and decisions and their rationale are reconstructed after the fact.

**For sellers,** the asymmetry is worse. An owner sells once; the buyer across the table does it several times a year, with advisers, comparable transactions and a standing playbook for reducing the price after exclusivity is signed. The owner is usually pricing off reported rather than normalized profit, has not seen the questions diligence will ask, and cannot tell a strong offer from a large one.

We think software should turn both into trackable systems: explicit stages with guarded transitions, measurable progress, consistent scoring, an auditable decision history — and, for the seller, a valuation that names its own assumptions and a plan that prices every unresolved problem.

## What this project provides

- A relational data model covering both halves:
  - `db/schema.sql` — deals, target companies, document requests, document metadata, due-diligence checklist items, risks, decisions, ownership entries, financial metrics, integration tasks and an audit log.
  - `db/schema.sell-side.sql` — sale mandates, earnings adjustments, valuation runs, readiness assessments and findings, document extraction proposals and lesson progress.
- A typed domain core in strict TypeScript. Buy-side:
  - `src/domain/dealStages.ts` — deal stage state machine with an explicit transition map and guard reasons.
  - `src/domain/riskScoring.ts` — likelihood times impact scoring with configurable severity bands.
  - `src/domain/checklist.ts` — due-diligence progress and completion calculations.
- Sell-side:
  - `src/sellside/saleStages.ts` — sale mandate state machine, including the preparation loop.
  - `src/sellside/normalization.ts` — reported, adjusted and defensible EBITDA.
  - `src/sellside/valuation.ts` — five valuation methods blended into a range.
  - `src/sellside/proceeds.ts` — enterprise value to net proceeds, and offer comparison.
  - `src/sellside/readiness.ts` — twelve-dimension exit readiness scoring and findings.
  - `src/sellside/valueBridge.ts` — findings turned into a priced, dated plan.
  - `src/sellside/curriculum.ts` — learning modules bound to stages and findings.
- Unit tests for the whole domain core and two runnable examples with synthetic data.

Not included yet: HTTP API, persistence layer, authentication, document extraction, user interface. See Status and roadmap.

## Architecture

![Module overview](diagrams/architecture.svg)

Four functional modules operate over one shared PostgreSQL model; every material change is meant to land in the append-only audit log.

The domain core is deliberately pure. Functions take rows in and return values out, with no I/O, so the same logic can later serve an API, background jobs and a user interface without change. The database stores state; the domain layer owns the rules for how state may change.

## Core concepts

### Deal stages

A deal moves through a fixed pipeline, one stage at a time:

```
sourcing -> screening -> indicative_offer -> due_diligence -> negotiation -> signing -> closing -> integration
```

Two special stages sit outside the pipeline:

- `on_hold` — reachable from any stage before integration. The engine records the held-from stage and only allows resuming exactly there, or dropping the deal.
- `dropped` — reachable from any stage before integration; terminal.

`integration` is also terminal. Transitions go through `transition(deal, target)`, which returns a result object instead of throwing: either the updated deal or a machine-readable code (`transition_not_allowed`, `resume_stage_mismatch` and others) with a human-readable reason.

### Risk scoring

Risks carry a likelihood and an impact, each an integer from 1 to 5. The score is their product; severity bands are defined in `src/config.ts` and can be overridden per call:

| Severity | Score range |
| -------- | ----------- |
| low      | 1 to 4      |
| moderate | 5 to 9      |
| high     | 10 to 15    |
| critical | 16 to 25    |

Severity is always derived, never stored, so changing the bands does not require a data migration.

### Checklist progress

Due-diligence checklist items count toward completion unless marked `not_applicable`. Progress is completed over applicable items, and a checklist is complete when every applicable item is. An empty checklist is treated as vacuously complete, so callers should require a populated checklist before relying on that signal.

## Sell-side concepts

### Sale stages

A mandate moves through a longer pipeline than a deal, and not strictly forward:

```
preparation -> valuation -> materials -> buyer_outreach -> indications
  -> management_meetings -> letter_of_intent -> due_diligence
  -> agreement_negotiation -> signing -> closing -> post_closing
```

`on_hold` and `abandoned` sit outside it, on the same rules as the buy-side machine. The backward edges are deliberate and enumerated: `valuation -> preparation` is the core product loop (price it, see the gap, fix it, price it again), and losing a buyer returns the mandate to `buyer_outreach` rather than killing it. Once signed, a mandate can no longer be abandoned — walking away then is a legal event, not a workflow transition.

### Three earnings figures, not one

| Figure            | Meaning                                               |
| ----------------- | ----------------------------------------------------- |
| Reported EBITDA   | What the statutory accounts say                       |
| Adjusted EBITDA   | Every add-back the seller claims                      |
| Defensible EBITDA | Add-backs weighted by how likely a buyer accepts them |

Valuation runs off the defensible figure. An add-back a buyer rejects is not value; it is a re-trade three months into exclusivity, when the seller has no leverage left. The difference between the two is reported as `atRiskAdjustment` — the size of the argument ahead.

### Valuation

Five methods (EBITDA multiple, revenue multiple, DCF, asset-based, precedent transactions), each producing a low/base/high enterprise value, blended by configurable weights that renormalize over whichever methods you supply. Multiples are adjusted by named, signed modifiers so every turn of the multiple has a visible derivation.

Nothing here reads market data. Sector multiples, discount rates and comparables are inputs, because they are the part that has to come from evidence rather than from code.

### From enterprise value to money in hand

```
enterprise value - net debt +/- working capital -> headline consideration
  x realization -> expected gross - fees - tax -> net proceeds
```

The realization step prices the structure: an offer of 10m with 40 percent in an earn-out is not an offer of 10m. `compareOffers` ranks offers by what the seller keeps and flags the case where the biggest headline is not the best deal.

### Exit readiness

Twelve dimensions scored 0 to 100 and weighted into a band (`not_ready`, `early`, `progressing`, `market_ready`). Weights renormalize over what has actually been assessed, and `coverage` reports how much of the picture the score rests on.

Each finding carries its valuation consequence, its fix, an effort class and a lesson binding. `readinessModifiers` converts open findings into valuation modifiers; `buildValueBridge` converts them into a plan ordered by value returned per month of work.

## Data model

Nineteen tables for PostgreSQL 14 or later, with UUID primary keys, native enum types, foreign keys and check constraints. Apply to an empty database, base schema first:

```
createdb ma_workflow
psql ma_workflow -f db/schema.sql
psql ma_workflow -f db/schema.sell-side.sql
```

Buy-side (`db/schema.sql`):

| Table                | Purpose                                                                  |
| -------------------- | ------------------------------------------------------------------------ |
| `deals`              | One row per acquisition process; current stage plus held-from stage      |
| `target_companies`   | Companies under evaluation                                               |
| `document_requests`  | Information request list per deal                                        |
| `documents`          | Document metadata and content hash; file bodies stay in external storage |
| `dd_checklist_items` | Due-diligence work items per category                                    |
| `risks`              | Risk register; likelihood and impact stored, severity derived            |
| `decisions`          | Decision log: outcome, rationale, deciding role                          |
| `ownership_entries`  | Cap table over time                                                      |
| `financial_metrics`  | Reported, normalized or forecast figures per company and period          |
| `integration_tasks`  | Post-merger plan by workstream, with task dependencies                   |
| `audit_log`          | Append-only history of every material change                             |

Sell-side (`db/schema.sell-side.sql`), layered on top and reusing `target_companies`:

| Table                      | Purpose                                                                      |
| -------------------------- | ---------------------------------------------------------------------------- |
| `sale_mandates`            | One owner's sale process; current stage plus held-from stage                 |
| `earnings_adjustments`     | Add-back schedule with defensibility and evidence links                      |
| `valuation_runs`           | Immutable record of one valuation, with the inputs needed to replay it       |
| `valuation_method_results` | Per-method range, weight and applied multiple modifiers                      |
| `readiness_assessments`    | Current score per readiness dimension                                        |
| `readiness_findings`       | What a buyer will find, its valuation cost and its fix                       |
| `document_extractions`     | Proposals from automated document reading, authoritative only once confirmed |
| `lesson_progress`          | Which learning modules surfaced, why, and whether they were completed        |

`updated_at` columns are maintained by a shared trigger. Stage transition rules are deliberately not enforced in SQL; the domain layer owns them. Derived values — risk severity, readiness level, defensible EBITDA, blended enterprise value — are recomputed from inputs rather than stored, so changing a band or a weight needs no migration.

## Installation

Requires Node.js 22 or later. PostgreSQL 14 or later is only needed to apply the schema.

```
git clone https://github.com/issmailturann/ma-workflow-engine.git
cd ma-workflow-engine
npm ci
npm test
```

The package is not published to npm yet; consume it from source.

## Usage

Buy-side:

```ts
import { assessRisk, checklistProgress, transition } from './src/index.js';

// deal is a Deal row loaded from your store.
const result = transition(deal, 'due_diligence');
if (result.ok) {
  console.log(`now in ${result.deal.stage}`);
} else {
  console.log(`${result.code}: ${result.reason}`);
}

const { score, severity } = assessRisk(4, 4); // score 16, severity "critical"

const progress = checklistProgress(items); // ratio, counts and completion flag
```

Sell-side — normalize, price the company as it stands, then show what reaches the owner:

```ts
import {
  buildValueBridge,
  deriveActions,
  netProceeds,
  normalizeEarnings,
  readinessModifiers,
  toEquityValue,
  valueCompany,
} from './src/index.js';

// Reported profit is not the number you sell on.
const earnings = normalizeEarnings(1_400_000, adjustments);
// -> reported 1.40m, adjusted 1.95m, defensible 1.72m

// Open findings become named modifiers on the sector multiple.
const valuation = valueCompany({
  ebitdaMultiple: {
    metricValue: earnings.defensibleEbitda,
    multiple: { low: 5, base: 6, high: 7 },
    modifiers: readinessModifiers(findings), // e.g. concentration -0.8x
  },
});

const equity = toEquityValue(valuation.enterpriseValue, {
  netDebt: 1_650_000,
  workingCapitalAdjustment: -240_000,
});

// What the owner actually keeps, after structure, fees and tax.
const { netProceeds: net, retentionRatio } = netProceeds(equity.base, structure, costs);

// And the plan that closes the gap, ordered by value per month of work.
const bridge = buildValueBridge(equity, deriveActions(findings), earnings.defensibleEbitda);
```

Complete walk-throughs with synthetic data:

```
npx tsx examples/deal-lifecycle.ts    # a buyer evaluating a company
npx tsx examples/seller-journey.ts    # an owner preparing to sell one
```

## Scope and limitations

The sell-side engine produces indicative estimates for planning. It is not a valuation opinion, a fairness opinion, an audit, or tax or legal advice. `VALUATION_DISCLAIMER` and `PROCEEDS_DISCLAIMER` are attached to the result objects rather than to the interface, so the qualification travels with the number wherever it is rendered or exported.

Every sell-side default in `src/config.ts` — dimension weights, method weights, realization probabilities, effort-to-months mappings — is a documented starting assumption, not a market observation. Deployments are expected to replace them with their own transaction evidence.

Preparing an owner to sell is unregulated in most jurisdictions; introducing them to buyers, negotiating for them or taking a success fee is business brokerage and is licensed in many. Everything here sits on the preparation side of that line, and anything that crosses it needs local counsel first. See [docs/product-vision.md](docs/product-vision.md).

## Security

- The engine currently exposes no network surface: it is a schema plus pure functions.
- `audit_log` is designed append-only. In managed environments, grant only INSERT and SELECT on it.
- `documents` stores metadata and a SHA-256 content hash only; file bodies never enter the database.
- `document_extractions` is a proposal table, not a write path: extraction output reaches a mandate only after a human confirms it, and the schema enforces the confirmation timestamp.
- Sell-side tables hold the most confidential material a private company has — management accounts, cap table, contracts, and the fact that a sale is being considered at all. Tenant isolation, encryption at rest and a retention policy are prerequisites for the first external user, not later hardening.
- Role-based access control is on the roadmap and arrives together with the API layer. Until then, database privileges are the control plane.
- All example and test data is synthetic.
- To report a vulnerability, see [SECURITY.md](SECURITY.md).

## Status and roadmap

Status: early-stage / experimental — data model and domain core; API and admin panel are on the roadmap.

The data model and domain core are implemented and tested. Interfaces may still change without notice while we validate the model against real workflows.

Planned, in rough order:

- REST/GraphQL API over the data model, with tenant isolation and role-based access from the start
- Guided intake: the questionnaire that produces a first valuation with no document upload
- Readiness assessment flow that generates findings rather than requiring them to be written by hand
- Report generation: readiness report, valuation report, data room index
- Document intake and extraction, under the constraints in [docs/product-vision.md](docs/product-vision.md)
- Buy-side rehearsal: run the buyer's own diligence checklist against your company before they do
- React admin panel

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Short version: open an issue first, branch from `main`, keep pull requests small and make `npm run lint && npm test && npm run build` pass.

## License

MIT — see [LICENSE](LICENSE). Copyright (c) 2026 Quantum Orbit Labs.
