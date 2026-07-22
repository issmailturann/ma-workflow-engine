-- ma-workflow-engine — PostgreSQL data model
--
-- Relational foundation for M&A workflows: deal pipeline, due diligence,
-- risk register, decision log, ownership, financial metrics, post-merger
-- integration and an append-only audit log.
--
-- Requires PostgreSQL 14 or later. Apply to an empty database:
--   createdb ma_workflow
--   psql ma_workflow -f db/schema.sql
--
-- Deal stage transition rules are enforced in the domain layer
-- (src/domain/dealStages.ts), not in the database. The schema stores state;
-- the domain layer guards how state may change.

BEGIN;

-- ---------------------------------------------------------------------------
-- Enumerated types
-- ---------------------------------------------------------------------------

CREATE TYPE deal_stage AS ENUM (
  'sourcing',
  'screening',
  'indicative_offer',
  'due_diligence',
  'negotiation',
  'signing',
  'closing',
  'integration',
  'on_hold',
  'dropped'
);

CREATE TYPE dd_category AS ENUM (
  'corporate',
  'financial',
  'legal',
  'tax',
  'commercial',
  'technology',
  'hr',
  'other'
);

CREATE TYPE checklist_item_status AS ENUM (
  'pending',
  'in_progress',
  'blocked',
  'complete',
  'not_applicable'
);

CREATE TYPE document_request_status AS ENUM ('requested', 'received', 'waived');

CREATE TYPE risk_category AS ENUM (
  'financial',
  'legal',
  'tax',
  'operational',
  'commercial',
  'technology',
  'hr',
  'regulatory'
);

CREATE TYPE risk_status AS ENUM ('open', 'mitigating', 'accepted', 'closed');

CREATE TYPE decision_outcome AS ENUM ('approved', 'rejected', 'deferred');

CREATE TYPE holder_type AS ENUM ('individual', 'company', 'fund', 'other');

CREATE TYPE metric_code AS ENUM (
  'revenue',
  'ebitda',
  'ebit',
  'net_income',
  'net_debt',
  'equity',
  'capex',
  'working_capital'
);

CREATE TYPE metric_basis AS ENUM ('reported', 'normalized', 'forecast');

CREATE TYPE integration_workstream AS ENUM (
  'legal',
  'finance',
  'hr',
  'technology',
  'operations',
  'commercial'
);

CREATE TYPE integration_task_status AS ENUM (
  'planned',
  'in_progress',
  'blocked',
  'done',
  'cancelled'
);

CREATE TYPE audit_action AS ENUM (
  'created',
  'updated',
  'deleted',
  'stage_changed',
  'status_changed'
);

-- ---------------------------------------------------------------------------
-- Shared trigger: keep updated_at current on every row update
-- ---------------------------------------------------------------------------

CREATE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- Companies and deals
-- ---------------------------------------------------------------------------

CREATE TABLE target_companies (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  legal_name     text NOT NULL,
  jurisdiction   text NOT NULL,
  sector         text NOT NULL,
  employee_count integer CHECK (employee_count >= 0),
  founded_year   integer CHECK (founded_year BETWEEN 1800 AND 2100),
  notes          text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE target_companies IS
  'Companies under evaluation. Development and test data must be synthetic.';
COMMENT ON COLUMN target_companies.jurisdiction IS
  'ISO 3166-1 alpha-2 country code of incorporation.';

CREATE TABLE deals (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code              text NOT NULL UNIQUE,
  name              text NOT NULL,
  target_company_id uuid NOT NULL REFERENCES target_companies (id) ON DELETE RESTRICT,
  stage             deal_stage NOT NULL DEFAULT 'sourcing',
  previous_stage    deal_stage,
  enterprise_value  numeric(18, 2) CHECK (enterprise_value >= 0),
  currency          char(3) NOT NULL DEFAULT 'EUR',
  summary           text,
  stage_entered_at  timestamptz NOT NULL DEFAULT now(),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT deals_previous_stage_only_on_hold
    CHECK (previous_stage IS NULL OR stage = 'on_hold')
);

COMMENT ON TABLE deals IS
  'One row per acquisition process. Stage changes go through the domain state machine.';
COMMENT ON COLUMN deals.code IS
  'Human-readable deal identifier, e.g. AUR-2026-007.';
COMMENT ON COLUMN deals.previous_stage IS
  'Stage the deal was in before being put on hold; set only while stage = on_hold.';

-- ---------------------------------------------------------------------------
-- Due diligence: document requests, documents, checklist
-- ---------------------------------------------------------------------------

CREATE TABLE document_requests (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id     uuid NOT NULL REFERENCES deals (id) ON DELETE CASCADE,
  category    dd_category NOT NULL,
  title       text NOT NULL,
  description text,
  status      document_request_status NOT NULL DEFAULT 'requested',
  due_date    date,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE document_requests IS
  'Items on the information request list sent to the counterparty.';

CREATE TABLE documents (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id             uuid NOT NULL REFERENCES deals (id) ON DELETE CASCADE,
  document_request_id uuid REFERENCES document_requests (id) ON DELETE SET NULL,
  category            dd_category NOT NULL,
  title               text NOT NULL,
  file_name           text NOT NULL,
  mime_type           text NOT NULL,
  byte_size           bigint NOT NULL CHECK (byte_size >= 0),
  sha256_hex          char(64) NOT NULL,
  storage_uri         text NOT NULL,
  received_at         timestamptz NOT NULL DEFAULT now(),
  created_at          timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE documents IS
  'Document metadata only. File bodies live in external storage; the database keeps a pointer and a content hash.';
COMMENT ON COLUMN documents.sha256_hex IS
  'Lowercase hex SHA-256 of the file body, for integrity verification.';

CREATE TABLE dd_checklist_items (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id             uuid NOT NULL REFERENCES deals (id) ON DELETE CASCADE,
  category            dd_category NOT NULL,
  title               text NOT NULL,
  description         text,
  status              checklist_item_status NOT NULL DEFAULT 'pending',
  document_request_id uuid REFERENCES document_requests (id) ON DELETE SET NULL,
  sort_order          integer NOT NULL DEFAULT 0,
  completed_at        timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dd_checklist_items_completed_at_consistent
    CHECK ((status = 'complete') = (completed_at IS NOT NULL))
);

COMMENT ON TABLE dd_checklist_items IS
  'Due-diligence work items. Progress calculations live in src/domain/checklist.ts.';

-- ---------------------------------------------------------------------------
-- Risks and decisions
-- ---------------------------------------------------------------------------

CREATE TABLE risks (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id       uuid NOT NULL REFERENCES deals (id) ON DELETE CASCADE,
  category      risk_category NOT NULL,
  title         text NOT NULL,
  description   text,
  likelihood    smallint NOT NULL CHECK (likelihood BETWEEN 1 AND 5),
  impact        smallint NOT NULL CHECK (impact BETWEEN 1 AND 5),
  status        risk_status NOT NULL DEFAULT 'open',
  mitigation    text,
  owner_role    text,
  identified_at timestamptz NOT NULL DEFAULT now(),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE risks IS
  'Risk register per deal. Score and severity are derived in the domain layer (likelihood x impact).';
COMMENT ON COLUMN risks.owner_role IS
  'Functional role responsible for the risk, e.g. finance_lead. Not a person.';

CREATE TABLE decisions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id         uuid NOT NULL REFERENCES deals (id) ON DELETE CASCADE,
  title           text NOT NULL,
  rationale       text NOT NULL,
  outcome         decision_outcome NOT NULL,
  decided_by_role text NOT NULL,
  decided_at      timestamptz NOT NULL DEFAULT now(),
  related_risk_id uuid REFERENCES risks (id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE decisions IS
  'Decision log. Rows record what was decided, by which role and why; they are not updated afterwards.';

-- ---------------------------------------------------------------------------
-- Ownership and financial metrics
-- ---------------------------------------------------------------------------

CREATE TABLE ownership_entries (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target_company_id uuid NOT NULL REFERENCES target_companies (id) ON DELETE CASCADE,
  holder_name       text NOT NULL,
  holder_type       holder_type NOT NULL,
  share_class       text NOT NULL DEFAULT 'ordinary',
  share_percent     numeric(5, 2) NOT NULL CHECK (share_percent > 0 AND share_percent <= 100),
  valid_from        date NOT NULL,
  valid_to          date,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ownership_entries_valid_range
    CHECK (valid_to IS NULL OR valid_to > valid_from)
);

COMMENT ON TABLE ownership_entries IS
  'Cap table over time. An open valid_to means the holding is current. Sample data must be synthetic.';

CREATE TABLE financial_metrics (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target_company_id uuid NOT NULL REFERENCES target_companies (id) ON DELETE CASCADE,
  metric            metric_code NOT NULL,
  basis             metric_basis NOT NULL DEFAULT 'reported',
  period_start      date NOT NULL,
  period_end        date NOT NULL,
  value             numeric(18, 2) NOT NULL,
  currency          char(3) NOT NULL DEFAULT 'EUR',
  created_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT financial_metrics_period_valid CHECK (period_end >= period_start),
  CONSTRAINT financial_metrics_unique_series
    UNIQUE (target_company_id, metric, basis, period_start, period_end)
);

COMMENT ON TABLE financial_metrics IS
  'Reported, normalized or forecast figures per company and period. This is a modelling store, not financial advice.';

-- ---------------------------------------------------------------------------
-- Post-merger integration
-- ---------------------------------------------------------------------------

CREATE TABLE integration_tasks (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id            uuid NOT NULL REFERENCES deals (id) ON DELETE CASCADE,
  workstream         integration_workstream NOT NULL,
  title              text NOT NULL,
  description        text,
  status             integration_task_status NOT NULL DEFAULT 'planned',
  owner_role         text,
  due_date           date,
  depends_on_task_id uuid REFERENCES integration_tasks (id) ON DELETE SET NULL,
  completed_at       timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT integration_tasks_completed_at_consistent
    CHECK ((status = 'done') = (completed_at IS NOT NULL))
);

COMMENT ON TABLE integration_tasks IS
  'Post-merger integration plan, grouped by workstream, with optional task dependencies.';

-- ---------------------------------------------------------------------------
-- Audit log
-- ---------------------------------------------------------------------------

CREATE TABLE audit_log (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  actor_role  text NOT NULL,
  entity_type text NOT NULL,
  entity_id   uuid NOT NULL,
  action      audit_action NOT NULL,
  details     jsonb NOT NULL DEFAULT '{}'::jsonb
);

COMMENT ON TABLE audit_log IS
  'Append-only history of every material change. Rows are never updated or deleted; enforce with database privileges (GRANT INSERT, SELECT only).';
COMMENT ON COLUMN audit_log.actor_role IS
  'Functional role that made the change. Individual user accounts arrive with the API layer.';
COMMENT ON COLUMN audit_log.entity_type IS
  'Table name of the affected row, e.g. deals or risks.';

-- ---------------------------------------------------------------------------
-- Indexes on foreign keys and frequent filters
-- ---------------------------------------------------------------------------

CREATE INDEX deals_target_company_idx ON deals (target_company_id);
CREATE INDEX deals_stage_idx ON deals (stage);
CREATE INDEX document_requests_deal_idx ON document_requests (deal_id);
CREATE INDEX documents_deal_idx ON documents (deal_id);
CREATE INDEX documents_request_idx ON documents (document_request_id);
CREATE INDEX dd_checklist_items_deal_idx ON dd_checklist_items (deal_id);
CREATE INDEX risks_deal_idx ON risks (deal_id);
CREATE INDEX decisions_deal_idx ON decisions (deal_id);
CREATE INDEX ownership_entries_company_idx ON ownership_entries (target_company_id);
CREATE INDEX financial_metrics_company_idx ON financial_metrics (target_company_id);
CREATE INDEX integration_tasks_deal_idx ON integration_tasks (deal_id);
CREATE INDEX integration_tasks_depends_on_idx ON integration_tasks (depends_on_task_id);
CREATE INDEX audit_log_entity_idx ON audit_log (entity_type, entity_id, occurred_at);

-- ---------------------------------------------------------------------------
-- updated_at triggers
-- ---------------------------------------------------------------------------

CREATE TRIGGER target_companies_set_updated_at
  BEFORE UPDATE ON target_companies
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER deals_set_updated_at
  BEFORE UPDATE ON deals
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER document_requests_set_updated_at
  BEFORE UPDATE ON document_requests
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER dd_checklist_items_set_updated_at
  BEFORE UPDATE ON dd_checklist_items
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER risks_set_updated_at
  BEFORE UPDATE ON risks
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER integration_tasks_set_updated_at
  BEFORE UPDATE ON integration_tasks
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMIT;
