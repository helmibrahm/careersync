# CareerSync — Phase 0 product requirements

**Status:** Proposed design, December 10, 2026. Phase 0 includes a local, synthetic frontend prototype, not a production system. No production integration, deployment or Phase 1 gate has been exercised. See [design](design.md), [architecture](architecture.md), and [security and integration feasibility](security-integrations.md).

## Problem and outcome

A single job seeker needs to know what to do next, where each application stands, whom they contacted, and what actually changed. CareerSync is the owner's private system of record, not a recruiting platform. It must remain useful with every provider disconnected. The owner can capture an application manually, schedule a follow-up, update its stage, and later explain the change from history without revisiting a mailbox.

Proposed usability gate: in a synthetic walkthrough, capture a new application and one follow-up in under 90 seconds; starting from Today, identify the most urgent open item and its application in under 30 seconds. Measure locally with a stopwatch; no third-party telemetry. Adoption signal: the owner can use the manual workflow for a week without needing integrations to keep records current; this is a post-MVP check, not a release dependency.

## MVP: Phase 1 manual CRM only

| Area | Owner-facing behavior |
|---|---|
| Today | Overdue, due today and upcoming open tasks; deterministic ordering by due date/time and ID; links to context; quick completion. Upcoming means the next seven local dates, excluding today. Undated tasks live in Tasks. |
| Applications | One canonical list with table and stage-grouped Kanban, common filters (stage, company, archive state), details, manual add/edit/move/archive/restore. No free-form board ordering, drag-and-drop requirement or bulk modification. A keyboard-accessible move control is required. |
| Companies and contacts | Create/edit/archive/restore; contacts optionally belong to a company and can link to multiple applications. Existing archived references remain visible; no new links to archived records. Explicit linking; no enrichment or automatic merging. |
| Tasks | Create/edit/complete/reopen/archive/restore; optional application link, title, optional due date or timed deadline. Multiple pending tasks may exist for an application. |
| History | Application timeline of create/edit/stage/archive/restore, contact link changes, and linked task changes; actor and server time, minimal event details, newest first with stable tie-break. Not a store for old notes. |
| Owner and demo | One pre-authorized owner, no signup or sharing, private deployment design, synthetic demo with no live providers and separate storage. CI exercises fake identity at a server adapter boundary, never a production identity bypass. |

**Stage is lifecycle, not action.** Proposed values: Interested, Applied, Screening, Interviewing, Assessment, Offered, Accepted, Rejected, Withdrawn, and On hold. Correcting a stage is allowed and audited. Neither stage transition nor archive completes or creates a task. A linked open task stays visible in Today even if its application is archived, with an archived-context label; restoring an application never reopens completed tasks. In Phase 1, “Next action” is the earliest-due open task (undated last), not a stage or a duplicate database field. The synthetic prototype may model that workflow more simply. A manual edit or explicit review decision always outranks provider inference.

**Data entry defaults:** application requires company and role title; optional job URL, applied date, and short plain-text notes. Company requires name; contact requires display name, with optional email and notes; task requires title. Multiple applications to the same company/role remain legal. Default to Asia/Kuala_Lumpur and MYR, both configurable. Date-only values stay on their selected local date; timed tasks store UTC and display in the owner zone. An elapsed timed task is overdue even on the current date. Application detail and data views have explicit loading, empty, error/retry, stale-edit, and success states.

**Out of Phase 1:** Gmail/review, Telegram, Calendar, language model calls, reply generation, career profile, resume uploads, browser extension, user-facing export, offline/PWA, intelligence, custom pipelines, teams, mailbox search and automatic notifications. Operational backup/restore is not a user-facing export. Google login if approved for private use is identity-only; tests and demo do not require a Google account.

## Phase 0 review gates

- **P0-01 — Local only:** Fresh lockfile install and a loopback-only React launch; no account, provider network call, backend, secrets, real data, deployment or Git remote. Browser test fails on third-party requests from the prototype.
- **P0-02 — Real workflows:** Today opens action context; application table and Pipeline share state while stage and action remain independent; inbox suggestions need an explicit decision; date navigation and disconnected integration settings communicate their true status.
- **P0-03 — Interaction and design:** Browser verifies representative keyboard navigation, search, mobile layout and preferences. Independently inspect actual screenshots at 1440×900, 1920×1080 and 390×844, make a documented refinement and recapture; note any tests and accessibility checks still missing.
- **P0-04 — Approval:** Deliver lint/type/test/build and security-check results, a reproducible launch and evidence paths. Owner review required before Phase 1.

## Phase 1 acceptance criteria

All criteria are future, testable release gates using synthetic fixtures and an isolated PostgreSQL instance. Collect passing tests and a browser walkthrough against the same reviewed revision.

1. **P1-01 — Owner only.** Against the fake identity adapter, an allowlisted issuer/subject can sign in and out; a different subject (including with same email), wrong issuer, replayed callback, missing cookie, and missing/wrong CSRF fail; sign-out invalidates an existing session. Demo identity cannot authenticate on the private instance.
2. **P1-02 — Manual capture and persistence.** Create and update a company, contact and application; link and unlink the contact; reload and restart the API and recover persisted edits. Submitting invalid fields shows actionable inline feedback without losing input; duplicate company/role application stays possible.
3. **P1-03 — Same state, two views.** With a seeded board, changing a stage from either view updates both when the same filters are applied; keyboard-only move works; archive hides from default results, restores back into both, and leaves linked task state unchanged. No stage change creates or completes a task.
4. **P1-04 — Tasks and Today.** Seed yesterday, today, next seven days, outside the window, undated, completed, and timed-before/after-now examples. Assert correct groups, deterministic order, archived-context indication, completion/reopen behavior, and expected behavior across a DST transition in a synthetic owner zone.
5. **P1-05 — Events and integrity.** Each effective manual application/linked-task mutation emits the documented event in the same transaction; a forced rollback produces neither change nor event, and a no-op emits no event. History paginates without duplicate ties and shows actor, time and coarse change without copying notes.
6. **P1-06 — Races and retry.** Two clients edit the same version: only one wins; the other sees a stale-edit message and can refresh without silently overwriting. Concurrent submits/retry with the same idempotency key create one record; changed payload with that key is rejected. Test invalid input, denied origins, and archive rules at the API and database boundary as applicable.
7. **P1-07 — Interaction and isolation.** Keyboard-only owner can navigate, capture, move and complete; accessible labels and errors are present; loading/empty/error fixtures are usable. Demo resets from synthetic seed, has no live credential mounts or egress, and its IDs, cookies, or backups cannot access or be imported into private mode.
8. **P1-08 — Operability.** Fresh and predecessor schema migrations pass; a backup restores into a clean isolated database within proposed recovery targets, with a manual smoke workflow and matching integrity checks. No secrets, business text, or callback payloads appear in logs from success and failure fixtures.

## Roadmap and release gates

| Stage | Deliverable and gate |
|---|---|
| Phase 0 — planning and prototype | Approve defaults, decisions and UX; review synthetic browser evidence; no real provider test. |
| Phase 1 — manual MVP | Pass P1-01–P1-08 and owner walkthrough. Only after explicit authorization. |
| Phase 2 — Gmail | Separate consent, read-only bounded 30-day intake; deterministic bilingual proposals and review; fixture evidence for manual precedence, replay and expired-cursor recovery; provider/usage/persistence gate must pass before real mailbox use. |
| Phase 3 — mobile companion | Bot-only and authorized chats, generic opt-in reminders, commands and digest; PWA foundation without private offline caching. |
| Phase 4 — career management | Resume versions, private profile, local non-sending suggestions, interview prep, and dedicated Calendar with separate consent and owner-confirmed writes; no attendees. |
| Phase 5 — advanced CRM | User-initiated browser capture, job snapshots, CSV, custom fields and compensation comparisons. |
| Phase 6 — intelligence | Optional provider adapters and analytics; AI stays disabled by default and cannot commit data or send anything. |
| Phase 7 — production | Security and performance gates, CI/CD, restore drill, setup wizard, separately approved homelab deployment and isolated synthetic demo. |

## Decisions to close

| ID / by | Decision and tradeoff | Evidence and fallback |
|---|---|---|
| P0-D1 / owner before build | Approve stage vocabulary, Today defaults, owner time zone; fewer stages speed capture but encode less detail. | Run sample day and application walkthrough; use proposed defaults on explicit approval. |
| P0-D2 / owner + ops before private pilot | Approve private ingress/TLS, immutable owner enrollment and recovery procedure. OIDC removes local password handling but depends on provider availability. | Review the auth boundary with synthetic tests first; no live pilot without confirmed identity provisioning; synthetic demo remains available. |
| P0-D3 / owner before mailbox design freeze | Tune review-first classification for English and Bahasa Melayu, initially reflecting recruitment sources such as LinkedIn, JobStreet, MYFutureJobs and direct recruiters. | Approve a bilingual synthetic corpus including mixed-language and ambiguous cases; no auto-apply if quality misses the gate. |
| P0-D4 / owner + security before Gmail/Calendar | Choose Personal mode only if same creator and provider/policy gates pass; decide what approved derived metadata may persist. | Recheck official docs, decision record and separately authorized synthetic provider test; otherwise manual-only. |
| P0-D5 / owner + ops before release | Confirm disposal/purge process, backup retention and recovery targets before real records. Longer retention improves recovery but increases privacy exposure. | Demonstrate archive vs purge and restore/deletion replay in isolation; tighten targets before launch if unmet. |
| P0-D6 / owner before bot work | Select allowed bot commands and whether even generic reminders should be sent. Telegram necessarily receives messages sent to the bot. | Default to DM-only `/help` and generic CRM link, reminders off; defer capture if transport/privacy constraints cannot be met. |
