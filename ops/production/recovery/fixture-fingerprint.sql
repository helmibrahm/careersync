-- Equal source/target values are evidence of complete retained fixture rows, not just counts.
SET TIME ZONE 'UTC';
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.applications a
        JOIN public.companies c ON (c.owner_id, c.id) = (a.owner_id, a.company_id)
        JOIN public.owners o ON o.id = a.owner_id
        JOIN public.identity_users i ON i.id = o.user_id
        JOIN public.tasks t ON (t.owner_id, t.application_id) = (a.owner_id, a.id)
        JOIN public.tasks r ON (r.owner_id, r.application_id) = (a.owner_id, a.id)
        JOIN public.application_events e ON (e.owner_id, e.application_id) = (a.owner_id, a.id)
        JOIN public.cv_submissions s1 ON (s1.owner_id, s1.application_id) = (a.owner_id, a.id)
        JOIN public.cv_submissions s2 ON (s2.owner_id, s2.application_id, s2.corrects_id) = (s1.owner_id, s1.application_id, s1.id)
        JOIN public.cv_versions v1 ON (v1.owner_id, v1.id) = (s1.owner_id, s1.cv_version_id)
        JOIN public.cv_versions v2 ON (v2.owner_id, v2.id, v2.predecessor_id) = (s2.owner_id, s2.cv_version_id, v1.id)
        JOIN public.cv_lifecycle_events l ON (l.owner_id, l.cv_version_id) = (v2.owner_id, v2.id)
        JOIN public.cv_submission_requests q ON (q.owner_id, q.application_id, q.submission_id) = (s2.owner_id, s2.application_id, s2.id)
        WHERE o.kind='private' AND i.subject='fictional:recovery' AND c.name='Fictional Quartz'
          AND a.role_title='Fictional Engineer' AND t.category='interview_preparation'
          AND r.round_details->>'status'='scheduled' AND e.interview_schedule->>'round_id'=r.id::text
          AND a.interview_preparation #>> '{checklist,0,done}'='true'
          AND a.job_description->>'body'='Fictional posting'
          AND s1.label='v1 snapshot' AND s1.superseded_at IS NOT NULL
          AND s2.label='v2 snapshot' AND s2.superseded_at IS NULL
          AND v1.retired AND NOT v2.retired AND l.type='cv_revised'
    ) OR NOT EXISTS (
        SELECT 1 FROM public.applications a JOIN public.owners o ON o.id=a.owner_id
        WHERE a.role_title='Fictional Analyst' AND o.kind='local' AND o.user_id IS NULL
    ) OR lo_get(84001) IS DISTINCT FROM decode('000d0a1aff00ff80404750474356', 'hex') THEN
        RAISE EXCEPTION 'Fictional recovery coverage is missing';
    END IF;
END $$;
SELECT format('SELECT %L, count(*), encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t))::text, ''''), ''UTF8'')), ''hex'') FROM public.%I t', tbl, tbl)
FROM unnest(ARRAY['alembic_version','application_events','applications','auth_audit','companies',
    'cv_lifecycle_events','cv_submission_requests','cv_submissions','cv_versions','identity_users','owners','tasks']) tbl
\gexec
SELECT 'auth_audit_id_seq', last_value, is_called FROM public.auth_audit_id_seq;
SELECT 'binary_large_object', encode(sha256(lo_get(84001)), 'hex');
