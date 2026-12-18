-- Run as careersync_app inside a disposable QA connection or restore transaction.
DO $$
BEGIN
    IF current_user <> 'careersync_app' THEN
        RAISE EXCEPTION 'Expected the production runtime role';
    END IF;
    IF has_column_privilege(current_user, 'public.owners', 'user_id', 'UPDATE')
        OR has_table_privilege(current_user, 'public.owners', 'INSERT, DELETE, TRUNCATE')
        OR has_any_column_privilege(current_user, 'public.identity_users', 'INSERT, UPDATE')
        OR has_table_privilege(current_user, 'public.identity_users', 'DELETE, TRUNCATE')
        OR has_table_privilege(current_user, 'public.alembic_version', 'INSERT, UPDATE, DELETE, TRUNCATE')
        OR has_table_privilege(current_user, 'public.application_events', 'UPDATE, DELETE, TRUNCATE')
        OR has_table_privilege(current_user, 'public.cv_lifecycle_events', 'UPDATE, DELETE, TRUNCATE')
        OR has_table_privilege(current_user, 'public.cv_submission_requests', 'UPDATE, DELETE, TRUNCATE')
        OR has_table_privilege(current_user, 'public.gmail_review', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')
        OR has_table_privilege(current_user, 'public.gmail_sync_state', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE') THEN
        RAISE EXCEPTION 'Production runtime has forbidden privileges';
    END IF;
END $$;
