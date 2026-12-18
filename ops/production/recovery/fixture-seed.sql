-- Fictional PG18 fixture only. The rehearsal runs this against its newly migrated source.
BEGIN;
CREATE TEMP TABLE rehearsal_ids AS
SELECT '00000000-0000-4000-8000-000000000001'::uuid AS local_owner,
       'fedcba00-0000-4000-8000-000000000001'::uuid AS owner,
       'fedcba00-0000-4000-8000-000000000002'::uuid AS ident,
       'fedcba00-0000-4000-8000-000000000003'::uuid AS company,
       'fedcba00-0000-4000-8000-000000000004'::uuid AS app,
       'fedcba00-0000-4000-8000-000000000005'::uuid AS local_company,
       'fedcba00-0000-4000-8000-000000000006'::uuid AS local_app,
       'fedcba00-0000-4000-8000-000000000007'::uuid AS task,
       'fedcba00-0000-4000-8000-000000000008'::uuid AS round,
       'fedcba00-0000-4000-8000-000000000009'::uuid AS event,
       'fedcba00-0000-4000-8000-000000000010'::uuid AS cv1,
       'fedcba00-0000-4000-8000-000000000011'::uuid AS cv2,
       'fedcba00-0000-4000-8000-000000000012'::uuid AS sub1,
       'fedcba00-0000-4000-8000-000000000013'::uuid AS sub2,
       'fedcba00-0000-4000-8000-000000000014'::uuid AS lifecycle,
       'fedcba00-0000-4000-8000-000000000015'::uuid AS request,
       'fedcba00-0000-4000-8000-000000000016'::uuid AS gmail,
       '2040-01-01 00:00:00+00'::timestamptz AS ts;
INSERT INTO identity_users (id, subject) SELECT ident, 'fictional:recovery' FROM rehearsal_ids;
INSERT INTO owners (id, kind, user_id) SELECT owner, 'private', ident FROM rehearsal_ids;
INSERT INTO companies (id, owner_id, created_at, updated_at, name)
SELECT company, owner, ts, ts, 'Fictional Quartz' FROM rehearsal_ids UNION ALL
SELECT local_company, local_owner, ts, ts, 'Fictional Local Glass' FROM rehearsal_ids;
INSERT INTO applications (id, owner_id, company_id, created_at, updated_at, role_title, stage,
                          location, on_hold, archived, version, job_description, interview_preparation)
SELECT app, owner, company, ts, ts, 'Fictional Engineer', 'interviewing', 'Fictional City', false, false, 1,
       '{"body":"Fictional posting","url":"https://example.invalid/posting","captured_on":"2040-01-01"}'::jsonb,
       '{"notes":"Fictional practice notes","checklist":[{"title":"Practice","done":true}]}'::jsonb FROM rehearsal_ids UNION ALL
SELECT local_app, local_owner, local_company, ts, ts, 'Fictional Analyst', 'interested', 'Fictional City', false, false, 1,
       NULL, NULL FROM rehearsal_ids;
INSERT INTO tasks (id, owner_id, application_id, created_at, updated_at, title, priority, category, version, due_at, round_details)
SELECT task, owner, app, ts, ts, 'Fictional practice', 'normal', 'interview_preparation', 1, NULL, NULL FROM rehearsal_ids UNION ALL
SELECT round, owner, app, ts, ts, 'Fictional panel', 'high', 'interview', 1, ts + interval '1 day',
       '{"status":"scheduled","timezone":"UTC"}'::jsonb FROM rehearsal_ids;
INSERT INTO application_events (id, owner_id, application_id, occurred_at, type, changed_fields, interview_schedule)
SELECT event, owner, app, ts, 'interview_scheduled', '["round_details"]'::jsonb,
       jsonb_build_object('round_id', round, 'after', ts + interval '1 day') FROM rehearsal_ids;
INSERT INTO cv_versions (id, owner_id, created_at, updated_at, name, label, category, filename, notes, retired, version, predecessor_id)
SELECT cv1, owner, ts, ts, 'Fictional CV', 'v1', 'Engineering', 'imaginary-v1.pdf', 'Original metadata', true, 1, NULL FROM rehearsal_ids UNION ALL
SELECT cv2, owner, ts, ts, 'Fictional CV', 'v2', 'Engineering', 'imaginary-v2.pdf', 'Revised metadata', false, 1, cv1 FROM rehearsal_ids;
INSERT INTO cv_submissions (owner_id, id, application_id, cv_version_id, submitted_on, recorded_at,
                            name, label, category, filename, superseded_at, corrects_id)
SELECT owner, sub1, app, cv1, DATE '2040-01-01', ts, 'Fictional CV', 'v1 snapshot', 'Engineering', 'imaginary-v1.pdf', ts + interval '1 hour', NULL FROM rehearsal_ids UNION ALL
SELECT owner, sub2, app, cv2, DATE '2040-01-02', ts + interval '1 hour', 'Fictional CV', 'v2 snapshot', 'Engineering', 'imaginary-v2.pdf', NULL, sub1 FROM rehearsal_ids;
INSERT INTO cv_lifecycle_events (id, owner_id, cv_version_id, occurred_at, type)
SELECT lifecycle, owner, cv2, ts, 'cv_revised' FROM rehearsal_ids;
INSERT INTO cv_submission_requests (owner_id, id, application_id, submission_id, payload)
SELECT owner, request, app, sub2, jsonb_build_object('cv_version_id', cv2, 'corrects_id', sub1, 'submitted_on', '2040-01-02') FROM rehearsal_ids;
INSERT INTO auth_audit (action, occurred_at) SELECT 'fictional_rehearsal', ts FROM rehearsal_ids;
-- One nonempty sentinel per excluded table; zero rows must be restored.
INSERT INTO browser_sessions (digest, owner_id, idle_until, expires_at)
SELECT repeat('a', 64), owner, ts, ts FROM rehearsal_ids;
INSERT INTO oauth_flows (state, binding, nonce, verifier, expires_at)
SELECT 'fictional-state', 'fictional-binding', 'fictional-nonce', 'fictional-verifier', ts FROM rehearsal_ids;
INSERT INTO auth_quota (name, bucket, count) VALUES ('fictional', 1, 1);
INSERT INTO gmail_sync_state (owner_id, checkpoint, updated_at, recovered, fixture_epoch)
SELECT owner, 'fictional-checkpoint', ts, false, ts FROM rehearsal_ids;
INSERT INTO gmail_review (id, owner_id, message_id, thread_id, received_at, expires_at, direction, status, details)
SELECT gmail, owner, 'fictional-message', 'fictional-thread', ts, ts, 'incoming', 'pending', '{}'::jsonb FROM rehearsal_ids;
-- Not a CareerSync document: binary NUL/CR/LF/0x1A/0xFF transport sentinel.
DO $$ BEGIN PERFORM lo_from_bytea(84001, decode('000d0a1aff00ff80404750474356', 'hex')); END $$;
COMMIT;
