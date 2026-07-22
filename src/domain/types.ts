/**
 * Typed mirror of the PostgreSQL data model in `db/schema.sql`.
 *
 * Conventions:
 * - `uuid` columns are typed as `Uuid` (a string).
 * - `timestamptz` columns are typed as `Date`.
 * - `date` columns are typed as `IsoDate` (a `YYYY-MM-DD` string).
 * - `numeric` money columns are typed as `number`. A persistence layer that
 *   needs exact decimal arithmetic should map them to a decimal type instead.
 */

/** UUID primary or foreign key. */
export type Uuid = string;

/** Calendar date encoded as a `YYYY-MM-DD` string (SQL `date`). */
export type IsoDate = string;

// ---------------------------------------------------------------------------
// Enumerations (mirroring the PostgreSQL enum types)
// ---------------------------------------------------------------------------

/** Mirrors enum `deal_stage`. */
export const DEAL_STAGES = [
  'sourcing',
  'screening',
  'indicative_offer',
  'due_diligence',
  'negotiation',
  'signing',
  'closing',
  'integration',
  'on_hold',
  'dropped',
] as const;

export type DealStage = (typeof DEAL_STAGES)[number];

/** Mirrors enum `dd_category`. */
export const DUE_DILIGENCE_CATEGORIES = [
  'corporate',
  'financial',
  'legal',
  'tax',
  'commercial',
  'technology',
  'hr',
  'other',
] as const;

export type DueDiligenceCategory = (typeof DUE_DILIGENCE_CATEGORIES)[number];

/** Mirrors enum `checklist_item_status`. */
export const CHECKLIST_ITEM_STATUSES = [
  'pending',
  'in_progress',
  'blocked',
  'complete',
  'not_applicable',
] as const;

export type ChecklistItemStatus = (typeof CHECKLIST_ITEM_STATUSES)[number];

/** Mirrors enum `document_request_status`. */
export const DOCUMENT_REQUEST_STATUSES = ['requested', 'received', 'waived'] as const;

export type DocumentRequestStatus = (typeof DOCUMENT_REQUEST_STATUSES)[number];

/** Mirrors enum `risk_category`. */
export const RISK_CATEGORIES = [
  'financial',
  'legal',
  'tax',
  'operational',
  'commercial',
  'technology',
  'hr',
  'regulatory',
] as const;

export type RiskCategory = (typeof RISK_CATEGORIES)[number];

/** Mirrors enum `risk_status`. */
export const RISK_STATUSES = ['open', 'mitigating', 'accepted', 'closed'] as const;

export type RiskStatus = (typeof RISK_STATUSES)[number];

/** Mirrors enum `decision_outcome`. */
export const DECISION_OUTCOMES = ['approved', 'rejected', 'deferred'] as const;

export type DecisionOutcome = (typeof DECISION_OUTCOMES)[number];

/** Mirrors enum `holder_type`. */
export const HOLDER_TYPES = ['individual', 'company', 'fund', 'other'] as const;

export type HolderType = (typeof HOLDER_TYPES)[number];

/** Mirrors enum `metric_code`. */
export const METRIC_CODES = [
  'revenue',
  'ebitda',
  'ebit',
  'net_income',
  'net_debt',
  'equity',
  'capex',
  'working_capital',
] as const;

export type MetricCode = (typeof METRIC_CODES)[number];

/** Mirrors enum `metric_basis`. */
export const METRIC_BASES = ['reported', 'normalized', 'forecast'] as const;

export type MetricBasis = (typeof METRIC_BASES)[number];

/** Mirrors enum `integration_workstream`. */
export const INTEGRATION_WORKSTREAMS = [
  'legal',
  'finance',
  'hr',
  'technology',
  'operations',
  'commercial',
] as const;

export type IntegrationWorkstream = (typeof INTEGRATION_WORKSTREAMS)[number];

/** Mirrors enum `integration_task_status`. */
export const INTEGRATION_TASK_STATUSES = [
  'planned',
  'in_progress',
  'blocked',
  'done',
  'cancelled',
] as const;

export type IntegrationTaskStatus = (typeof INTEGRATION_TASK_STATUSES)[number];

/** Mirrors enum `audit_action`. */
export const AUDIT_ACTIONS = [
  'created',
  'updated',
  'deleted',
  'stage_changed',
  'status_changed',
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

// ---------------------------------------------------------------------------
// Domain-only value types (derived, not stored)
// ---------------------------------------------------------------------------

/** Discrete 1 to 5 rating used for both risk likelihood and risk impact. */
export type RiskRating = 1 | 2 | 3 | 4 | 5;

/**
 * Severity band derived from likelihood times impact. Not stored in the
 * database; see `src/domain/riskScoring.ts` and the bands in `src/config.ts`.
 */
export const RISK_SEVERITIES = ['low', 'moderate', 'high', 'critical'] as const;

export type RiskSeverity = (typeof RISK_SEVERITIES)[number];

// ---------------------------------------------------------------------------
// Row types (one interface per table)
// ---------------------------------------------------------------------------

/** Mirrors table `target_companies`. */
export interface TargetCompany {
  readonly id: Uuid;
  legalName: string;
  /** ISO 3166-1 alpha-2 country code of incorporation. */
  jurisdiction: string;
  sector: string;
  employeeCount: number | null;
  foundedYear: number | null;
  notes: string | null;
  readonly createdAt: Date;
  updatedAt: Date;
}

/** Mirrors table `deals`. */
export interface Deal {
  readonly id: Uuid;
  /** Human-readable deal identifier, e.g. AUR-2026-007. */
  code: string;
  name: string;
  targetCompanyId: Uuid;
  stage: DealStage;
  /** Stage the deal was in before being put on hold; set only while `stage` is `on_hold`. */
  previousStage: DealStage | null;
  enterpriseValue: number | null;
  currency: string;
  summary: string | null;
  stageEnteredAt: Date;
  readonly createdAt: Date;
  updatedAt: Date;
}

/** Mirrors table `document_requests`. */
export interface DocumentRequest {
  readonly id: Uuid;
  dealId: Uuid;
  category: DueDiligenceCategory;
  title: string;
  description: string | null;
  status: DocumentRequestStatus;
  dueDate: IsoDate | null;
  readonly createdAt: Date;
  updatedAt: Date;
}

/** Mirrors table `documents`. Metadata only; file bodies live in external storage. */
export interface DocumentRecord {
  readonly id: Uuid;
  dealId: Uuid;
  documentRequestId: Uuid | null;
  category: DueDiligenceCategory;
  title: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
  /** Lowercase hex SHA-256 of the file body. */
  sha256Hex: string;
  storageUri: string;
  receivedAt: Date;
  readonly createdAt: Date;
}

/** Mirrors table `dd_checklist_items`. */
export interface DueDiligenceChecklistItem {
  readonly id: Uuid;
  dealId: Uuid;
  category: DueDiligenceCategory;
  title: string;
  description: string | null;
  status: ChecklistItemStatus;
  documentRequestId: Uuid | null;
  sortOrder: number;
  completedAt: Date | null;
  readonly createdAt: Date;
  updatedAt: Date;
}

/** Mirrors table `risks`. Score and severity are derived, not stored. */
export interface Risk {
  readonly id: Uuid;
  dealId: Uuid;
  category: RiskCategory;
  title: string;
  description: string | null;
  likelihood: RiskRating;
  impact: RiskRating;
  status: RiskStatus;
  mitigation: string | null;
  /** Functional role responsible for the risk, e.g. finance_lead. Not a person. */
  ownerRole: string | null;
  identifiedAt: Date;
  readonly createdAt: Date;
  updatedAt: Date;
}

/** Mirrors table `decisions`. Rows are written once and not updated afterwards. */
export interface Decision {
  readonly id: Uuid;
  dealId: Uuid;
  title: string;
  rationale: string;
  outcome: DecisionOutcome;
  decidedByRole: string;
  decidedAt: Date;
  relatedRiskId: Uuid | null;
  readonly createdAt: Date;
}

/** Mirrors table `ownership_entries`. */
export interface OwnershipEntry {
  readonly id: Uuid;
  targetCompanyId: Uuid;
  holderName: string;
  holderType: HolderType;
  shareClass: string;
  /** Percentage in (0, 100]. */
  sharePercent: number;
  validFrom: IsoDate;
  /** Null while the holding is current. */
  validTo: IsoDate | null;
  readonly createdAt: Date;
}

/** Mirrors table `financial_metrics`. */
export interface FinancialMetric {
  readonly id: Uuid;
  targetCompanyId: Uuid;
  metric: MetricCode;
  basis: MetricBasis;
  periodStart: IsoDate;
  periodEnd: IsoDate;
  value: number;
  currency: string;
  readonly createdAt: Date;
}

/** Mirrors table `integration_tasks`. */
export interface IntegrationTask {
  readonly id: Uuid;
  dealId: Uuid;
  workstream: IntegrationWorkstream;
  title: string;
  description: string | null;
  status: IntegrationTaskStatus;
  ownerRole: string | null;
  dueDate: IsoDate | null;
  dependsOnTaskId: Uuid | null;
  completedAt: Date | null;
  readonly createdAt: Date;
  updatedAt: Date;
}

/** Mirrors table `audit_log`. Append-only; rows are never updated or deleted. */
export interface AuditLogEntry {
  readonly id: Uuid;
  readonly occurredAt: Date;
  readonly actorRole: string;
  /** Table name of the affected row, e.g. `deals` or `risks`. */
  readonly entityType: string;
  readonly entityId: Uuid;
  readonly action: AuditAction;
  readonly details: Readonly<Record<string, unknown>>;
}
