-- Local Docker Compose role bootstrap (NOT needed on an existing shared PostgreSQL setup).
-- For shared databases, skip this file and use db/deploy/grants_existing_db.sql instead.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'inventory_anon') THEN
    CREATE ROLE inventory_anon NOLOGIN;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticator') THEN
    CREATE ROLE authenticator NOINHERIT LOGIN PASSWORD 'authenticator_pass';
  END IF;
END
$$;

GRANT inventory_anon TO authenticator;
