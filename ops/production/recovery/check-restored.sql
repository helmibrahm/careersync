DO $check$
BEGIN
    IF EXISTS (SELECT 1 FROM public.browser_sessions) OR EXISTS (SELECT 1 FROM public.oauth_flows)
        OR EXISTS (SELECT 1 FROM public.auth_quota) OR EXISTS (SELECT 1 FROM public.gmail_sync_state)
        OR EXISTS (SELECT 1 FROM public.gmail_review) THEN
        RAISE EXCEPTION 'Excluded tables must have schema but no restored rows';
    END IF;
    IF EXISTS (
        SELECT 1 FROM pg_catalog.pg_class c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind IN ('r', 'S')
          AND c.relowner <> 'careersync_migrate'::regrole
    ) THEN
        RAISE EXCEPTION 'Restored tables and sequences must be owned by careersync_migrate';
    END IF;
END
$check$;
