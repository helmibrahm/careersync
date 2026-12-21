-- Disposable target only. Identities/credentials and production ACLs are not restored.
REVOKE CONNECT, TEMPORARY ON DATABASE careersync_recovery FROM PUBLIC;
GRANT CONNECT ON DATABASE careersync_recovery TO careersync_app;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO careersync_app;
