-- ma-workflow-engine — sell-side data model
--
-- Layers the seller's half of the model on top of db/schema.sql: sale
-- mandates, earnings normalization, valuation runs, exit readiness and the
-- learning plan.
--
-- Requires PostgreSQL 14 or later, applied after the base schema:
--   psql ma_workflow -f db/schema.sql
--   psql ma_workflow -f db/schema.sell-side.sql
--
-- Reuses target_companies rather than duplicating it: the same company record
-- serves a buyer evaluating it and an owner preparing to sell it.
--
-- As in the base schema, transition rules are enforced in the domain layer
-- (src/sellside/saleStages.ts), not in SQL. Derived values — severity,
-- readiness level, defensible EBITDA, blended enterprise value — are
-- deliberately not stored: they are recomputed from inputs so that changing a
-- band or a weight does not require a data migration.

BEGIN;

-- ---------------------------------------------------------------------------
-- Enumerated types
-- ---------------------------------------------------------------------------

CREATE TYPE sale_stage AS ENUM (
  'preparation',
  'valuation',
  'materials',
  'buyer_outreach',
  'indications',
  'management_meetings',
  'letter_of_intent',
  'due_diligence',
  'agreement_negotiation',
  'signing',
  'closing',
  'post_closing',
  'on_hold',
  'abandoned'
);

CREATE TYPE exit_route AS ENUM (
  'strategic_sale',
  'financial_sale',
  'management_buyout',
  'partial_stake',
  'merger',
  'undecided'
);

CREATE TYPE adjustment_category AS ENUM (
  'owner_compensation',
  'related_party_rent',
  'personal_expense',
  'non_recurring',
  'discontinued_operation',
  'non_operating_result',
  'accounting_policy',
  'pro_forma'
);

CREATE TYPE adjustment_defensibility AS ENUM ('high', 'medium', 'low');

CREATE TYPE valuation_method AS ENUM (
  'ebitda_multiple',
  'revenue_multiple',
  'discounted_cash_flow',
  'asset_based',
  'precedent_transactions'
);

CREATE TYPE readiness_dimension AS ENUM (
  'financial_records',
  'earnings_quality',
  'customer_concentration',
  'owner_dependency',
  'management_depth',
  'legal_corporate',
  'contracts',
  'intellectual_property',
  'tax_compliance',
  'hr_employment',
  'systems_and_data',
  'growth_story'
);

CREATE TYPE remediation_effort AS ENUM ('quick_win', 'moderate', 'major', 'structural');

CREATE TYPE extraction_status AS ENUM ('pending', 'extracted', 'confirmed', 'rejected');

-- ---------------------------------------------------------------------------
-- Mandates
-- ---------------------------------------------------------------------------

CREATE TABLE sale_mandates (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code                    text NOT NULL UNIQUE,
  company_id              uuid NOT NULL REFERENCES target_companies (id) ON DELETE RESTRICT,
  stage                   sale_stage NOT NULL DEFAULT 'preparation',
  previous_stage          sale_stage,
  exit_route              exit_route NOT NULL DEFAULT 'undecided',
  currency                char(3) NOT NULL DEFAULT 'EUR',
  owner_price_expectation numeric(18, 2) CHECK (owner_price_expectation >= 0),
  target_close_date       date,
  stage_entered_at        timestamptz NOT NULL DEFAULT now(),
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sale_mandates_previous_stage_only_on_hold
    CHECK (previous_stage IS NULL OR stage = 'on_hold')
);

COMMENT ON TABLE sale_mandates IS
  'One owner''s sale process. Outlives any individual buyer conversation.';
COMMENT ON COLUMN sale_mandates.owner_price_expectation IS
  'Recorded before analysis runs so the gap to the analysed range stays visible.';

CREATE INDEX sale_mandates_company_id_idx ON sale_mandates (company_id);
CREATE INDEX sale_mandates_stage_idx ON sale_mandates (stage);

-- ---------------------------------------------------------------------------
-- Earnings normalization
-- ---------------------------------------------------------------------------

CREATE TABLE earnings_adjustments (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mandate_id           uuid NOT NULL REFERENCES sale_mandates (id) ON DELETE CASCADE,
  category             adjustment_category NOT NULL,
  title                text NOT NULL,
  amount               numeric(18, 2) NOT NULL,
  defensibility        adjustment_defensibility NOT NULL DEFAULT 'medium',
  rationale            text NOT NULL,
  evidence_document_id uuid REFERENCES documents (id) ON DELETE SET NULL,
  period_start         date NOT NULL,
  period_end           date NOT NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT earnings_adjustments_period_ordered CHECK (period_end >= period_start)
);

COMMENT ON TABLE earnings_adjustments IS
  'Add-back schedule. Signed amounts: positive increases adjusted EBITDA.';
COMMENT ON COLUMN earnings_adjustments.defensibility IS
  'How likely a buyer accepts the adjustment. Drives defensible EBITDA in the domain layer.';

CREATE INDEX earnings_adjustments_mandate_id_idx ON earnings_adjustments (mandate_id);

-- ---------------------------------------------------------------------------
-- Valuation
-- ---------------------------------------------------------------------------

CREATE TABLE valuation_runs (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mandate_id       uuid NOT NULL REFERENCES sale_mandates (id) ON DELETE CASCADE,
  run_at           timestamptz NOT NULL DEFAULT now(),
  currency         char(3) NOT NULL DEFAULT 'EUR',
  -- The earnings figure the run was based on, stored so a historic run stays
  -- reproducible after the adjustment schedule changes.
  basis_earnings   numeric(18, 2) NOT NULL,
  enterprise_low   numeric(18, 2) NOT NULL,
  enterprise_base  numeric(18, 2) NOT NULL,
  enterprise_high  numeric(18, 2) NOT NULL,
  -- Full inputs, so a run can be replayed and audited.
  inputs           jsonb NOT NULL DEFAULT '{}'::jsonb,
  notes            text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT valuation_runs_range_ordered
    CHECK (enterprise_low <= enterprise_base AND enterprise_base <= enterprise_high)
);

COMMENT ON TABLE valuation_runs IS
  'Immutable record of one valuation. Never updated; a new estimate is a new row.';

CREATE INDEX valuation_runs_mandate_id_run_at_idx ON valuation_runs (mandate_id, run_at DESC);

CREATE TABLE valuation_method_results (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  valuation_run_id   uuid NOT NULL REFERENCES valuation_runs (id) ON DELETE CASCADE,
  method             valuation_method NOT NULL,
  weight             numeric(6, 5) NOT NULL CHECK (weight BETWEEN 0 AND 1),
  enterprise_low     numeric(18, 2) NOT NULL,
  enterprise_base    numeric(18, 2) NOT NULL,
  enterprise_high    numeric(18, 2) NOT NULL,
  effective_multiple numeric(8, 3),
  modifiers          jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT valuation_method_results_unique_method UNIQUE (valuation_run_id, method)
);

COMMENT ON COLUMN valuation_method_results.modifiers IS
  'Named multiple adjustments applied, so the derivation stays visible to the owner.';

-- ---------------------------------------------------------------------------
-- Exit readiness
-- ---------------------------------------------------------------------------

CREATE TABLE readiness_assessments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mandate_id  uuid NOT NULL REFERENCES sale_mandates (id) ON DELETE CASCADE,
  dimension   readiness_dimension NOT NULL,
  score       smallint NOT NULL CHECK (score BETWEEN 0 AND 100),
  note        text,
  assessed_at timestamptz NOT NULL DEFAULT now(),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT readiness_assessments_one_per_dimension UNIQUE (mandate_id, dimension)
);

COMMENT ON TABLE readiness_assessments IS
  'Current score per dimension. The overall score and level are derived, never stored.';

CREATE TABLE readiness_findings (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mandate_id       uuid NOT NULL REFERENCES sale_mandates (id) ON DELETE CASCADE,
  dimension        readiness_dimension NOT NULL,
  title            text NOT NULL,
  observation      text NOT NULL,
  multiple_impact  numeric(6, 3) NOT NULL DEFAULT 0 CHECK (multiple_impact <= 0),
  remediation      text,
  effort           remediation_effort NOT NULL DEFAULT 'moderate',
  estimated_months smallint NOT NULL DEFAULT 0 CHECK (estimated_months >= 0),
  -- Curriculum module identifier; the catalog lives in the content system,
  -- so this is intentionally not a foreign key.
  lesson_id        text,
  resolved         boolean NOT NULL DEFAULT false,
  resolved_at      timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT readiness_findings_resolved_at_consistent
    CHECK ((resolved AND resolved_at IS NOT NULL) OR (NOT resolved AND resolved_at IS NULL))
);

COMMENT ON COLUMN readiness_findings.multiple_impact IS
  'Turns of EBITDA multiple lost, at most 0. Findings reduce value; fixes recover it.';

CREATE INDEX readiness_findings_mandate_open_idx
  ON readiness_findings (mandate_id) WHERE NOT resolved;

-- ---------------------------------------------------------------------------
-- Document intake and extraction
-- ---------------------------------------------------------------------------

CREATE TABLE document_extractions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id   uuid NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
  mandate_id    uuid NOT NULL REFERENCES sale_mandates (id) ON DELETE CASCADE,
  status        extraction_status NOT NULL DEFAULT 'pending',
  -- Structured facts proposed by the extraction pipeline, each carrying its
  -- own provenance. Never applied to the mandate without confirmation.
  proposed      jsonb NOT NULL DEFAULT '{}'::jsonb,
  confidence    numeric(4, 3) CHECK (confidence BETWEEN 0 AND 1),
  model_version text,
  confirmed_by  text,
  confirmed_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT document_extractions_confirmed_consistent
    CHECK ((status = 'confirmed') = (confirmed_at IS NOT NULL))
);

COMMENT ON TABLE document_extractions IS
  'Proposals from automated document reading. A proposal is never authoritative: '
  'nothing reaches a valuation until a human confirms it.';
COMMENT ON COLUMN document_extractions.proposed IS
  'Extracted facts with page and line provenance, so every figure traces back to a source.';

CREATE INDEX document_extractions_mandate_status_idx
  ON document_extractions (mandate_id, status);

-- ---------------------------------------------------------------------------
-- Learning plan
-- ---------------------------------------------------------------------------

CREATE TABLE lesson_progress (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mandate_id   uuid NOT NULL REFERENCES sale_mandates (id) ON DELETE CASCADE,
  lesson_id    text NOT NULL,
  -- Why this module surfaced: a stage, a finding, or an explicit request.
  triggered_by text NOT NULL,
  completed_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lesson_progress_unique_per_mandate UNIQUE (mandate_id, lesson_id)
);

COMMENT ON TABLE lesson_progress IS
  'Which modules were surfaced to an owner, why, and whether they were completed.';

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

CREATE TRIGGER sale_mandates_set_updated_at
  BEFORE UPDATE ON sale_mandates
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER earnings_adjustments_set_updated_at
  BEFORE UPDATE ON earnings_adjustments
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER readiness_assessments_set_updated_at
  BEFORE UPDATE ON readiness_assessments
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER readiness_findings_set_updated_at
  BEFORE UPDATE ON readiness_findings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER document_extractions_set_updated_at
  BEFORE UPDATE ON document_extractions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER lesson_progress_set_updated_at
  BEFORE UPDATE ON lesson_progress
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMIT;
