# Tests

Every executable test lives here, split by suite first and by the production code it exercises second. The Promptfoo evals are a separate package in `evals/` and are not part of any suite below.

## Suites

| Suite | Directory | Runner | What belongs here |
| --- | --- | --- | --- |
| Unit | `unit/` | Vitest project `unit` | Functions, schemas, server actions and API route handlers, with Prisma and other dependencies mocked |
| Component | `component/` | Vitest project `component` | Components, contexts and hooks rendered with React Testing Library |
| Integration | `integration/` | Vitest project `integration` | Several real layers at a documented boundary; opt-in specs against a real Postgres: the backup round trip, the partial unique indexes applied from the migrations, and concurrent duplicate job saves |
| Property | `property/` | Vitest project `property` (opt-in) | Seeded fast-check suites over pure logic and the job timeline; never run by `npm test` or CI |
| E2E | `tests/e2e/` | Playwright | Browser flows against a running dev server |

Inside `unit/` and `component/`, a spec sits in the directory that mirrors its primary production module's parent, without `src/` — the spec for `src/lib/jobs/resolve.ts` lives in `unit/lib/jobs/`. Exceptions: `unit/project/` holds repository-wide checks (`browserslistFloor`, `postgresQueryParity`, `jobStatusWrites`, `stageResolverTransactions`, `stageOrdering`, `eslintRules`), `unit/scripts/` holds specs for `scripts/`, `component/regressions/` holds cross-feature render regressions, and `unit/proxyMatcher.spec.ts` sits at the suite root because `src/proxy.ts` sits at the `src/` root.

A unit spec that touches Prisma asserts against a mocked client: it proves which query the code builds, not that Postgres accepts it. Only the integration suite runs a real engine.

## Commands

```bash
npm test                  # unit + component (what CI runs)
npm run test:unit
npm run test:component
npm run test:watch        # unit + component, watch mode
npm run test:coverage     # unit + component
npm run test:integration  # opt-in; skips without BACKUP_TEST_DATABASE_URL or DEMO_TEST_DATABASE_URL
npm run test:property     # opt-in; seeded fast-check suites
npm run test:mutation     # opt-in; Stryker over six modules, about 5 minutes
npm run test:e2e          # Playwright, needs the dev server; @account-break tests first
npm run test:e2e:break    # the @account-break tests alone, one worker
npm test -- tests/unit/lib/jobs/resolveCompany.spec.ts  # one file
```

Next.js route folders such as `[id]` are mirrored as-is; quote those paths in zsh, which otherwise treats the brackets as a glob and fails with "no matches found": `npm test -- 'tests/unit/app/dashboard/myjobs/[id]/JobDetailsPage.spec.tsx'`.

`npm test`, `test:watch` and `test:coverage` never select the integration or property suites, Playwright or the evals. `test:mutation` runs the unit and property suites against mutated copies of six modules and is never run by CI.

## Property tests

`tests/property/` mirrors `src/` and runs fast-check with a fixed seed (`setup/fastCheck.ts`: 200 runs, seed 20261123). A failure message prints its seed and path; reproduce it with `FC_SEED=<seed> npm run test:property`, and widen a run with `FC_RUNS=2000`. A failing property is a finding: show the counterexample, do not narrow the generator to make it pass. The timeline machine reuses the fake in `unit/lib/jobs/timeline/helpers/`.

## Environments and setup

- Unit defaults to node and component to jsdom; both load `setup/polyfills.ts` then `setup/dom.ts` (jest-dom, observer stubs).
- A unit spec that needs a DOM (`localStorage`, `DOMParser`, HTML parsing) declares `// @vitest-environment jsdom` on its first line; keep that directive when moving a spec.
- Unit and component alias `next-auth`, `next-auth/providers/credentials` and `server-only` to the stubs in `mocks/`.
- Integration runs in Node with only the `@` and `server-only` aliases and no setup files.

## Integration opt-in

`npm run test:integration` loads `.env` when present; exported shell variables take precedence. Every integration spec except the demo one skips unless `BACKUP_TEST_DATABASE_URL` is set. When it is, each spec creates a throwaway schema on that server and drops it afterwards. `integration/backup/backupRoundTrip.spec.ts` pushes the Prisma schema into it; `integration/migrations/` and `integration/jobs/` apply the real migration SQL with the boot-time `migrateDeploy` (no Prisma CLI), so they see the partial indexes that `db push` cannot create. Point it at a dev database, never production's `jobsync`, and never set the variable in CI:

```bash
BACKUP_TEST_DATABASE_URL=<dev Postgres URL> npm run test:integration
```

`integration/demo/demoDatabase.spec.ts` reads only `DEMO_TEST_DATABASE_URL`. It wipes the whole database and changes roles for the whole server, so it refuses any address except `127.0.0.1:5433/jobsync_demo`. Run it against a throwaway container and never set the variable in CI:

```bash
docker run --rm -d --name jobsync-demo-db -p 127.0.0.1:5433:5432 -e POSTGRES_DB=jobsync_demo -e POSTGRES_PASSWORD=demo-owner -e POSTGRES_INITDB_ARGS=--auth-host=scram-sha-256 postgres:18-alpine
DEMO_TEST_DATABASE_URL=postgres://postgres:demo-owner@127.0.0.1:5433/jobsync_demo npm run test:integration -- tests/integration/demo
docker stop jobsync-demo-db
```

## Demo mode

The demo's specs need no database, apart from the opt-in one above:

- `unit/lib/demo/`: the demo data and its date shifting, the fixed session, refused writes, blocked outbound requests, the scheduler staying off, and the scripted chat. `demoData.spec.ts` fails when a new model has no demo rows.
- `unit/scripts/demo*.spec.ts`: the wipe and serve checks, the gate's paths and headers, and the environment the app starts with.
- `component/components/agent/AgentChatProvider.demo.spec.tsx` and `component/components/profile/useResumePdfExport.demo.spec.tsx`: chat and PDF export send nothing to the server.

## Fixtures and helpers

Keep helpers and fixtures beside the specs that use them, in a local `helpers/` or `fixtures/` directory (for example `unit/lib/jobs/timeline/helpers/timelineDbFake.ts`). Promote one to a top-level `tests/helpers/`, `tests/fixtures/` or `tests/factories/` only when specs in more than one feature need it. Playwright's shared fixture is `tests/e2e/fixtures.ts`; its conventions are in `tests/e2e/CLAUDE.md`.

## Mutation testing

`npm run test:mutation` is on demand and has no gate. How to run it, the baseline scores and the reviewed surviving mutants are in `tests/MUTATION.md`.
