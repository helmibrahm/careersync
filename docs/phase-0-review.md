# Phase 0 checkpoint — CareerSync

CareerSync is an action-first recruitment workspace. The prototype is for design review, not real application records. Today brings due actions and the local agenda together. The same fictional application can be edited from the table, inspected in a drawer, and moved on the board without losing its action. Inbox linking requires a click and never sends or reads mail. Calendar is a browsable fixture; settings explicitly describe what is off.

## Actual verification

Windows, Node 24.11.1, npm 11.7.0, Playwright 1.65.2 with local Chrome 158.0.8127.108. Replayed checks from fresh, materialized Git blobs of frontend tree `7058d4883b6a960b6a79ff42976f9048c631c012`:

| Check | Result |
| --- | --- |
| `npm ci --ignore-scripts --engine-strict` | Clean lockfile install passed |
| `npm run format:check`, `npm run lint`, `npm run typecheck` | Passed |
| `npm test` | 13/13 Vitest/Testing Library and repository tests |
| `npm run build` | TypeScript and Vite build passed |
| `PLAYWRIGHT_CHANNEL=chrome npm run test:e2e` | 8/8 browser tests; no unhandled page/console errors or unexpected HTTP(S) origins in exercised flows |
| `npm audit --audit-level=low` | No known vulnerabilities reported by npm |

Playwright checked drag and keyboard stage changes, shared stage/action consistency in Pipeline, Today and Applications, inline editing, focus when an action disappears, command search, calendar navigation, manual Inbox linking, pane and menu focus, preference persistence, and mobile layout. The stage/action, mobile agenda and focus regressions were observed failing before their respective fixes. Browser request interception is regression coverage, not a host egress policy. No live-provider run, production auth check or formal accessibility certification was performed.

## Visual critique and refinement

The independent designer inspected actual Playwright screenshots first at 1440×900, 1920×1080, and 390×844. At desktop widths, the pencil was too easy to miss and extra wide spacing weakened the scan path. On mobile the agenda heading was visible but the first appointment was not. We made the editable control explicit, toned down the Today creation action, bounded the desktop content width, and added the next interview with MYT above the mobile queue. The next interview and the queue are visible without scrolling in the 390×844 test. The follow-up independent visual check confirmed those changes. The code reviewer also caught a focus problem when clearing a due action removed its row; the browser regression proves focus now returns to the queue heading. The final Pipeline and Integrations screenshots are free of temporary feedback from a previous page.

The reviewer found the Today surface distinctive in its workflow, but the supporting views still use familiar dark CRM patterns. Remaining visual polish: make inline actions equally discoverable in table and detail, reduce repeated controls in Pipeline without losing keyboard access, and prevent an awkward mobile date wrap. Add field-specific editor errors and a screen-reader/zoom pass before production. Firefox, WebKit, and real-device touch were not tested.

## Screenshots

Playwright PNGs, not mockups. Paths below are relative to the repo and are kept local, outside Git. The `before` directory also preserves the initial Today captures for comparison.

| View | Files under `web/artifacts/final/` |
| --- | --- |
| Today | `today-1440x900.png`, `today-1920x1080.png`, `today-390x844.png` |
| Applications | `applications-1440x900.png`, `applications-390x844.png` |
| Application detail | `application-detail-1440x900.png`, `application-detail-390x844.png` |
| Pipeline | `pipeline-1440x900.png` |
| Smart Inbox | `smart-inbox-1440x900.png` |
| Calendar | `calendar-1440x900.png` |
| Integration settings | `integrations-1440x900.png` |

## Limits and approval decisions

Fictional records reset on reload; only the column and desktop sidebar preferences persist. The prototype uses five sample board lanes, one editable next action per application, a fixed demo clock, and static inbox/calendar fixtures. Column visibility is supported, not full saved views or column ordering. No separate company, contact, task or interview management screen yet. There is no API, PostgreSQL, deployment, Git remote, or credentialed integration.

For Phase 1, approve the real stage taxonomy and task-based next-action design, owner enrollment/recovery, and operating retention/recovery targets. Start with a single end-to-end manual use case: create a company and application plus a follow-up in an isolated PostgreSQL-backed dev environment, show it on Today, and persist a stage move/history without affecting the task. Test with synthetic identity at the boundary first. Google consent mode and restricted Gmail data rules, Calendar scope verification, Telegram account provisioning and the live ingress design remain separate future approvals. No Phase 1 work starts without user approval.
