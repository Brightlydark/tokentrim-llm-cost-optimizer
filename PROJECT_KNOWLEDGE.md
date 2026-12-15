# TokenTrim — Project Knowledge

Ayush's personal technical reference. Updated as implementation lands; planned items are marked as planned.

## What exists today (Day 1, verified)
- Next.js 16 + React 19 + TypeScript + Tailwind 4 app. Routes: `/` landing, `/analyze` workload form, `POST /api/workload` validation endpoint.
- Shared Zod schema (`src/lib/validation/workload.ts`): provider enum, model name, input/output tokens per request, requests per month, optional description. `parseWorkload` returns data or first error per field. Client and server import the same schema so they cannot drift.
- API contract (`src/lib/types/workload.ts`): `{ ok: true, workload }` or `{ ok: false, fieldErrors }`; 400 for malformed JSON, 422 for validation failure.
- Pricing and cost modules are interfaces only (`src/lib/pricing/types.ts`, `src/lib/cost/types.ts`): every price must carry source URL + retrieval date; cost output is an estimate with stated assumptions. No prices or savings are computed yet.
- `src/lib` has no React/Next imports, keeping the future engine pure and unit-testable.

## Known gaps (next work)
Single workload line; no form persistence; providers missing DeepSeek + open-weight host; free-text model until catalogue selectors; no task-type, quality, repeated-prefix or batch-eligibility fields yet.

## Locked design decisions
- LLM only for plain-English intake; all maths deterministic.
- Lever pipeline order: downgrade, routing, caching, batch, with sequential marginal attribution to prevent double-counting; committed capacity (flat 20%) reported separately.
- Money in USD, full precision internally, rounding only at presentation.
- Claude usage is budgeted: one bounded brief per session, handoff notes maintained, essentials before polish.
# TokenTrim Day 1 Knowledge Transfer (15 Dec 2026)

Implementation status and understanding status are separate. Everything below is
IMPLEMENTED and VERIFIED; Ayush's understanding status for every topic is
LEARNING until he can explain it unaided and answer the questions.

Final verified state: main at b4fa57b (6 commits, all 2026-12-15; the hours
commit b4fa57b landed after 2ecf58e). CI run #2 on 2ecf58e green (27s).
5/5 Vitest tests pass; ESLint, tsc --noEmit and production build pass.
Live behaviour verified against production server: GET / 200, GET /analyze
200, valid POST /api/workload 200 echo, invalid POST 422 per-field errors,
malformed JSON 400.

---

## Task 1 — Next.js App Router foundation, React, TypeScript, Tailwind

**Simple explanation.** Next.js is a framework on top of React that gives us
routing (URLs map to files), server rendering, and API endpoints in one
project. React builds the UI from components (reusable functions returning
markup). TypeScript adds types so mistakes are caught before the code runs.
Tailwind styles elements with small utility classes in the markup itself.

**Why needed.** The assignment requires a real deployed web app, ideally
Next.js + TypeScript. One framework for pages + API means one deployment
(Vercel), shared types between browser and server, and no separate backend
to host for the MVP.

**Technical working / execution flow.**
- File-system routing: `src/app/page.tsx` serves `/`, `src/app/analyze/page.tsx`
  serves `/analyze`, `src/app/api/workload/route.ts` serves `POST /api/workload`.
- `src/app/layout.tsx` (RootLayout) wraps every page: html/body, SiteHeader,
  main, SiteFooter, plus `metadata` for title/description. Pages render into
  its `children` prop.
- Components are Server Components by default: they run on the server, ship
  HTML, and add zero JavaScript to the browser. `WorkloadForm.tsx` starts with
  `"use client"` because it needs interactivity (useState, onSubmit, fetch);
  only that subtree becomes client JavaScript. This split is why the landing
  page is light (good for Lighthouse).
- TypeScript: props and state are typed, e.g. `useState<Record<string,string>>`
  for errors, `keyof FormState` for field names. `tsc --noEmit` checks types
  without producing files; Next compiles the real output.
- Tailwind 4: classes like `mx-auto max-w-3xl px-5 py-12` are utilities;
  `src/app/globals.css` defines theme tokens (text-muted, bg-panel,
  border-line, bg-accent) so colours are named once and reused.

**Key terminology.** Component: function returning UI. Props: inputs to a
component. State: data a component remembers between renders (useState).
Server Component vs Client Component: where the code runs. Hydration: React
attaching interactivity to server-rendered HTML in the browser. Route: URL
path. Layout: shared wrapper UI. Utility-first CSS: styling via small
single-purpose classes.

**Actual files.** src/app/layout.tsx (RootLayout, metadata),
src/app/page.tsx (Home composes Hero/Problem/HowItWorks/Levers/FinalCta from
src/components/landing/), src/app/analyze/page.tsx (AnalyzePage),
src/components/workload/WorkloadForm.tsx (only client component),
src/components/ui/Field.tsx + ButtonLink.tsx, src/components/layout/
SiteHeader.tsx + SiteFooter.tsx, src/app/globals.css, package.json scripts.

**Alternatives / trade-offs.** Plain React SPA (Vite): simpler mental model,
but no built-in API routes, SEO/OG harder, separate backend needed. Vue/Svelte:
fine frameworks, but assignment and job market favour React/Next. CSS modules
or styled-components: more files and naming overhead; Tailwind is faster to
write and deletes dead CSS automatically, at the cost of long class strings.
JavaScript instead of TypeScript: faster to start, more runtime surprises;
types pay off exactly where client/server contracts matter.

**Edge cases / limitations.** `"use client"` spreads: anything a client
component imports becomes client code, so secrets must never be imported
there. Server Components cannot use useState or browser APIs. Tailwind class
names must be complete strings (no dynamic concatenation) or they get purged.
Current form is single-line, no persistence, free-text model — known gaps.

**Interview questions.**
1. What does Next.js add over React? Routing, server rendering, API routes,
   image/font optimisation, one deployment unit; React alone is a UI library.
2. Server vs Client Components? Server: render on server, no JS shipped, can
   access secrets/DB. Client: interactive, useState/effects/browser APIs,
   marked "use client". Default to server; push client boundary down.
3. Why TypeScript here? Shared client/server contract types catch drift at
   compile time; editor autocomplete; safer refactoring. Cost: build step,
   occasional type friction.
4. How does file-system routing work? Folders under src/app map to URL
   segments; page.tsx is the UI, route.ts is an API handler, layout.tsx wraps.
5. Why Tailwind? Speed, consistency via design tokens, no dead CSS, no naming
   bikeshedding; downside is verbose markup and learning curve.

**Challenging follow-up.** "Your form imports parseWorkload, which imports
Zod — does that bloat the client bundle, and when would you move validation
server-only?" Answer: yes, Zod ships to the client because WorkloadForm is a
client component; acceptable now for instant feedback, but if bundle/Lighthouse
suffers, keep client checks minimal and rely on the server schema as truth.

**Debugging scenario.** Page renders but button does nothing and console shows
no error. Diagnosis: interactive code placed in a Server Component, or missing
"use client"; check the file top, then check hydration errors in console.

**Exercise.** Add a static /about page using layout inheritance, then explain
why it ships no extra JavaScript.

---

## Task 2 — Zod validation and the POST /api/workload API route

**Simple explanation.** Zod is a schema library: you declare the exact shape
valid data must have, and it checks untrusted input at runtime, returning
either clean typed data or structured errors. The API route is a server
function that receives an HTTP POST, validates the JSON body with the same
schema, and replies with a typed JSON contract and proper status codes.

**Why needed.** TypeScript types vanish at runtime; anything arriving over
HTTP is untrusted. One shared schema used by form and server means the two
can never disagree about what is valid — the single most important correctness
property before money maths depends on this input.

**Technical working / execution flow.**
1. User submits form; onSubmit calls e.preventDefault() (no page reload).
2. num() converts strings to numbers, blank becomes NaN (not 0) so validation
   reports it instead of silently accepting zero.
3. parseWorkload(payload) runs workloadSchema.safeParse locally. Failure:
   setErrors(fieldErrors), messages render under fields, no network call.
4. Success: fetch POST /api/workload with JSON body and Content-Type header.
5. Server route.ts: request.json() in try/catch — malformed JSON returns 400
   with { ok:false, fieldErrors:{ form: ... } }.
6. parseWorkload again on the server (never trust the client). Failure: 422.
   Success: 200 { ok:true, workload } echo (engine plugs in here Day 3).
7. Client reads WorkloadApiResponse; ok:true shows result panel, ok:false
   shows server field errors, network throw shows form-level error. finally
   resets submitting so the button re-enables.

**Key terminology.** Schema: declarative shape of valid data. safeParse:
validation returning a result object instead of throwing. Discriminated union:
type with ok:true | ok:false so TypeScript narrows safely. HTTP status codes:
200 OK, 400 malformed request, 422 well-formed but semantically invalid.
Idempotent: repeating a request has same effect (POST here is not assumed so).
Contract: agreed request/response shapes shared by client and server.

**Actual files/functions.** src/lib/validation/workload.ts — wholeNumber()
helper, workloadSchema (provider enum from PROVIDERS, model trimmed 1–100,
input tokens int 1–10,000,000, output int 0–10,000,000, requests int
1–10,000,000,000, optional description max 1000), Workload type via z.infer,
ParseResult union, parseWorkload() returning first error per field.
src/lib/types/workload.ts — PROVIDERS, Provider, PROVIDER_LABELS,
WorkloadApiResponse. src/app/api/workload/route.ts — POST(), respond() typed
wrapper. src/components/workload/WorkloadForm.tsx — onSubmit, num, set.

**Alternatives / trade-offs.** Hand-written if-checks: no dependency, but
error-prone and types drift from checks. Yup/Joi: similar; Zod infers TS types
from schema (z.infer) so one source of truth. Server-only validation: smaller
bundle, worse UX (round trip per error). Client-only: insecure and wrong —
anyone can POST directly. 400 vs 422: some APIs use 400 for both; separating
syntax (400) from semantics (422) is clearer and testable.

**Edge cases / limitations.** NaN, decimals, negatives, zero requests,
blank/whitespace model, unknown provider, oversized values — all rejected
with per-field messages. Missing: rate limiting, body size cap, auth (Day 5
security), DeepSeek/open-weight providers, multi-line workloads, persistence.
First-error-per-field hides secondary errors by design (cleaner UX).

**Interview questions.**
1. Why validate on both client and server? Client for UX speed, server for
   truth/security; same schema prevents drift.
2. TypeScript vs Zod? Compile-time vs runtime; HTTP input has no types until
   validated. z.infer bridges them.
3. 400 vs 422 vs 500? Malformed syntax, valid syntax invalid meaning, server
   fault. Our route returns first two deliberately, never leaks stack traces.
4. What is a discriminated union and why use it? ok flag lets TS narrow the
   type; impossible states (ok:true with fieldErrors) become unrepresentable.
5. How would you stop abuse of this endpoint? Rate limit per IP, max body
   size, schema caps (already), later spend cap on LLM endpoint.

**Challenging follow-up.** "An attacker POSTs requestsPerMonth = 1e12 and
inputTokens = 1e7 — what breaks?" Schema caps reject it (422); even at caps,
engine must use safe arithmetic and results are estimates, no DB write yet,
so blast radius is CPU only; rate limiting lands Day 5.

**Debugging scenario.** Form shows no errors but server returns 422 for valid
looking input. Diagnosis: client/server schema drift or number conversion
(e.g. "1,000" becomes NaN); log payload, compare with schema, check num().

**Exercise.** Add a max-length error test and a test that description over
1000 chars is rejected; explain which layer catches each.

---

## Task 3 — Vitest tests, ESLint, production build, GitHub Actions CI

**Simple explanation.** Vitest runs automated tests proving parseWorkload
behaves. ESLint catches code-quality problems (unused vars, bad patterns).
Production build compiles and optimises the app exactly as deployed. GitHub
Actions CI reruns lint/type-check/tests on every push to main so a broken
commit is caught immediately, not at submission.

**Why needed.** Assignment requires CI green on latest commit and at least 8
tests (5 engine, 2 LLM validation) by the end. Tests are also how we verify
Claude's work instead of trusting claims.

**Technical working / execution flow.** npm test = vitest run (discovers
*.test.ts). Each it() asserts with expect(). npm run lint = eslint with
eslint-config-next. npm run typecheck = tsc --noEmit. npm run build = next
build: compiles routes, reports bundle sizes, fails on type/lint errors in
production mode. CI (.github/workflows/ci.yml): on push to main or PR, ubuntu
runner, checkout, setup-node 20, npm ci, lint, typecheck, test. Run #1 failed
on the pre-app skeleton (expected); run #2 on 2ecf58e passed in 27s.

**Key terminology.** Unit test: one function in isolation. Assertion: expect
statement that must hold. CI: continuous integration, automated checks per
push. Lockfile (package-lock.json): exact dependency versions; npm ci installs
exactly those. Green/red build: checks pass/fail.

**Actual files.** src/lib/validation/workload.test.ts (5 tests: valid accept,
trim + optional description, NaN/negative/decimal/zero rejection, unknown
provider + blank model per-field errors, zero output allowed), TESTS.md,
.github/workflows/ci.yml, package.json scripts.

**Alternatives / trade-offs.** Jest: older, heavier config with ESM/TS; Vitest
is faster and Vite-native. No tests: faster today, unverifiable tomorrow —
fatal for a cost engine. CI on every branch vs main only: we do main + PRs.

**Edge cases / limitations.** Tests cover validation only; engine and LLM
validation tests still owed. CI node 20 vs local node 24 — version skew is a
real risk; align later. --if-present flags let skeleton pass install steps;
tighten once app is stable.

**Interview questions.**
1. What makes a good unit test? Fast, isolated, one behaviour, clear name,
   fails for the right reason.
2. Why npm ci in CI not npm install? Reproducible exact lockfile install.
3. Lint vs type-check vs tests? Style/patterns, type correctness, behaviour —
   three different failure classes.
4. What does a production build do that dev does not? Optimisation, static
   generation, bundle analysis, stricter checks.
5. How do you verify AI-written code? Run tests/build, read diff, probe live
   behaviour, never trust the summary.

**Challenging follow-up.** "CI green but production breaks — how?" Env vars,
node version skew, data-dependent paths, untested integration; mitigation:
preview deploys, smoke tests, pinned versions.

**Debugging scenario.** Test passes locally, fails in CI. Diagnosis: node
version, missing env, timezone/locale, lockfile drift; read CI log first
failing step, reproduce with npm ci in clean checkout.

**Exercise.** Write a failing test first for a new rule, watch it fail, then
make it pass; explain red-green.

---

## Task 4 — Git branches, merge, push, history as evidence

**Simple explanation.** Git records snapshots (commits) of the project.
Branches are parallel lines of work. We integrated Claude's foundation on a
separate branch, verified it, then merged to main and pushed to GitHub, so
main always contains verified work and history proves daily progress.

**Why needed.** Assignment checks commits on at least 5 distinct days and
compares BUILD_LOG with git history. History is evidence; it must be honest,
meaningful and never rewritten.

**Technical working / execution flow.** Day 1 commits: ecc0dad scaffold,
b5260cc required-file skeletons + CI, c57fbc4 DEVLOG, 235303f Claude
foundation (author TokenTrim Dev — flagged, fix config), 2ecf58e verified
docs, b4fa57b actual hours. Integration branch integrate/claude-day1-foundation
fast-forward merged to main (no merge commit needed because main had not
diverged). Push via deploy-key SSH over port 443 tunnel because direct SSH
egress is blocked; remote verified hashes/dates/author intact.

**Key terminology.** Commit: snapshot + message + parent. Branch: movable
pointer to a commit. Fast-forward: branch pointer advances without merge
commit. Remote/origin: GitHub copy. Deploy key: SSH key scoped to one repo.
Conventional Commits: feat:/docs:/chore: prefixes.

**Alternatives / trade-offs.** Commit straight to main: simpler, but unverified
AI code lands on the submission branch. Squash merge: clean history, destroys
day-by-day evidence — rejected. Force-push: rewrites history — forbidden
without Ayush approval.

**Edge cases / limitations.** Author identity mismatch (TokenTrim Dev) must be
fixed for future Claude commits. One distinct commit day so far of five
required. Secrets must never be committed; .gitignore covers .env.

**Interview questions.**
1. Branch vs fork? Branch is inside one repo; fork is a copy of the repo.
2. Merge vs rebase? Merge preserves history with a merge commit; rebase
   rewrites onto a new base for linear history. We fast-forwarded.
3. What is a fast-forward? No divergence, pointer just moves.
4. How do you undo a bad pushed commit safely? git revert (new inverse
   commit), not reset + force-push on shared history.
5. Why conventional commit messages? Scannable history, changelog automation,
   shows intent per change.

**Challenging follow-up.** "Reviewer suspects one-shot AI generation — how
does history answer?" Distinct days, incremental features, tests with code,
docs evolving, honest BUILD_LOG matching timestamps.

**Debugging scenario.** Push rejected non-fast-forward. Diagnosis: remote has
commits local lacks; fetch, inspect divergence, merge/rebase deliberately —
never force-push blindly.

**Exercise.** Create a branch, commit a docs tweak, merge it, and narrate each
command's effect on pointers.

---

## Implemented vs planned (do not confuse in interviews)

Implemented + verified: landing page, single-line workload form, shared Zod
validation, POST /api/workload echo contract, 5 tests, CI green, public repo.
Interfaces only: pricing catalogue (src/lib/pricing/types.ts ModelPrice with
sourceUrl + retrievedOn, PricingCatalogue find/list), cost estimate
(src/lib/cost/types.ts CostEstimate). Planned: catalogue data, deterministic
engine + lever pipeline, multi-line form + persistence, AI intake, dashboard,
Supabase/Resend backend, rate limits + $5/day cap, shareable reports + OG,
Vercel deployment, Lighthouse targets.

## Learning status tracker (Ayush)

All topics: LEARNING. Move to EXPLAINED only after Ayush answers the five
questions unaided; to CONFIDENT after the exercise + debugging scenario.
Topics: App Router, Server/Client Components, TypeScript contracts, Tailwind,
Zod schemas, HTTP status codes, API route flow, Vitest, ESLint, builds, CI,
Git branches/merges/push. Day 2 onward gets the same treatment per task:
pricing catalogue, cost engine, AI intake, dashboard, backend, security,
deployment.
