# CareerSync — Phase 0.1 handoff

The owner approved the 17 candidate screenshots as the design baseline on December 10, 2026, subject to technical verification. This is a local, synthetic prototype; the approval does not authorize Phase 1, deployment, publication or live integrations.

## Behavior verified

- Today leads with due work and the agenda. Applications owns Table and Pipeline; the table retains its view state during the switch and the board has a deep link. The record drawer groups Overview, Activity, Tasks and Notes.
- A single RTK Query workspace cache serves the four surfaces. Stage, hold, archive and task completion are separate operations; the application next action is derived from its open tasks rather than stored on the application. Today filters for due work, so an undated task can become the next action in Table and Pipeline without appearing in Today.
- The overlapping-edit regression starts a Table next-action draft, completes that task in the drawer, and attempts to submit the old draft after the next action changes. Submission is rejected with a visible error. The original task remains completed; the replacement stays open and keeps its original name in Table, Pipeline and the drawer. Today does not show the completed or undated task. A separate test verifies focus returns to search when an edit removes a filtered row.
- Pipeline scroll buttons reach the final Withdrawn lane at desktop and mobile widths without page-wide horizontal movement. Keyboard stage changes announce the result and restore focus; desktop drag remains a shortcut. Touch hardware and non-Chromium browsers were not tested.

## Local verification

On December 10, 2026, a clean locked install of the staged web tree passed `npm run format:check`, `npm run lint`, `npm run typecheck` (strict), `npm run build`, `npm test` (16 tests across two files) and `npm run test:e2e` (18 tests in Chromium on Windows). `npm audit` reported zero known vulnerabilities; the staged-content scan found no matching credential, generated-file or unsafe-rendering patterns. Today’s browser smoke checks console/page errors and out-of-origin requests at all three screenshot sizes. These checks do not certify a production auth, deployment or provider boundary.

A negative control in an isolated snapshot replaced the saved task ID with the current next-action ID and removed the stale-draft guard. The same regression failed at the replacement task assertion. The reviewed implementation passed and the scratch change was restored.

Independent code/security and GEP architecture reviews passed on the verified web tree. The reviewer confirmed stable task identity, a shared workspace cache and preserved Table view state. One low-severity item is deferred: if a stage move inside the drawer remounts a Pipeline card, closing the drawer focuses Command Search rather than the relocated card. The board’s own stage menu already returns focus to the moved card. Independent visual review of actual desktop and mobile screenshots passed with no in-scope refinements required.

## Screenshot index

The local final set is under `web/artifacts/phase-0.1-final/` (ignored by Git). Regenerate it with `CAREERSYNC_EVIDENCE=phase-0.1-final npm run test:e2e`; use `PLAYWRIGHT_CHANNEL=chrome` when using installed Chrome.

| View | Files (viewport width × height) |
| --- | --- |
| Today | `today-1440x900.png`, `today-1920x1080.png`, `today-390x844.png` |
| Applications Table | `applications-1440x900.png`, `applications-390x844.png` |
| Pipeline | `pipeline-1440x900.png`, `pipeline-1920x1080.png`, `pipeline-390x844.png` |
| Record drawer | `application-detail-1440x900.png`, `application-detail-390x844.png`, `application-tasks-1440x900.png` |
| Smart Inbox | `smart-inbox-1440x900.png`, `smart-inbox-390x844.png` |
| Calendar | `calendar-1440x900.png`, `calendar-1920x1080.png`, `calendar-390x844.png` |
| Integrations | `integrations-1440x900.png` |

## Public alpha packaging

The initial public alpha preserves the Phase 0.1 interface and fixture behavior. The README includes [Today](screenshots/today.png) and [Pipeline](screenshots/pipeline.png) captures from the synthetic suite; the remaining test captures are local artifacts. The frontend workflow checks formatting, lint, strict types, unit/component tests, the production build and Chromium browser regressions on Ubuntu. The next approved direction is a manual CRM foundation, beginning with a persisted application and follow-up plus an independent stage transition. This is a direction, not an authorization to implement Phase 1.

## Limits and next approval

The in-memory fixture adapter resets on reload. Only non-sensitive display preferences persist. No real records, backend datastore, login, provider calls, hosted CI or deployment were exercised. Deferred: mobile Smart Inbox message reading, advanced calendar views, undo after task completion, and additional accessibility and interaction polish.

The next implementation candidate is the manual CRM foundation described in [product requirements](product.md), not automation. Review production task/date defaults and owner enrollment/recovery before locking the contracts. Do not start Phase 1 without explicit owner authorization.
