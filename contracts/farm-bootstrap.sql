-- Run as a superuser on a test database. In production, infra `postgres.yaml` does the same.
-- The roles are for the full Postgres server. The file is safe to run again.

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'orionfarm') THEN
    CREATE ROLE orionfarm LOGIN;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'orion') THEN
    CREATE ROLE orion LOGIN;
  END IF;
END
$$;

ALTER ROLE orionfarm SET search_path = farm;
CREATE SCHEMA IF NOT EXISTS farm AUTHORIZATION orionfarm;
