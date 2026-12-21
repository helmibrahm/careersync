-- Run as schema owner after each production migration and after restore.
-- Database CONNECT and schema USAGE are set separately for each target.
ALTER DEFAULT PRIVILEGES FOR ROLE careersync_migrate IN SCHEMA public
    REVOKE ALL PRIVILEGES ON TABLES FROM careersync_app;
ALTER DEFAULT PRIVILEGES FOR ROLE careersync_migrate IN SCHEMA public
    REVOKE ALL PRIVILEGES ON SEQUENCES FROM careersync_app;
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM careersync_app;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM careersync_app;
GRANT SELECT, INSERT, UPDATE ON TABLE public.companies, public.applications, public.tasks,
    public.cv_versions, public.cv_submissions TO careersync_app;
GRANT SELECT, INSERT ON TABLE public.application_events, public.cv_lifecycle_events,
    public.cv_submission_requests TO careersync_app;
GRANT SELECT ON TABLE public.alembic_version, public.identity_users, public.owners TO careersync_app;
GRANT SELECT, INSERT, DELETE ON TABLE public.auth_audit TO careersync_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.browser_sessions, public.oauth_flows,
    public.auth_quota TO careersync_app;
-- Row-lock privilege for OAuth enrollment reads; no update to the binding or subject.
GRANT UPDATE (id) ON TABLE public.owners TO careersync_app;
GRANT USAGE ON SEQUENCE public.auth_audit_id_seq TO careersync_app;
