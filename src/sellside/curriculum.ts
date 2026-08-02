/**
 * The learning layer.
 *
 * Owners sell a company once. They cannot be expected to know how, and a
 * course they take up front will have been forgotten by the time it matters.
 * So the curriculum here is not a course: it is a set of short modules bound
 * to the stage the owner is in and to the findings their own company produced.
 * The earn-out module surfaces when an earn-out appears in their letter of
 * intent, not in week three of a syllabus.
 *
 * The catalog below is metadata — identifiers, titles, prerequisites and
 * binding rules. Lesson bodies live in the content system, not in the domain
 * layer, so they can be edited, translated and versioned without a release.
 *
 * All functions are pure.
 */

import { type ReadinessDimension, type ReadinessFinding, type SaleStage } from './types.js';

/** How the module is delivered. */
export const LESSON_FORMATS = [
  'explainer',
  'worked_example',
  'checklist',
  'negotiation_drill',
] as const;

export type LessonFormat = (typeof LESSON_FORMATS)[number];

export interface LessonModule {
  readonly id: string;
  readonly title: string;
  /** One sentence on what the owner will be able to do afterwards. */
  readonly outcome: string;
  readonly format: LessonFormat;
  readonly estimatedMinutes: number;
  /** Stages where this module is worth surfacing unprompted. */
  readonly stages: readonly SaleStage[];
  /** Readiness dimensions this module addresses; drives finding-triggered delivery. */
  readonly dimensions: readonly ReadinessDimension[];
  /** Modules that should be read first. */
  readonly prerequisites: readonly string[];
}

/**
 * Core catalog.
 *
 * Ordered roughly by when an owner meets the topic. Every entry earns its
 * place by mapping to a decision the owner actually has to make — there is no
 * module on the history of mergers.
 */
export const CURRICULUM: readonly LessonModule[] = [
  {
    id: 'why-buyers-pay',
    title: 'What a buyer is actually buying',
    outcome:
      'Explain why two companies with identical profit sell for different money, in terms of ' +
      'transferable earnings rather than effort.',
    format: 'explainer',
    estimatedMinutes: 12,
    stages: ['preparation'],
    dimensions: ['growth_story'],
    prerequisites: [],
  },
  {
    id: 'reported-vs-adjusted-ebitda',
    title: 'Reported profit is not the number you sell on',
    outcome: 'Build a defensible add-back schedule and know which adjustments a buyer will reject.',
    format: 'worked_example',
    estimatedMinutes: 25,
    stages: ['preparation', 'valuation'],
    dimensions: ['earnings_quality', 'financial_records'],
    prerequisites: ['why-buyers-pay'],
  },
  {
    id: 'owner-compensation-addback',
    title: 'Pricing your own replacement',
    outcome:
      'Evidence the market cost of the manager who replaces you, instead of adding back your ' +
      'whole salary and losing the argument.',
    format: 'worked_example',
    estimatedMinutes: 15,
    stages: ['preparation', 'valuation'],
    dimensions: ['earnings_quality', 'owner_dependency'],
    prerequisites: ['reported-vs-adjusted-ebitda'],
  },
  {
    id: 'multiples-explained',
    title: 'Where your multiple comes from',
    outcome:
      'Read a sector multiple range and identify which company-specific factors move you ' +
      'within it.',
    format: 'explainer',
    estimatedMinutes: 18,
    stages: ['valuation'],
    dimensions: ['growth_story'],
    prerequisites: ['reported-vs-adjusted-ebitda'],
  },
  {
    id: 'customer-concentration',
    title: 'The concentration discount',
    outcome:
      'Quantify what your largest customers cost you at exit, and choose between diluting ' +
      'them and contracting them.',
    format: 'explainer',
    estimatedMinutes: 15,
    stages: ['preparation'],
    dimensions: ['customer_concentration', 'contracts'],
    prerequisites: [],
  },
  {
    id: 'owner-dependency',
    title: 'Making yourself unnecessary',
    outcome:
      'Identify the decisions that only route through you and delegate them far enough in ' +
      'advance to be believable.',
    format: 'checklist',
    estimatedMinutes: 20,
    stages: ['preparation'],
    dimensions: ['owner_dependency', 'management_depth'],
    prerequisites: ['why-buyers-pay'],
  },
  {
    id: 'clean-cap-table',
    title: 'Corporate housekeeping before anyone looks',
    outcome: 'Find and fix the share transfers, board minutes and options that stall a signing.',
    format: 'checklist',
    estimatedMinutes: 20,
    stages: ['preparation'],
    dimensions: ['legal_corporate'],
    prerequisites: [],
  },
  {
    id: 'change-of-control',
    title: 'The clauses that transfer badly',
    outcome:
      'Audit your contracts for change-of-control and assignment terms that hand a customer ' +
      'or landlord a veto over your sale.',
    format: 'checklist',
    estimatedMinutes: 18,
    stages: ['preparation', 'due_diligence'],
    dimensions: ['contracts', 'legal_corporate'],
    prerequisites: [],
  },
  {
    id: 'data-room-discipline',
    title: 'Running a data room without losing control',
    outcome:
      'Stage disclosure so that sensitive material arrives when a buyer has earned it, not ' +
      'on day one.',
    format: 'checklist',
    estimatedMinutes: 22,
    stages: ['materials', 'due_diligence'],
    dimensions: ['systems_and_data', 'financial_records'],
    prerequisites: [],
  },
  {
    id: 'teaser-and-im',
    title: 'Writing materials that survive scrutiny',
    outcome:
      'Produce a teaser and information memorandum that attract the right buyers without ' +
      'claims you cannot evidence in diligence.',
    format: 'worked_example',
    estimatedMinutes: 30,
    stages: ['materials'],
    dimensions: ['growth_story'],
    prerequisites: ['multiples-explained'],
  },
  {
    id: 'buyer-types',
    title: 'Strategic, financial and the buyer you have not thought of',
    outcome: 'Build a buyer list segmented by motive, and know which type pays for what.',
    format: 'explainer',
    estimatedMinutes: 20,
    stages: ['materials', 'buyer_outreach'],
    dimensions: ['growth_story'],
    prerequisites: ['why-buyers-pay'],
  },
  {
    id: 'nda-and-confidentiality',
    title: 'Talking to competitors safely',
    outcome:
      'Use staged disclosure and a non-disclosure agreement that survives the conversation ' +
      'going nowhere.',
    format: 'explainer',
    estimatedMinutes: 15,
    stages: ['buyer_outreach', 'indications'],
    dimensions: ['legal_corporate', 'intellectual_property'],
    prerequisites: [],
  },
  {
    id: 'reading-an-loi',
    title: 'Reading a letter of intent',
    outcome:
      'Separate the price from the terms that decide what the price is worth, and know what ' +
      'exclusivity costs you.',
    format: 'worked_example',
    estimatedMinutes: 28,
    stages: ['indications', 'letter_of_intent'],
    dimensions: ['legal_corporate'],
    prerequisites: ['deal-structure'],
  },
  {
    id: 'deal-structure',
    title: 'Cash, escrow, deferred, earn-out',
    outcome: 'Compare two offers with different structures and say which one pays you more.',
    format: 'worked_example',
    estimatedMinutes: 25,
    stages: ['valuation', 'indications', 'letter_of_intent'],
    dimensions: ['growth_story'],
    prerequisites: ['multiples-explained'],
  },
  {
    id: 'earn-out-design',
    title: 'Earn-outs that actually pay',
    outcome:
      'Negotiate metrics you still control after closing, and recognise the ones designed ' +
      'not to trigger.',
    format: 'negotiation_drill',
    estimatedMinutes: 30,
    stages: ['letter_of_intent', 'agreement_negotiation'],
    dimensions: ['growth_story', 'management_depth'],
    prerequisites: ['deal-structure'],
  },
  {
    id: 'surviving-diligence',
    title: 'Surviving diligence without re-trading',
    outcome:
      'Anticipate the questions that trigger a price reduction and answer them before they ' +
      'are asked.',
    format: 'checklist',
    estimatedMinutes: 25,
    stages: ['due_diligence'],
    dimensions: ['financial_records', 'earnings_quality', 'tax_compliance'],
    prerequisites: ['reported-vs-adjusted-ebitda', 'data-room-discipline'],
  },
  {
    id: 'warranties-and-indemnities',
    title: 'What you are still liable for after closing',
    outcome:
      'Understand warranty scope, caps, survival periods and the disclosure letter that ' +
      'limits them.',
    format: 'explainer',
    estimatedMinutes: 25,
    stages: ['agreement_negotiation', 'signing'],
    dimensions: ['legal_corporate', 'tax_compliance'],
    prerequisites: ['reading-an-loi'],
  },
  {
    id: 'working-capital-peg',
    title: 'The working capital adjustment',
    outcome:
      'Negotiate the normalized working capital target, the single completion mechanic that ' +
      'most often surprises sellers after signing.',
    format: 'worked_example',
    estimatedMinutes: 22,
    stages: ['agreement_negotiation', 'signing'],
    dimensions: ['financial_records'],
    prerequisites: ['deal-structure'],
  },
  {
    id: 'life-after-the-sale',
    title: 'The transition period and what comes after',
    outcome:
      'Plan the handover, the non-compete and the part nobody prepares for: not owning it ' +
      'any more.',
    format: 'explainer',
    estimatedMinutes: 18,
    stages: ['closing', 'post_closing'],
    dimensions: ['owner_dependency', 'hr_employment'],
    prerequisites: [],
  },
];

/** Index for direct lookup. */
const BY_ID = new Map(CURRICULUM.map((lesson) => [lesson.id, lesson]));

/** Look up a module by id; undefined when no such module exists. */
export function lesson(id: string): LessonModule | undefined {
  return BY_ID.get(id);
}

/** Modules worth surfacing at a given stage, shortest first. */
export function lessonsForStage(stage: SaleStage): readonly LessonModule[] {
  return CURRICULUM.filter((module) => module.stages.includes(stage)).sort(
    (a, b) => a.estimatedMinutes - b.estimatedMinutes,
  );
}

/** Modules addressing a given readiness dimension. */
export function lessonsForDimension(dimension: ReadinessDimension): readonly LessonModule[] {
  return CURRICULUM.filter((module) => module.dimensions.includes(dimension));
}

/**
 * Modules triggered by a mandate's own open findings.
 *
 * A finding's explicit `lessonId` wins; otherwise the dimension supplies
 * candidates. Results are deduplicated and ordered by the severity of the
 * finding that triggered them, so the owner reads about their worst problem
 * first.
 */
export function lessonsForFindings(findings: readonly ReadinessFinding[]): readonly LessonModule[] {
  const worstImpact = new Map<string, number>();

  for (const finding of findings) {
    if (finding.resolved) {
      continue;
    }
    const triggered =
      finding.lessonId !== null && BY_ID.has(finding.lessonId)
        ? [BY_ID.get(finding.lessonId) as LessonModule]
        : lessonsForDimension(finding.dimension);

    for (const module of triggered) {
      const current = worstImpact.get(module.id);
      const impact = Math.min(0, finding.multipleImpact);
      if (current === undefined || impact < current) {
        worstImpact.set(module.id, impact);
      }
    }
  }

  return [...worstImpact.entries()]
    .sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))
    .flatMap(([id]) => {
      const module = BY_ID.get(id);
      return module === undefined ? [] : [module];
    });
}

/**
 * Expand a module list to include prerequisites, in a readable order.
 *
 * Prerequisites always precede the modules that require them. Unknown
 * prerequisite ids are skipped rather than throwing, so the catalog can be
 * extended and pruned without breaking existing plans. Cycles are broken by
 * visiting each module once.
 */
export function withPrerequisites(modules: readonly LessonModule[]): readonly LessonModule[] {
  const ordered: LessonModule[] = [];
  const visited = new Set<string>();

  function visit(module: LessonModule): void {
    if (visited.has(module.id)) {
      return;
    }
    visited.add(module.id);
    for (const id of module.prerequisites) {
      const prerequisite = BY_ID.get(id);
      if (prerequisite !== undefined) {
        visit(prerequisite);
      }
    }
    ordered.push(module);
  }

  for (const module of modules) {
    visit(module);
  }
  return ordered;
}

/** Total reading time of a module list, in minutes. */
export function totalMinutes(modules: readonly LessonModule[]): number {
  return modules.reduce((sum, module) => sum + module.estimatedMinutes, 0);
}
