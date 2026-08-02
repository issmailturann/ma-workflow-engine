/**
 * A founder preparing to sell, end to end.
 *
 * Run with: npx tsx examples/seller-journey.ts
 *
 * All names, figures and identifiers below are fictional. The example uses
 * only the pure domain core; no database is required.
 *
 * The story it tells is the product in miniature. An owner arrives with a
 * number in their head. The engine normalizes their earnings, scores how ready
 * the company is, prices it as it actually stands, shows what the money looks
 * like after structure and tax, and turns the gap between the two numbers into
 * a dated plan of work.
 */

import {
  assessMarketReadiness,
  buildValueBridge,
  compareOffers,
  deriveActions,
  earliestMarketDate,
  expectationGap,
  impliedMultiple,
  lessonsForFindings,
  lessonsForStage,
  netProceeds,
  normalizeEarnings,
  readinessModifiers,
  scoreReadiness,
  summarizeFindings,
  toEquityValue,
  totalMinutes,
  transitionSale,
  upliftPerMonthOfDelay,
  valueCompany,
  withPrerequisites,
  type ConsiderationStructure,
  type DimensionAssessment,
  type EarningsAdjustment,
  type ReadinessFinding,
  type SaleMandate,
  type TransactionCosts,
} from '../src/index.js';

// --- Deterministic clock ----------------------------------------------------

const T0 = new Date('2026-02-02T09:00:00Z');

// --- Formatting -------------------------------------------------------------

const money = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'EUR',
  maximumFractionDigits: 0,
});

function fmt(value: number): string {
  return money.format(value);
}

function range(r: { low: number; base: number; high: number }): string {
  return `${fmt(r.low)} — ${fmt(r.high)} (base ${fmt(r.base)})`;
}

function heading(title: string): void {
  console.log(`\n${'='.repeat(72)}\n${title}\n${'='.repeat(72)}`);
}

/** Shorten at a word boundary rather than mid-word. */
function truncate(text: string, max: number): string {
  if (text.length <= max) {
    return text;
  }
  const cut = text.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return `${lastSpace > max / 2 ? cut.slice(0, lastSpace) : cut}...`;
}

// --- The company ------------------------------------------------------------

const MANDATE_ID = '00000000-0000-4000-8000-000000000010';

let mandate: SaleMandate = {
  id: MANDATE_ID,
  code: 'SM-2026-014',
  companyId: '00000000-0000-4000-8000-000000000001',
  stage: 'preparation',
  previousStage: null,
  exitRoute: 'strategic_sale',
  currency: 'EUR',
  // What the owner believes the company is worth on day one.
  ownerPriceExpectation: 12_000_000,
  targetCloseDate: '2027-06-30',
  stageEnteredAt: T0,
  createdAt: T0,
  updatedAt: T0,
};

const REPORTED_EBITDA = 1_400_000;
const REVENUE = 9_200_000;

heading('1. Where the owner starts');
console.log(`Mandate ${mandate.code}, stage "${mandate.stage}", route "${mandate.exitRoute}".`);
console.log(`Reported EBITDA: ${fmt(REPORTED_EBITDA)} on revenue of ${fmt(REVENUE)}.`);
console.log(`Owner's expectation: ${fmt(mandate.ownerPriceExpectation ?? 0)}.`);
console.log(
  `That is an implied ${(impliedMultiple(mandate.ownerPriceExpectation ?? 0, REPORTED_EBITDA) ?? 0).toFixed(1)}x ` +
    'on reported EBITDA — the number to test, not to argue with.',
);

// --- Step 1: normalize the earnings -----------------------------------------

let adjustmentCounter = 0;

function adjustment(
  fields: Omit<EarningsAdjustment, 'id' | 'mandateId' | 'createdAt' | 'updatedAt'>,
): EarningsAdjustment {
  adjustmentCounter += 1;
  return {
    id: `00000000-0000-4000-8000-${String(adjustmentCounter).padStart(12, '0')}`,
    mandateId: MANDATE_ID,
    createdAt: T0,
    updatedAt: T0,
    ...fields,
  };
}

const adjustments: EarningsAdjustment[] = [
  adjustment({
    category: 'owner_compensation',
    title: 'Owner salary above the market rate for the role',
    amount: 220_000,
    defensibility: 'high',
    rationale:
      'Owner draws 340k; a general manager doing the same job costs 120k. Benchmarked against ' +
      'two recruitment quotes.',
    evidenceDocumentId: '00000000-0000-4000-8000-0000000000a1',
    periodStart: '2025-01-01',
    periodEnd: '2025-12-31',
  }),
  adjustment({
    category: 'related_party_rent',
    title: 'Warehouse rented from the owner below market',
    amount: -85_000,
    defensibility: 'high',
    rationale:
      'Rent is 60k against a market rate of 145k. The buyer will pay market, so the charge ' +
      'increases, not decreases.',
    evidenceDocumentId: '00000000-0000-4000-8000-0000000000a2',
    periodStart: '2025-01-01',
    periodEnd: '2025-12-31',
  }),
  adjustment({
    category: 'personal_expense',
    title: 'Family vehicles and travel run through the company',
    amount: 95_000,
    defensibility: 'medium',
    rationale: 'Reconstructed from the ledger. Roughly a third of the items lack invoices.',
    evidenceDocumentId: null,
    periodStart: '2025-01-01',
    periodEnd: '2025-12-31',
  }),
  adjustment({
    category: 'non_recurring',
    title: 'Settlement of the 2025 supplier dispute',
    amount: 140_000,
    defensibility: 'high',
    rationale: 'Single settlement, closed by court record. No comparable claim outstanding.',
    evidenceDocumentId: '00000000-0000-4000-8000-0000000000a3',
    periodStart: '2025-01-01',
    periodEnd: '2025-12-31',
  }),
  adjustment({
    category: 'pro_forma',
    title: 'Annualised effect of the April 2025 price increase',
    amount: 180_000,
    defensibility: 'low',
    rationale:
      'Assumes the increase holds across the full year with no volume loss. Eight months of ' +
      'evidence, and volume has not yet been tested through a renewal cycle.',
    evidenceDocumentId: null,
    periodStart: '2025-01-01',
    periodEnd: '2025-12-31',
  }),
];

const normalized = normalizeEarnings(REPORTED_EBITDA, adjustments);

heading('2. What the earnings actually are');
console.log(`Reported EBITDA:    ${fmt(normalized.reportedEbitda)}`);
console.log(`Adjusted EBITDA:    ${fmt(normalized.adjustedEbitda)}   (every add-back claimed)`);
console.log(
  `Defensible EBITDA:  ${fmt(normalized.defensibleEbitda)}   (weighted by defensibility)`,
);
console.log(
  `\nAt risk in diligence: ${fmt(normalized.atRiskAdjustment)} — the size of the argument ` +
    'ahead, and the reason the valuation below uses the defensible figure.',
);
console.log(`Unevidenced adjustments: ${normalized.unevidenced.length}`);
for (const item of normalized.unevidenced) {
  console.log(`  - ${item.title}: ${fmt(item.amount)} (${item.defensibility})`);
}

// --- Step 2: assess readiness ------------------------------------------------

const assessments: DimensionAssessment[] = [
  { dimension: 'financial_records', score: 65 },
  { dimension: 'earnings_quality', score: 55 },
  { dimension: 'customer_concentration', score: 35 },
  { dimension: 'owner_dependency', score: 30 },
  { dimension: 'management_depth', score: 45 },
  { dimension: 'legal_corporate', score: 70 },
  { dimension: 'contracts', score: 50 },
  { dimension: 'intellectual_property', score: 80 },
  { dimension: 'tax_compliance', score: 75 },
  { dimension: 'hr_employment', score: 70 },
  { dimension: 'systems_and_data', score: 60 },
  { dimension: 'growth_story', score: 65 },
];

let findingCounter = 0;

function finding(
  fields: Omit<ReadinessFinding, 'id' | 'mandateId' | 'createdAt' | 'updatedAt' | 'resolved'>,
): ReadinessFinding {
  findingCounter += 1;
  return {
    id: `00000000-0000-4000-8000-${String(100 + findingCounter).padStart(12, '0')}`,
    mandateId: MANDATE_ID,
    resolved: false,
    createdAt: T0,
    updatedAt: T0,
    ...fields,
  };
}

const findings: ReadinessFinding[] = [
  finding({
    dimension: 'customer_concentration',
    title: 'Top customer is 34 percent of revenue, on a rolling annual contract',
    observation:
      'A buyer will assume that customer can leave within twelve months and price the ' +
      'earnings accordingly.',
    multipleImpact: -0.8,
    remediation:
      'Move the top two customers to multi-year contracts, and grow the next tier to dilute ' +
      'the share below 25 percent.',
    effort: 'major',
    estimatedMonths: 10,
    lessonId: 'customer-concentration',
  }),
  finding({
    dimension: 'owner_dependency',
    title: 'Owner personally holds the supplier relationships and signs every quotation',
    observation:
      'The company as it stands does not run without the owner, so part of what is being ' +
      'sold walks out on completion day.',
    multipleImpact: -0.7,
    remediation:
      'Introduce a commercial manager to the top ten suppliers and delegate quotation ' +
      'authority below 50k, at least two quarters before going to market.',
    effort: 'major',
    estimatedMonths: 8,
    lessonId: 'owner-dependency',
  }),
  finding({
    dimension: 'earnings_quality',
    title: 'A third of the personal-expense add-backs have no invoice',
    observation:
      'The buyer will reject the unevidenced portion and may treat the whole schedule as ' +
      'unreliable.',
    multipleImpact: -0.3,
    remediation:
      'Reconstruct the schedule line by line from the general ledger and drop anything that ' +
      'cannot be evidenced.',
    effort: 'quick_win',
    estimatedMonths: 1,
    lessonId: 'reported-vs-adjusted-ebitda',
  }),
  finding({
    dimension: 'contracts',
    title: 'Change-of-control clause in the largest distribution agreement',
    observation:
      'The counterparty can terminate on a change of ownership, which hands them a veto.',
    multipleImpact: -0.4,
    remediation: 'Seek advance written consent, or renegotiate the clause at the next renewal.',
    effort: 'moderate',
    estimatedMonths: 4,
    lessonId: 'change-of-control',
  }),
  finding({
    dimension: 'financial_records',
    title: 'No reviewed statements; management accounts close six weeks after month end',
    observation:
      'Diligence will take longer and cost more, and every delay gives the buyer another ' +
      'reason to re-trade.',
    multipleImpact: -0.35,
    remediation:
      'Commission a review for the last two years and shorten the close to under fifteen days.',
    effort: 'moderate',
    estimatedMonths: 5,
    lessonId: 'surviving-diligence',
  }),
  finding({
    dimension: 'legal_corporate',
    title: 'Two historic share transfers are not reflected in the share register',
    observation:
      'Title cannot be evidenced cleanly, which stalls signing regardless of the agreed price.',
    multipleImpact: -0.2,
    remediation: 'Reconstruct the register and file the corrections.',
    effort: 'quick_win',
    estimatedMonths: 2,
    lessonId: 'clean-cap-table',
  }),
];

const readiness = scoreReadiness(assessments);
const findingsSummary = summarizeFindings(findings);
const verdict = assessMarketReadiness(readiness, findings);

heading('3. How ready the company is');
console.log(
  `Readiness: ${readiness.score.toFixed(1)} / 100 ("${readiness.level}"), ` +
    `coverage ${(readiness.coverage * 100).toFixed(0)} percent.`,
);
console.log('\nWeakest dimensions by points lost:');
for (const dimension of readiness.weakest.slice(0, 4)) {
  console.log(
    `  ${dimension.dimension.padEnd(24)} score ${String(dimension.score).padStart(3)}  ` +
      `costs ${dimension.pointsLost.toFixed(1)} points`,
  );
}
console.log(
  `\n${findingsSummary.open} open findings, worth ${findingsSummary.openMultipleImpact.toFixed(2)} ` +
    'turns of multiple in total.',
);
console.log(`\nReady to approach buyers: ${verdict.ready ? 'yes' : 'no'}`);
for (const blocker of verdict.blockers) {
  console.log(`  - ${blocker}`);
}

// --- Step 3: value the company as it stands ----------------------------------

const modifiers = readinessModifiers(findings);
const SECTOR_MULTIPLE = { low: 5.0, base: 6.0, high: 7.0 };

const valuation = valueCompany({
  ebitdaMultiple: {
    metricValue: normalized.defensibleEbitda,
    multiple: SECTOR_MULTIPLE,
    modifiers,
  },
  revenueMultiple: {
    metricValue: REVENUE,
    multiple: { low: 0.7, base: 0.9, high: 1.1 },
  },
  discountedCashFlow: {
    freeCashFlows: [980_000, 1_060_000, 1_140_000, 1_210_000, 1_280_000],
    discountRate: 0.17,
    terminalGrowthRate: 0.02,
  },
  assetBased: {
    adjustedAssetValue: 6_400_000,
    nonDebtLiabilities: 1_900_000,
  },
  precedentTransactions: {
    metricValue: normalized.defensibleEbitda,
    multiple: { low: 5.5, base: 6.5, high: 7.5 },
    modifiers,
  },
});

heading('4. What it is worth today');
console.log('Multiple modifiers derived from the findings:');
for (const modifier of modifiers) {
  console.log(`  ${modifier.label.padEnd(34)} ${modifier.deltaMultiple.toFixed(2)}x`);
}
console.log('\nBy method:');
for (const method of valuation.methods) {
  const multiple =
    method.effectiveMultiple === null ? '' : `  @ ${method.effectiveMultiple.base.toFixed(2)}x`;
  console.log(
    `  ${method.method.padEnd(24)} ${range(method.enterpriseValue).padEnd(48)} ` +
      `weight ${(method.weight * 100).toFixed(0)}%${multiple}`,
  );
}
console.log(`\nBlended enterprise value: ${range(valuation.enterpriseValue)}`);

const equity = toEquityValue(valuation.enterpriseValue, {
  netDebt: 1_650_000,
  workingCapitalAdjustment: -240_000,
});
console.log(`Equity value after net debt and working capital: ${range(equity)}`);

const gap = expectationGap(mandate.ownerPriceExpectation ?? 0, equity);
console.log(`\nOwner expected ${fmt(gap.expectation)} — ${gap.verdict}, gap ${fmt(gap.gap)}.`);
console.log(gap.message);

// --- Step 4: what actually reaches the owner ---------------------------------

const STRUCTURE: ConsiderationStructure = {
  cashAtClosePercent: 60,
  escrowPercent: 10,
  deferredPercent: 5,
  earnOutPercent: 25,
};

const COSTS: TransactionCosts = {
  advisoryFeePercent: 3,
  legalFeeAmount: 140_000,
  otherFeeAmount: 60_000,
  capitalGainsTaxPercent: 20,
  taxCostBasis: 250_000,
};

const proceeds = netProceeds(equity.base, STRUCTURE, COSTS);

heading('5. What reaches the owner');
console.log(`Headline consideration:  ${fmt(proceeds.headline)}`);
console.log(`  cash at close          ${fmt(proceeds.split.cashAtClose)}`);
console.log(`  escrow                 ${fmt(proceeds.split.escrow)}`);
console.log(`  deferred               ${fmt(proceeds.split.deferred)}`);
console.log(`  earn-out               ${fmt(proceeds.split.earnOut)}`);
console.log(`\nExpected gross after realization: ${fmt(proceeds.expectedGross)}`);
console.log(`  less advisory fee      ${fmt(-proceeds.advisoryFee)}`);
console.log(`  less legal and other   ${fmt(-proceeds.legalAndOtherFees)}`);
console.log(`  less tax               ${fmt(-proceeds.tax)}`);
console.log(`\nNet proceeds:            ${fmt(proceeds.netProceeds)}`);
console.log(`Cash in hand at closing: ${fmt(proceeds.netAtClose)}`);
console.log(
  `Retention: ${((proceeds.retentionRatio ?? 0) * 100).toFixed(0)} percent of the headline number.`,
);
console.log(`\n${proceeds.disclaimer}`);

// --- Step 5: the value bridge ------------------------------------------------

const actions = deriveActions(findings);
const bridge = buildValueBridge(equity, actions, normalized.defensibleEbitda);

heading('6. The plan, in the order it pays');
for (const [index, step] of bridge.steps.entries()) {
  const months = `${step.estimatedMonths} month${step.estimatedMonths === 1 ? '' : 's'}`;
  console.log(
    `  ${index + 1}. ${truncate(step.title, 64)}\n` +
      `     +${step.weightedUplift.toFixed(2)}x  ${fmt(step.valueUplift).padStart(12)}  ` +
      `${months.padEnd(10)}  ->  ${fmt(step.cumulativeValue)}`,
  );
}
console.log(`\nToday:      ${range(bridge.current)}`);
console.log(`Achievable: ${range(bridge.target)}`);
console.log(
  `\nTotal uplift ${fmt(bridge.totalUplift)} over ${bridge.sequentialMonths} months of ` +
    `sequential work (${bridge.parallelMonths} months if run in parallel).`,
);
console.log(`Each month of the plan is worth roughly ${fmt(upliftPerMonthOfDelay(bridge))}.`);
console.log(
  `Earliest credible date to approach buyers: ` +
    `${earliestMarketDate(bridge, T0).toISOString().slice(0, 10)}.`,
);

// --- Step 6: what the owner should learn, and when ---------------------------

const triggered = withPrerequisites(lessonsForFindings(findings));

heading('7. What to learn, triggered by this company');
for (const module of triggered.slice(0, 6)) {
  console.log(`  ${module.estimatedMinutes.toString().padStart(3)} min  ${module.title}`);
}
console.log(`\n${triggered.length} modules, ${totalMinutes(triggered)} minutes in total.`);
console.log(
  `At the current stage ("${mandate.stage}") the interface would surface: ` +
    lessonsForStage(mandate.stage)
      .slice(0, 3)
      .map((module) => module.title)
      .join('; ') +
    '.',
);

// --- Step 7: two offers that look the same and are not ------------------------

const ranked = compareOffers(
  [
    {
      label: 'Trade buyer, earn-out heavy',
      headline: 13_500_000,
      structure: {
        cashAtClosePercent: 50,
        escrowPercent: 10,
        deferredPercent: 0,
        earnOutPercent: 40,
      },
    },
    {
      label: 'Private equity, mostly cash',
      headline: 12_200_000,
      structure: {
        cashAtClosePercent: 85,
        escrowPercent: 10,
        deferredPercent: 5,
        earnOutPercent: 0,
      },
    },
  ],
  COSTS,
);

heading('8. Comparing two offers');
for (const offer of ranked) {
  console.log(
    `  ${offer.label.padEnd(30)} headline ${fmt(offer.result.headline).padStart(12)}  ` +
      `net ${fmt(offer.result.netProceeds).padStart(12)}` +
      (offer.headlineIsMisleading ? '   <- biggest number, not the best deal' : ''),
  );
}

// --- Step 8: move the mandate forward ----------------------------------------

heading('9. Advancing the mandate');
const toValuation = transitionSale(mandate, 'valuation', T0);
if (toValuation.ok) {
  mandate = toValuation.mandate;
  console.log(`  ${toValuation.from} -> ${toValuation.to}`);
}

// The findings are not fixed yet, so the honest next move is back to
// preparation rather than on to materials.
const backToPrep = transitionSale(mandate, 'preparation', T0);
if (backToPrep.ok) {
  mandate = backToPrep.mandate;
  console.log(`  ${backToPrep.from} -> ${backToPrep.to}   (the loop the product is built around)`);
}

const premature = transitionSale(mandate, 'buyer_outreach', T0);
if (!premature.ok) {
  console.log(`\n  Refused: ${premature.code}`);
  console.log(`  ${premature.reason}`);
}

console.log(
  `\nMandate ${mandate.code} rests in "${mandate.stage}" with ${findingsSummary.open} findings ` +
    `and ${fmt(bridge.totalUplift)} of identified value to go after.`,
);
