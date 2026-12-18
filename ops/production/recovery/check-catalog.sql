DO $check$
DECLARE found_tables text[];
BEGIN
    IF current_setting('server_version_num')::int / 10000 <> 18 THEN
        RAISE EXCEPTION 'Expected PostgreSQL 18';
    END IF;
    IF (SELECT array_agg(version_num::text ORDER BY version_num) FROM public.alembic_version)
        IS DISTINCT FROM ARRAY['0008_cv_versions'] THEN
        RAISE EXCEPTION 'Expected only Alembic head 0008_cv_versions';
    END IF;
    SELECT array_agg(n.nspname || '.' || c.relname ORDER BY n.nspname COLLATE "C", c.relname COLLATE "C")
        INTO found_tables FROM pg_catalog.pg_class c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
          AND n.nspname NOT LIKE 'pg\_%' ESCAPE '\'
          AND c.relkind IN ('r', 'p', 'm', 'f');
    IF found_tables IS DISTINCT FROM ARRAY[
        'public.alembic_version','public.application_events','public.applications',
        'public.auth_audit','public.auth_quota','public.browser_sessions','public.companies',
        'public.cv_lifecycle_events','public.cv_submission_requests','public.cv_submissions',
        'public.cv_versions','public.gmail_review','public.gmail_sync_state','public.identity_users',
        'public.oauth_flows','public.owners','public.tasks'
    ] THEN
        RAISE EXCEPTION 'Table inventory does not match Phase 4.0';
    END IF;
END
$check$;
