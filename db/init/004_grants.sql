-- Local Docker Compose grants (NOT needed on an existing shared PostgreSQL setup).
-- For shared databases, use db/deploy/grants_existing_db.sql instead.

GRANT USAGE ON SCHEMA inventory TO inventory_anon;
GRANT USAGE ON SCHEMA public TO inventory_anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA inventory TO inventory_anon;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA inventory TO inventory_anon;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA inventory TO inventory_anon;

ALTER DEFAULT PRIVILEGES IN SCHEMA inventory
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO inventory_anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA inventory
  GRANT USAGE, SELECT ON SEQUENCES TO inventory_anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA inventory
  GRANT EXECUTE ON FUNCTIONS TO inventory_anon;
