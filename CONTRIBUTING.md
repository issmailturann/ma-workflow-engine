# Contributing

We keep the flow short: issue, branch, pull request, review, merge.

1. Open an issue describing the change before writing code. For schema changes, describe the migration impact.
2. Branch from `main`.
3. Make the change. Keep pull requests small and focused.
4. Make the checks pass locally: `npm run lint && npm test && npm run build`.
5. Open a pull request that references the issue. We review it and merge when it is green and agreed.

## Conventions

- Conventional commits: `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`.
- TypeScript strict mode; no `any`.
- Domain functions stay pure: no I/O in `src/domain`.
- All sample and test data must be synthetic: no real people, companies or identifiers.

## Development setup

Node.js 22 or later.

```
npm ci
npm test
npx tsx examples/deal-lifecycle.ts
```
