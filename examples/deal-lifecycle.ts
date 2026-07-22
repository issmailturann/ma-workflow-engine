/**
 * Synthetic deal lifecycle walk-through.
 *
 * Run with: npx tsx examples/deal-lifecycle.ts
 *
 * All names, figures and identifiers below are fictional. The example uses
 * only the pure domain core; no database is required.
 */

import {
  assessRisk,
  checklistProgress,
  outstandingItems,
  summarizeRisks,
  transition,
  type ChecklistItemStatus,
  type Deal,
  type DealStage,
  type DueDiligenceCategory,
  type DueDiligenceChecklistItem,
  type Risk,
  type RiskCategory,
  type RiskRating,
  type RiskStatus,
  type TargetCompany,
} from '../src/index.js';

// --- Deterministic clock ----------------------------------------------------

const start = new Date('2026-02-02T09:00:00Z');
let dayOffset = 0;

function nextTimestamp(): Date {
  dayOffset += 7;
  return new Date(start.getTime() + dayOffset * 24 * 60 * 60 * 1000);
}

// --- Synthetic data ----------------------------------------------------------

const target: TargetCompany = {
  id: '00000000-0000-4000-8000-000000000101',
  legalName: 'Aurora Componentry GmbH',
  jurisdiction: 'DE',
  sector: 'Precision industrial components',
  employeeCount: 240,
  foundedYear: 1998,
  notes: 'Synthetic example company.',
  createdAt: start,
  updatedAt: start,
};

let deal: Deal = {
  id: '00000000-0000-4000-8000-000000000102',
  code: 'AUR-2026-007',
  name: 'Project Meridian',
  targetCompanyId: target.id,
  stage: 'sourcing',
  previousStage: null,
  enterpriseValue: 46_500_000,
  currency: 'EUR',
  summary: 'Add-on acquisition of a precision components supplier.',
  stageEnteredAt: start,
  createdAt: start,
  updatedAt: start,
};

let idCounter = 0;

function nextId(): string {
  idCounter += 1;
  return `00000000-0000-4000-8000-${String(200 + idCounter).padStart(12, '0')}`;
}

function makeRisk(
  title: string,
  category: RiskCategory,
  likelihood: RiskRating,
  impact: RiskRating,
  status: RiskStatus,
): Risk {
  const at = new Date(start.getTime() + 30 * 24 * 60 * 60 * 1000);
  return {
    id: nextId(),
    dealId: deal.id,
    category,
    title,
    description: null,
    likelihood,
    impact,
    status,
    mitigation: null,
    ownerRole: 'deal_lead',
    identifiedAt: at,
    createdAt: at,
    updatedAt: at,
  };
}

function makeItem(
  title: string,
  category: DueDiligenceCategory,
  status: ChecklistItemStatus,
  sortOrder: number,
): DueDiligenceChecklistItem {
  const at = new Date(start.getTime() + 30 * 24 * 60 * 60 * 1000);
  return {
    id: nextId(),
    dealId: deal.id,
    category,
    title,
    description: null,
    status,
    documentRequestId: null,
    sortOrder,
    completedAt: status === 'complete' ? at : null,
    createdAt: at,
    updatedAt: at,
  };
}

// --- Helpers ------------------------------------------------------------------

function advance(current: Deal, targetStage: DealStage): Deal {
  const result = transition(current, targetStage, nextTimestamp());
  if (!result.ok) {
    throw new Error(`unexpected blocked transition: ${result.reason}`);
  }
  const date = result.deal.stageEnteredAt.toISOString().slice(0, 10);
  console.log(`  ${result.from} -> ${result.to}  (${date})`);
  return result.deal;
}

// --- Walk-through -------------------------------------------------------------

console.log('ma-workflow-engine — synthetic deal lifecycle\n');

console.log('Target');
console.log(
  `  ${target.legalName} (${target.jurisdiction}, ${target.sector.toLowerCase()}, ` +
    `${String(target.employeeCount)} employees)\n`,
);

console.log(`Deal ${deal.code} — ${deal.name}`);
deal = advance(deal, 'screening');
deal = advance(deal, 'indicative_offer');
deal = advance(deal, 'due_diligence');

// A guard in action: the state machine refuses to skip ahead.
const premature = transition(deal, 'signing', nextTimestamp());
if (!premature.ok) {
  console.log(`  blocked (${premature.code}): ${premature.reason}`);
}

// The deal pauses while the counterparty restates interim figures, then resumes.
deal = advance(deal, 'on_hold');
deal = advance(deal, 'due_diligence');
deal = advance(deal, 'negotiation');
deal = advance(deal, 'signing');
deal = advance(deal, 'closing');
deal = advance(deal, 'integration');
console.log(`  final stage: ${deal.stage}\n`);

// --- Risk register -------------------------------------------------------------

const risks: Risk[] = [
  makeRisk('Customer concentration above 40 percent', 'commercial', 4, 4, 'open'),
  makeRisk('Key engineer retention through integration', 'hr', 3, 3, 'mitigating'),
  makeRisk('Open tax audit for fiscal year 2023', 'tax', 2, 4, 'open'),
  makeRisk('ERP end-of-life within 18 months', 'technology', 3, 4, 'accepted'),
];

console.log('Risk register');
for (const risk of risks) {
  const assessment = assessRisk(risk.likelihood, risk.impact);
  const label = `${assessment.severity} (${String(assessment.score)})`;
  console.log(`  ${label.padEnd(14)} ${risk.title} [${risk.status}]`);
}

const registerSummary = summarizeRisks(risks);
console.log(
  `  summary: ${String(registerSummary.total)} risks, ${String(registerSummary.openCount)} open, ` +
    `highest open severity: ${registerSummary.highestOpenSeverity ?? 'none'}\n`,
);

// --- Due-diligence checklist -----------------------------------------------------

const checklist: DueDiligenceChecklistItem[] = [
  makeItem('Audited financial statements 2023 to 2025', 'financial', 'complete', 1),
  makeItem('Normalized EBITDA bridge', 'financial', 'in_progress', 2),
  makeItem('Material customer and supplier contracts', 'legal', 'blocked', 3),
  makeItem('Corporate structure and shareholder register', 'corporate', 'complete', 4),
  makeItem('Transfer pricing documentation', 'tax', 'pending', 5),
  makeItem('Environmental permits', 'other', 'not_applicable', 6),
];

const progress = checklistProgress(checklist);
console.log('Due-diligence checklist');
console.log(
  `  ${String(progress.completed)} of ${String(progress.applicable)} applicable items complete ` +
    `(${String(Math.round(progress.completionRatio * 100))} percent)`,
);
console.log('  outstanding:');
for (const item of outstandingItems(checklist)) {
  console.log(`    - ${item.title} [${item.status}]`);
}
