-- Grant schema-scoped privileges on an EXISTING shared PostgreSQL database.
-- Everything is strictly scoped to the `inventory` schema so other schemas are untouched.
--
-- Usage (single read/write PostgREST role):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 \
--     -v pgrst_role=your_pgrst_role \
--     -f db/deploy/grants_existing_db.sql
--
-- Optional: pass authenticator_role to grant membership if not already granted:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 \
--     -v pgrst_role=inventory_user \
--     -v authenticator_role=authenticator \
--     -f db/deploy/grants_existing_db.sql

\if :{?pgrst_role}
\else
  \echo 'ERROR: missing required psql variable pgrst_role. Example: -v pgrst_role=inventory_anon'
  \quit 1
\endif

GRANT USAGE ON SCHEMA inventory TO :"pgrst_role";
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA inventory TO :"pgrst_role";
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA inventory TO :"pgrst_role";
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA inventory TO :"pgrst_role";

-- Ensure future objects created in schema `inventory` by the current deploying role inherit grants
ALTER DEFAULT PRIVILEGES IN SCHEMA inventory
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO :"pgrst_role";
ALTER DEFAULT PRIVILEGES IN SCHEMA inventory
  GRANT USAGE, SELECT ON SEQUENCES TO :"pgrst_role";
ALTER DEFAULT PRIVILEGES IN SCHEMA inventory
  GRANT EXECUTE ON FUNCTIONS TO :"pgrst_role";

-- Optional authenticator membership grant
\if :{?authenticator_role}
  GRANT :"pgrst_role" TO :"authenticator_role";
\endif

-- ---------------------------------------------------------------------------
-- Optional split read-only anon + read/write authenticated JWT role pattern:
-- (Uncomment and replace role names if your PostgREST uses JWT auth)
-- ---------------------------------------------------------------------------
-- GRANT USAGE ON SCHEMA inventory TO web_anon;
-- GRANT SELECT ON ALL TABLES IN SCHEMA inventory TO web_anon;
-- GRANT EXECUTE ON FUNCTION inventory.search_parts_ranked(text, uuid, boolean, integer) TO web_anon;
-- GRANT EXECUTE ON FUNCTION inventory.check_build_availability(uuid, numeric, boolean) TO web_anon;
-- ALTER DEFAULT PRIVILEGES IN SCHEMA inventory GRANT SELECT ON TABLES TO web_anon;
--
-- GRANT USAGE ON SCHEMA inventory TO inventory_rw;
-- GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA inventory TO inventory_rw;
-- GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA inventory TO inventory_rw;
-- GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA inventory TO inventory_rw;
-- ALTER DEFAULT PRIVILEGES IN SCHEMA inventory GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO inventory_rw;
-- ALTER DEFAULT PRIVILEGES IN SCHEMA inventory GRANT USAGE, SELECT ON SEQUENCES TO inventory_rw;
-- ALTER DEFAULT PRIVILEGES IN SCHEMA inventory GRANT EXECUTE ON FUNCTIONS TO inventory_rw;

-- Ask PostgREST to reload its schema cache without downtime
NOTIFY pgrst, 'reload schema';
