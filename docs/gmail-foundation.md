# Gmail foundation and live-access decision

This is the historical Phase 2.1 fixture contract. For the Phase 2.2 implementation and still-pending isolated pilot, see [Gmail privacy and setup](gmail-live.md).

Phase 2.1 is fixture-only. It does not ask Google for mailbox consent, use the identity-only sign-in client for integration, load credentials, send email, or access Gmail. A synthetic sync result is not evidence of a Gmail connection. The identity pilot verified Google sign-in only.

## Scope and Google requirements

- Candidate scope: `https://www.googleapis.com/auth/gmail.readonly`, which Google classifies as restricted. It permits reading mailbox resources, not sending or modifying messages. It is not time-, label-, or sender-limited: CareerSync must impose its own 30-day window and exclude irrelevant content. `gmail.metadata` is also restricted, omits bodies, and cannot be used with `users.messages.list`'s `q` parameter. It is not sufficient for the proposed search and reading workflow. Reconsider a metadata-only design if body-derived classification is dropped.[1][2]
- Google describes restricted-scope verification and a security assessment for server storage or transmission of restricted data. Google names productivity/CRM enhancements among possible Gmail uses, but that is not a determination that this exact design, deployment, or retention policy qualifies. Confirm applicability of verification, restricted-scope assessment and any recurring obligation before using real mailbox data. Treat any exception as conditional; it is not a waiver of the Google API Services User Data Policy, Workspace policy, Limited Use, or applicable Workspace administrator controls.[1][3][4][5]
- Personal mode is a potential owner-only option if the same account creates the dedicated project and is the only user. Google limits this mode to the project creator and describes a verification exception; app audience selection has consequences and must be reviewed before creating anything. External Testing is suitable only for a separately approved test: the basic-identity-only exception to the seven-day refresh token expiry does not extend to Gmail scopes. Test expiry and `invalid_grant`; do not promise persistent sync from a testing client.[5][6][7]

## Proposed integration consent boundary — not implemented

Use a separately approved, dedicated Gmail project/client and callback, independent of Google sign-in. Start only from an authenticated owner action protected by Origin and CSRF. Bind one-time state, browser, PKCE S256 and nonce to the Gmail purpose, fixed client, redirect, owner session and connection generation. Verify the Google issuer and subject against the already-enrolled owner. Request only the read scope plus basic identity needed for binding; inspect the granted scopes before storing anything. Do not combine grants with sign-in or widen requests automatically. Before a pilot, verify Google consent, the exact redirect URI, refresh behavior and account mismatch denial. The future callback path and client must be specified and verified in the integration implementation, not added to the sign-in client.[7][8][9]

Keep access tokens out of the browser and persist them nowhere. Encrypt refresh tokens with an external versioned key and bind ciphertext to owner, purpose, and environment. Store only operational metadata and no request URLs/headers or upstream payloads in logs. Serialize refresh/retry; on expiry or policy errors stop sync and require an explicit reconnect. Disconnect must first block new local work, invalidate in-flight results by generation, and then attempt Google token revocation and delete stored material. Verify the effect on grants with the dedicated project; if revocation cannot be confirmed, report it and provide a manual removal path. Ordinary CareerSync logout is not Gmail grant revocation.[7][8][9]

Do not store MIME, full bodies, attachments, HTML, links, raw subject lines or arbitrary snippets. Persist only allowlisted derived fields, expiring proposals, and the minimum replay metadata. The fixture store retains literal synthetic identifiers; replace them with owner-keyed dedupe/thread digests before real ingestion. Document access, disclosure, retention, deletion (including backups), encryption, incident handling and restricted policy review before live use. Do not use provider data for external AI, training, or actions inferred from message text.[3][4][9]

## Run the foundation locally

Use the loopback CRM setup in the [README](../README.md#run-the-local-database-backed-crm), including `alembic upgrade head` against its synthetic database. Open Smart Inbox and choose **Sync fictional messages**. A first sync on an empty database produces six proposals from seven messages, ignoring the unrelated message. A same-checkpoint replay adds none. The preview contains extracted fields, not the original email. Decisions and application links persist across reloads. Only an explicit **Create application** or **Add interview task** action can write CRM data; none of the proposals moves an existing application to another stage. A synthetic sync never displays Gmail as connected.

`0003_gmail_fixture` adds the owner-scoped checkpoint and review records, including a unique owner/message key, decision timestamps and expiry. `0004_gmail_links` adds the same-owner application link and thread lookup index. `0005_gmail_fixture_epoch` keeps fixture timestamps stable even after checkpoint recovery. A rollback that would discard review data or application links is refused; test downgrades only on disposable databases and roll forward or restore a verified backup for a populated workspace. The synthetic sync endpoint is enabled only in loopback development. Authenticated private mode has owner-scoped review routes but cannot ingest fixtures over HTTP; the demo never calls the private API.

## Fixture collection contract

A provider port separates listing, single-message read, and incremental history. The collector bounds the baseline to 30 days, catches up from a pre-list anchor, and returns a checkpoint only after finishing a terminal page. An expired checkpoint starts a fresh bounded baseline; cyclic pages, exhausted retries or a message from after the frozen run boundary fail without advancing the cursor. Durable review proposals and the checkpoint commit together in a caller-owned PostgreSQL transaction. The applied checkpoint is compared under an owner lock; duplicate message keys cannot overwrite decisions. Classification is deterministic, extracts only explicit validated fields, and never runs instructions or changes application stage. Matching is a suggestion only; company alone is not evidence.

A real adapter is a separate gate. Prove an accepted initial anchor (do not assume a profile history ID is usable without testing), incoming and sent search behavior, `internalDate` boundaries, filtered incremental equivalence, checkpoint expiry and history paging. Fetch timestamp/labels before any body; discard out-of-window messages before reading content. Exercise provider quota backoff and absolute request budgets; do not advance a Google checkpoint past messages not durably handled. API behaviors and account restrictions must be verified on a separately authorized, isolated test mailbox with fictional recruitment content.[2][10][11]

## Next live pilot: go/no-go

1. Finish and review the persistent Smart Inbox workflow, transaction/idempotency and owner-isolation checks. No live Gmail adapter is enabled by Phase 2.1.
2. Record Google policy and assessment applicability for the exact scope, audience, data handling and single-owner use. If unresolved, keep sync off. Approve the consent disclosure, retention/deletion, encrypted token and backup design, and operations runbook.
3. Obtain separate authorization for Google resources and registering the dedicated Web client and exact loopback HTTPS Gmail callback. Use a dedicated test account/mailbox and a fresh private database with fictional messages only. Keep secrets outside the checkout and never copy them into chat.
4. Under separate approval, authorize the dedicated client and verify the granted scope, rejection of a non-owner, a bounded import, history recovery, refresh/expiry, disconnect and Google revocation. Record only redacted results. Do not switch to a real mailbox or public deployment after the test without a new approval.

## Official references

1. [Gmail OAuth scopes](https://developers.google.com/workspace/gmail/api/auth/scopes)
2. [Gmail messages.list](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/list)
3. [Google Workspace user data and developer policy](https://developers.google.com/workspace/workspace-api-user-data-developer-policy)
4. [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy)
5. [Verification exceptions](https://support.google.com/cloud/answer/13464323)
6. [Google Auth Platform app audience](https://support.google.com/cloud/answer/15549945)
7. [Google OAuth 2.0 and token expiration](https://developers.google.com/identity/protocols/oauth2)
8. [Google web-server OAuth and revocation](https://developers.google.com/identity/protocols/oauth2/web-server)
9. [Google OAuth security best practices](https://developers.google.com/identity/protocols/oauth2/resources/best-practices)
10. [Gmail history.list](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.history/list)
11. [Gmail synchronization guide](https://developers.google.com/workspace/gmail/api/guides/sync)
