# Product vision: from a buy-side engine to a seller's operating system

This document explains what the sell-side half of the engine is for, why it is
shaped the way it is, and what has to be built before it is a product. It is
the reasoning behind `src/sellside`; the code is the part that is finished, and
this is the part that is still an argument.

## Who it is for

An owner of a private company between roughly 2m and 50m of revenue who will
sell once, has never done it before, and is competing against a buyer who does
this professionally several times a year.

That asymmetry is the whole problem. The buyer has advisers, comparable
transactions, a diligence checklist and a standing playbook for reducing the
price after exclusivity is signed. The seller has an accountant who prepares
statutory accounts and a lawyer who will read the agreement when it arrives.
Every structural feature of this product follows from closing that gap.

## The two things this is not

**Not a valuation calculator.** Revenue times a sector multiple is a
commodity: it is free on a dozen websites, it is wrong for owner-managed
companies because it prices reported rather than normalized earnings, and it
tells the owner a number they cannot change. A number without a lever is
entertainment.

**Not a course.** Owners do not sell often enough for training to stick.
Anything learned in week three of a curriculum will have been forgotten by the
time a letter of intent arrives eleven months later, and generic material
cannot tell an owner which of the forty things it covers apply to them.

Education is necessary but it is not the product; it is the delivery mechanism
for fixes the analysis has already identified.

## What it is

An **exit readiness operating system**. The product is the loop:

```
  documents and profile
        |
        v
  extraction  ->  normalization  ->  valuation
        |                                |
        |                                v
        +------->  readiness  ---->  value bridge
                       |                 |
                       v                 v
                    findings  ---->  tasks + lessons
                                         |
                                         v
                                   re-valuation
```

Each pass round the loop moves a real number. The owner sees what the company
is worth today, what each unresolved problem costs them, and what the same
company is worth after the problems are fixed. That is the difference between
software that informs and software an owner opens again next month.

### The four claims the design rests on

**1. Value is created before the process starts, not during it.** By the time
a buyer is in the room, the customer concentration is what it is. The window
where an owner can still change the outcome is the twelve to twenty-four
months beforehand, which is exactly the window no existing tool occupies —
brokers appear when you are ready to sell, and accountants appear at year end.
`preparation` is deliberately the stage a mandate spends most of its life in,
and `valuation -> preparation` is an allowed transition precisely so the loop
can run repeatedly.

**2. The seller's real question is net proceeds, not enterprise value.** An
owner hears one number and plans their life around it. That number is four
subtractions away from what they receive: net debt, the working capital
adjustment, the contingent slices of the structure, then fees and tax.
`src/sellside/proceeds.ts` walks all four, and `compareOffers` exists to make
one specific mistake hard to make — taking the biggest headline when a
differently structured offer pays more.

**3. Add-backs are where owner-managed companies win or lose.** A company
reporting 1.4m of EBITDA with 550k of genuine adjustments is a 1.95m company,
and at a 6x multiple the difference is 3.3m. But an add-back a buyer rejects is
not value; it is a re-trade three months into exclusivity, when the seller has
lost all leverage. So the engine reports adjusted **and** defensible earnings,
and prices off the defensible figure. Being right later is worth more than
being optimistic now.

**4. The buyer's examination is the best readiness rubric available.** The
buy-side half of this repository already encodes what buyers ask for
(`dd_checklist_items`), what they worry about (`risks`) and how they score it
(`riskScoring.ts`). Readiness is that same apparatus pointed at the seller's own
company, early. `readinessModifiers` then feeds the findings back into the
valuation, so the price shown is the price the company's current state
supports rather than a sector average it cannot reach.

## Layers

| Layer                                                              | Status               | Notes                                                   |
| ------------------------------------------------------------------ | -------------------- | ------------------------------------------------------- |
| Intake — profile and document upload                               | not built            | Needs the API and storage layer                         |
| Extraction — documents to structured facts                         | not built            | See constraints below                                   |
| Normalization — reported to defensible EBITDA                      | **built**            | `normalization.ts`                                      |
| Valuation — five methods, blended ranges                           | **built**            | `valuation.ts`                                          |
| Proceeds — enterprise value to money in hand                       | **built**            | `proceeds.ts`                                           |
| Readiness — dimensions, findings, market verdict                   | **built**            | `readiness.ts`                                          |
| Value bridge — findings to a dated, priced plan                    | **built**            | `valueBridge.ts`                                        |
| Sale pipeline — mandate state machine                              | **built**            | `saleStages.ts`                                         |
| Curriculum — stage- and finding-triggered modules                  | **built** (metadata) | `curriculum.ts`; lesson bodies live in a content system |
| Reports — readiness report, teaser, IM, data room index            | not built            | Generated from the layers above                         |
| Buyer-side rehearsal — run the buy-side checklist against yourself | partly               | Buy-side engine exists; the binding does not            |

The built layers are pure functions over typed inputs, with no I/O, which is
what makes them testable now and reusable later behind an API, a job runner or
an interface without change.

## The extraction layer, and why it is not built yet

The most requested feature — upload your documents and let the system read them
— is also the one most likely to destroy the product's credibility if it is
built carelessly. A hallucinated EBITDA that flows into a headline valuation is
worse than no valuation at all, because the owner will act on it.

The constraints it has to satisfy, which is why `document_extractions` is a
proposal table rather than a write path into the mandate:

- **Nothing is authoritative until a human confirms it.** Extractions land in
  `document_extractions` with a status and a confidence, and reach the mandate
  only on confirmation. The schema enforces the timestamp.
- **Every figure carries provenance.** A number in a valuation must be
  traceable to a page and a line in a source document. An owner defending an
  add-back in diligence needs the source, not the summary.
- **Model version is recorded.** When extraction quality changes, it must be
  possible to tell which mandates were built on which version.
- **Extraction proposes, it does not conclude.** Judgement about whether an
  expense is genuinely non-recurring is exactly the judgement a buyer will
  contest. The system can surface the candidate and the evidence; a person
  decides.

## Constraints that shape the product

These are not disclaimers appended at the end. They are load-bearing.

**Regulatory.** Preparing an owner to sell is unregulated in most
jurisdictions. Introducing them to buyers, negotiating on their behalf or
taking a success fee is business brokerage, and is licensed in many places —
including a majority of US states and, in various forms, across the EU and
Turkey. The line between the two is the single most important product
decision still open, and it should be taken with local counsel before any
marketplace or introduction feature is built. Everything in this repository
today sits firmly on the preparation side of that line.

**Not advice.** The valuation output is an indicative estimate for planning.
It is not a valuation opinion, a fairness opinion, an audit, or tax or legal
advice. `VALUATION_DISCLAIMER` and `PROCEEDS_DISCLAIMER` are attached to the
result objects rather than to the user interface, so the qualification travels
with the number wherever it is rendered or exported.

**Data sensitivity.** This system holds the most confidential material a
private company has: management accounts, the cap table, customer contracts,
employee data, and the fact that the owner is considering a sale at all. That
last item is itself damaging if it leaks — to staff, to customers, to
competitors. Tenant isolation, encryption at rest, a strict retention policy
and a real answer to GDPR and KVKK obligations are prerequisites for the first
external user, not later hardening. The existing `audit_log` is the right
foundation and should cover every sell-side table too.

**Honest defaults.** Every tunable in `defaultConfig` — sector weights,
realization probabilities, effort-to-months mappings, remediation likelihoods —
is a starting assumption, not a market observation. They are documented as such
in `src/config.ts`. A deployment that keeps them unchanged after collecting its
own transaction outcomes is doing the owner a disservice.

## What to build next, in order

1. **API and persistence** over the existing model, with tenant isolation and
   role-based access from the first commit rather than retrofitted.
2. **Guided intake** — the profile and financial questionnaire that produces a
   first valuation without any document upload. This is the acquisition
   surface: an owner will answer twenty questions to see a number, and that
   number is what earns the right to ask for their accounts.
3. **Readiness assessment flow** — the question set behind the twelve
   dimensions, producing findings automatically rather than by hand.
4. **Report generation** — the readiness report is the first thing worth
   charging for, and the first thing an owner will show their spouse and their
   accountant.
5. **Document intake and extraction**, under the constraints above.
6. **Buy-side rehearsal** — bind `dd_checklist_items` to a mandate so the owner
   can run the buyer's own checklist against themselves and see what is
   missing before anyone asks.

Materials generation (teaser, information memorandum, data room index) and
anything involving actual buyers come after that, and the second of those needs
the regulatory question answered first.

## How to judge whether this is working

Not by sign-ups, and not by valuations run. By whether the numbers move:

- Findings resolved per mandate, per quarter.
- Defensible EBITDA as a share of adjusted EBITDA, over time — the evidence
  gap closing.
- Readiness coverage and score at first assessment versus at go-to-market.
- For mandates that complete: realised proceeds against the range this engine
  produced twelve months earlier. That is the only number that ultimately
  validates the model, and it is the one worth instrumenting from day one.
