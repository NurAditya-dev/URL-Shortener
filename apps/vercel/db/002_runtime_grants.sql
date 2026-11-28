-- Run as the schema owner after creating the login role pintas_runtime.
BEGIN;
GRANT USAGE ON SCHEMA pintas_web TO pintas_runtime;
GRANT SELECT, INSERT ON pintas_web.urls TO pintas_runtime;
GRANT INSERT ON pintas_web.clicks TO pintas_runtime;
GRANT SELECT (short_code, clicked_at, country, device_type, browser) ON pintas_web.clicks TO pintas_runtime;
COMMIT;
