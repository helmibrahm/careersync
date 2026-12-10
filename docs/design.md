# CareerSync design direction

## The workspace, not the dashboard

CareerSync is an **Operate** surface. The owner opens it to decide what to act on, then returns to the same queue after handling a record. Today leads with time-sensitive recruitment work and an agenda; there are no decorative metrics. A pipeline-first alternative makes stage distribution easy to scan but hides deadlines and replies among cards, so the pipeline is a separate view.

| Destination | Desktop | Mobile |
| --- | --- | --- |
| Today | Dominant action queue and secondary agenda; activity and real integration availability are subordinate. Due labels are words, not just colors. | Action queue stays prominent; agenda and recent activity stack below. |
| Applications | Compact data table with role/company identity, stage, action and action dates; search, sort, filters, columns and a row menu; detail in a right panel. | Preserve identity and stage in a compact list or responsive rows. Use a labeled internal scroller only where necessary; no page-wide overflow. Full-width record details. |
| Pipeline | Text-labeled stage lanes; role/company and action remain visible. Drag changes stage only. | Keep a named internal lane scroller or stage picker. Provide a Move to stage control for both touch and keyboard. |
| Smart Inbox | Queue and inspector separate fictional source from suggested match or change. Link or dismiss explicitly. | Stack or open full-width review with clear decision controls. |
| Calendar | Week navigation and time zone; select a date or event to inspect it. | Date strip and chronological agenda, including empty days. |
| Integrations | Thin settings list showing scope and the real disconnected/disabled state. No inactive decoration masquerading as a control. | Same hierarchy with stacked metadata. |

Navigation prioritizes Today, Applications, Pipeline, Smart Inbox and Calendar, then Integrations. Companies, contacts, tasks and personal tools can earn their own destinations later. The default route is Today. The rail collapses independently of page selection; on small screens navigation becomes a drawer. Ctrl/⌘+K enters command search for navigation and records.

## Tokens and patterns

Starting backgrounds are canvas `#111111`, rail `#161616`, surface `#1c1c1c`; decorative rule `#2a2a2a`, muted foreground `#a3a3a3`, primary foreground `#f5f5f5`. Primary action is light against dark ink; sage, amber and red convey meaning, not decoration. Use stronger control outlines where necessary and always pair color with text. Use self-hosted Geist, 14/20 body and 12/16 metadata, a compact 24–28 px page title, tabular dates, 4 px spacing increments and restrained radii. Choose rows, separators and typography over repeated cards. No gradients, glow, hero, remote fonts or copied visual assets.

Use actual buttons, field labels and native table semantics. Give icon buttons names, and detail sheets names, an explicit close control, Escape, and focus return. Preserve the list state while inspecting a record. Use a live announcement for local saves/moves; do not move focus unnecessarily. Date/action states stay independent from stage. Do not autosave edits on blur. Distinguish no results from empty input, make retries explicit if an operation can fail, and use source-specific connector statuses. Respect reduced motion and use large touch targets on mobile. Validate 1440 × 900, 1920 × 1080 and 390 × 844 in a real browser, with at least one revision after independent visual inspection.

This is a Phase 0 design brief, not a claim that every behavior is implemented. See the Phase 0 review record for what was actually exercised.
