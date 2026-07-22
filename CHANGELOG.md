# Changelog

## 0.1.0 — 2026-07-22

Initial public release: the data model and the domain core, nothing more.

- PostgreSQL schema for deals, target companies, document requests, document metadata, due-diligence checklist items, risks, decisions, ownership entries, financial metrics, integration tasks and an append-only audit log.
- Deal stage state machine with an explicit transition map, hold and resume guards, and result objects carrying guard reasons.
- Risk scoring (likelihood times impact) with configurable severity bands.
- Due-diligence checklist progress calculations.
- Unit tests for the domain core and a runnable synthetic example.

No API, persistence layer, authentication or user interface yet; see the roadmap in the README.
