-- Run under the application role, not the restore owner, before commit.
SET LOCAL ROLE careersync_app;
DO $$
BEGIN
    IF (SELECT version_num FROM public.alembic_version) <> '0008_cv_versions' OR
        NOT EXISTS (SELECT 1 FROM public.owners WHERE kind = 'private' AND user_id IS NOT NULL) THEN
        RAISE EXCEPTION 'Restored database is not ready for the private owner';
    END IF;
    -- Mirror the identity subject lock and audit pruning privileges without
    -- deleting data or creating a live session. No provider calls.
    PERFORM o.id FROM public.owners o
        JOIN public.identity_users u ON u.id = o.user_id
        WHERE o.kind = 'private' FOR UPDATE OF o;
    DELETE FROM public.auth_audit WHERE false;
    PERFORM id FROM public.applications LIMIT 1;
    PERFORM id FROM public.tasks LIMIT 1;
    PERFORM id FROM public.cv_versions LIMIT 1;
    PERFORM id FROM public.cv_submissions LIMIT 1;
END $$;
