# Job Search Command Centre

Phase 3.1 extends the owner-scoped CRM without live provider access. On application creation the optional first task is a recruiter follow-up. Use an application's **Tasks** tab to create, edit, complete, reopen or reschedule work. Upcoming interview is a timed task distinct from interview preparation. An assessment may have an all-day deadline or a timed deadline. Completion never advances the application stage. Completed tasks remain in the application and persisted effective changes appear in Activity.

**Today** uses the server-configured `CAREERSYNC_TIME_ZONE` in local/private workspaces; the synthetic demo uses its fixed Kuala Lumpur clock. The board shows Overdue, Today, Tomorrow, Upcoming and No due date. Time-based deadlines become overdue once elapsed, while an all-day deadline is due through its local calendar date. Within each group, priority takes precedence, then deadline. Later tasks remain in Upcoming; the interview/assessment agenda shows today plus the next seven local dates. A connected Today view refreshes on return, about once a minute while open, and after a saved mutation. An inline title draft stays in place if the task moves to a different deadline group while you edit; the normal grouping returns when you close the editor. This is an in-app worklist, not an external reminder or background notification system.

`0006_task_category` adds one column with a `general` default for previously saved tasks and enforces valid category/timed interview values. No data inference, extra tables or dependencies. It descends from Phase 2.1's `0005_gmail_fixture_epoch`, not from the open Phase 2.2 PR. If both branches are integrated later, reconcile the distinct migration heads and readiness check in a separately reviewed integration; do not run either branch against the other pilot database.

## Acceptance walkthrough (synthetic data only)

1. Start on a ready Today page. Start timing at New application; enter a fictional company and role, optional first follow-up and an earlier due date, then save. Stop timing once the form closes with the save complete. Target: under 90 seconds.
2. Start on the refreshed Today page with the seeded overdue follow-up. Start timing before scanning the page; identify the first prioritized overdue task and open its application. Stop at the application heading. Target: under 30 seconds.
3. Repeat at 390 px for touch targets and overflow. Try a timed interview at Kuala Lumpur midnight, a date-only assessment, and an undated preparation task. Reschedule a task to Tomorrow, complete it from Today and reopen from Completed tasks. Verify counts and stage, visit Activity and restart the synthetic workspace to verify persistence.

Playwright can measure scripted completion times, not how quickly a person understands the interface. Record an owner or human walkthrough separately before claiming the usability targets are met by people.
