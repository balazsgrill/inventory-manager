# Deploying on an Existing PostgreSQL + PostgREST + Nomad Stack

This guide walks through deploying Inventory Manager onto a **shared** PostgreSQL database alongside other applications, reusing either your existing PostgREST instance or a dedicated PostgREST Nomad job.

## Isolation Guarantees

- **Dedicated schema:** Every table, view, index, trigger, and RPC function lives strictly inside schema `inventory`.
- **Zero impact on other apps:** Nothing is created in `public` or other schemas, except ensuring the standard `pg_trgm` extension exists (`CREATE EXTENSION IF NOT EXISTS pg_trgm;`).
- **No role collisions:** Core schema scripts (`001_schema.sql`, `002_views.sql`, `003_functions.sql`) do **not** create or modify PostgreSQL roles. Grants are applied separately via the parameterized script [`db/deploy/grants_existing_db.sql`](../db/deploy/grants_existing_db.sql).
- **Clean removal:** Uninstalling removes only the `inventory` schema without touching anything else in the database.

> **Pre-built images & archives:** Pushing to `main` automatically publishes multi-arch (`linux/amd64`, `linux/arm64`) images to GHCR (`ghcr.io/<owner>/inventory-manager-mcp:latest` and `ghcr.io/<owner>/inventory-manager-pwa:latest`) plus the rolling `latest` GitHub Release containing `inventory-db-sql.tar.gz`, `inventory-pwa-dist.tar.gz`, `inventory-manager-plugin.tar.gz`, static `inventory-mcp` binaries, and `SHA256SUMS.txt`. You can skip local Docker builds if pulling from GHCR.

---

## Step 1: Deploy Schema to Your Existing PostgreSQL Database

### Prerequisites

- PostgreSQL **14+** (tested on PostgreSQL 16).
- `pg_trgm` extension enabled (used for fuzzy part-code search such as `MCP23027` -> `MCP23017-E/SP`).
  Check with:
  ```sql
  \dx pg_trgm
  ```
  If missing and your deploying user lacks extension privileges, ask a superuser to run:
  ```sql
  CREATE EXTENSION IF NOT EXISTS pg_trgm; -- in public or extensions schema
  ```
  All inventory functions set `search_path = inventory, public, extensions`, so `pg_trgm` works in either `public` or `extensions`.

### Apply Schema, Views, and RPCs

Run **only** the core files (skip `000_roles.sql` and `004_grants.sql`, which are for standalone Docker Compose):

```bash
export DATABASE_URL="postgres://admin_user:PASSWORD@db.internal:5432/your_shared_db"

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/init/001_schema.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/init/002_views.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/init/003_functions.sql
```

The database starts completely empty with no preset categories or sample rows; the MCP agent creates and evolves categories and locations organically as items are added.

### Grant Permissions to Your Existing PostgREST Role(s)

Use [`db/deploy/grants_existing_db.sql`](../db/deploy/grants_existing_db.sql) to grant privileges **strictly on schema `inventory`** and notify PostgREST to reload its schema cache:

```bash
# Single read/write PostgREST role
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 \
  -v pgrst_role=your_pgrst_role \
  -f db/deploy/grants_existing_db.sql

# Optionally also grant membership to your authenticator role
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 \
  -v pgrst_role=inventory_rw \
  -v authenticator_role=authenticator \
  -f db/deploy/grants_existing_db.sql
```

> **Using read-only anon + authenticated JWT write roles?**
> See the commented block in `db/deploy/grants_existing_db.sql` for granting `SELECT` + read-only RPCs (`search_parts_ranked`, `check_build_availability`) to `web_anon` and full read/write + RPCs to your authenticated JWT role (e.g. `inventory_rw`).

> **Note:** On shared databases, ensure your deploying user and your PostgREST role have `USAGE` on whichever schema hosts `pg_trgm` (`public` or `extensions`).

---

## Step 2: Expose via PostgREST

Choose whichever option best matches your existing stack.

### Option A — Reuse Your Existing Shared PostgREST (Multi-Schema)

1. Append `inventory` to `PGRST_DB_SCHEMAS` in your existing PostgREST configuration:
   ```env
   PGRST_DB_SCHEMAS=existing_app, inventory
   PGRST_DB_EXTRA_SEARCH_PATH=public, extensions
   ```
2. Reload PostgREST config/schema:
   - If you changed `PGRST_DB_SCHEMAS`, restart/redeploy the PostgREST task on Nomad so it picks up the new env var.
   - For subsequent SQL view/function updates, simply run:
     ```sql
     NOTIFY pgrst, 'reload schema';
     ```
3. Clients select the schema with HTTP profile headers (built into both the PWA and MCP server!):
   - Reads (`GET`): `Accept-Profile: inventory`
   - Writes & RPCs (`POST`/`PATCH`/`DELETE`): `Content-Profile: inventory` **and** `Accept-Profile: inventory`

### Option B — Deploy a Dedicated PostgREST Task on Nomad

If you want isolated JWT secrets, pool sizing, or no profile headers, run [`deploy/nomad/inventory-postgrest.nomad.hcl`](../deploy/nomad/inventory-postgrest.nomad.hcl) pointing at your existing database:

```bash
nomad var put nomad/jobs/inventory-postgrest \
  db_uri="postgres://authenticator:PASSWORD@db.internal:5432/your_shared_db" \
  jwt_secret="REPLACE_WITH_32_PLUS_CHAR_SECRET"

nomad job run deploy/nomad/inventory-postgrest.nomad.hcl
```

### Authentication / JWT Notes

- Set `PGRST_JWT_SECRET` on PostgREST (at least 32 characters).
- Mint a JWT containing `{"role": "inventory_rw"}` signed with HS256 using that secret.
- Configure the token in:
  - **PWA:** **Settings → Bearer JWT Token**
  - **MCP / Antigravity plugin:** `INVENTORY_API_TOKEN` environment variable

---

## Step 3: Deploy the PWA Frontend on Nomad

### Option 1 — Containerized PWA with Nginx Reverse Proxy (Recommended)

1. Build and push the image:
   ```bash
   docker build -t ghcr.io/your-org/inventory-manager-pwa:latest ./pwa
   docker push ghcr.io/your-org/inventory-manager-pwa:latest
   ```
   *(Optionally pass build-time defaults via Vite env vars if not using Settings UI — see Option 2.)*
2. Edit [`deploy/nomad/inventory-pwa.nomad.hcl`](../deploy/nomad/inventory-pwa.nomad.hcl):
   - Set `image` to your pushed image.
   - Set `POSTGREST_UPSTREAM` to your PostgREST URL (e.g. `http://postgrest.service.consul:3000` or an HTTPS internal endpoint; Nginx substitutes this at container startup via `NGINX_ENVSUBST_FILTER`).
   - Uncomment the Traefik tags (or your ingress config) if you expose it through Consul + Traefik.
3. Deploy:
   ```bash
   nomad job run deploy/nomad/inventory-pwa.nomad.hcl
   ```
4. If using **Option A (shared multi-schema PostgREST)**, open the PWA **Settings** page once per browser/device and set:
   - **PostgREST Base URL:** `/api` (default — proxied through Nginx)
   - **PostgREST Schema / Profile:** `inventory`
   - **Bearer JWT Token:** *(optional, if JWT auth is enabled)*
   Click **Save & Test Connection**.

### Option 2 — Build Static Assets for an Existing Reverse Proxy

You can also pre-bake the PostgREST URL and schema profile at build time and serve `pwa/dist/` from any static host:

```bash
cd pwa
VITE_POSTGREST_URL=https://api.example.com \
VITE_POSTGREST_SCHEMA=inventory \
npm run build
```

Make sure your host serves `/index.html` as the SPA fallback and disables caching on `/sw.js`, `/registerSW.js`, and `/manifest.webmanifest`.

---

## Step 4: Deploy the Single-Binary Go MCP Server on Nomad

The MCP server (`mcp/`) compiles to a single static Go binary in a `FROM scratch` container (~10 MB) and serves **Streamable HTTP** at `/mcp` with an unauthenticated `/healthz` check and optional Bearer token auth (`MCP_AUTH_TOKEN`).

1. Build and push the image:
   ```bash
   docker build -t ghcr.io/your-org/inventory-manager-mcp:latest ./mcp
   docker push ghcr.io/your-org/inventory-manager-mcp:latest
   ```
2. Store configuration in Nomad Variables:
   ```bash
   nomad var put nomad/jobs/inventory-mcp \
     api_url="http://postgrest.service.consul:3000" \
     api_schema="inventory" \
     api_token="<postgrest-jwt-if-enabled>" \
     mcp_auth_token="$(openssl rand -hex 32)"
   ```
   *(Leave `api_schema` empty for Option B dedicated PostgREST; leave `mcp_auth_token` empty only if the endpoint is strictly private to your LAN/VPN.)*
3. Deploy [`deploy/nomad/inventory-mcp.nomad.hcl`](../deploy/nomad/inventory-mcp.nomad.hcl):
   ```bash
   nomad job run deploy/nomad/inventory-mcp.nomad.hcl
   ```

*(Alternatively, keep PostgREST internal-only on Nomad and expose only `inventory-mcp` and `inventory-pwa` through your ingress.)*

---

## Step 5: Connect the Antigravity Plugin

The plugin uses Antigravity MCP `variables` (`INVENTORY_MCP_URL` and `MCP_AUTH_TOKEN`), so you can install the unmodified bundle (from the repo or the rolling `inventory-manager-plugin.tar.gz` release asset) and configure your endpoint in the UI — values are stored separately from the plugin directory and survive updates:

```bash
# Install unmodified plugin (either command)
agy plugin install ./plugin/inventory-manager
# or:
./scripts/install-plugin.sh
```

Then open **Plugins** in Antigravity (or `/plugin` in CLI), fill in:
- **`INVENTORY_MCP_URL`**: `https://inventory-mcp.example.com/mcp`
- **`MCP_AUTH_TOKEN`**: `<same-mcp-auth-token>` *(ignored if server auth is disabled)*

and enable the plugin.

*(Alternatively, pre-bake explicit values with `INVENTORY_MCP_URL=... MCP_AUTH_TOKEN=... ./scripts/install-plugin.sh`, or use optional local stdio mode with `MCP_MODE=local`.)*

---

## Verification

### Check PostgREST directly

```bash
# Option A (add Accept-Profile header; omit for Option B single-schema PostgREST)
curl -fsS -H "Accept-Profile: inventory" \
  "https://postgrest.example.com/v_part_stock_summary?limit=5"

# Verify RPC works (with Content-Profile on POST)
curl -fsS -X POST \
  -H "Accept-Profile: inventory" \
  -H "Content-Profile: inventory" \
  -H "Content-Type: application/json" \
  -d '{"p_query":"MCP23027","p_limit":3}' \
  "https://postgrest.example.com/rpc/search_parts_ranked"
```

### Run the Rollback-Safe SQL Test Suite

The SQL test suite is fully self-contained (it creates its own temporary `T-*` fixtures and rolls everything back at the end), so it can run safely against an empty or populated database:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 < db/tests/test_db.sql
```

*(Every test runs inside `BEGIN; ... ROLLBACK;`.)*

---

## Upgrades & Clean Uninstall

### Applying Future Schema Updates (Zero-Data-Loss Migrations)

To upgrade an existing v1 `inventory` schema with **category parameters & part parameter values** without losing any existing rows (categories, parts, `parts.attributes`, stock, BOMs, replacements, or orders):

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 \
  -v pgrst_role=your_pgrst_role \
  -f db/migrations/002_parameters.sql

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 \
  -v pgrst_role=your_pgrst_role \
  -f db/migrations/003_part_images.sql
```

The migration is transactional and fully idempotent (`CREATE TABLE IF NOT EXISTS`, `CREATE OR REPLACE VIEW` appending new columns at the end only), grants access to the new tables/views/function on `pgrst_role` when supplied, and emits `NOTIFY pgrst, 'reload schema';`. Moving a part to a different category also preserves its existing `part_parameters` rows (`is_orphaned = true` in `v_part_effective_parameters`).

For general view/function updates:
1. Apply updated `002_views.sql` and/or `003_functions.sql` (views use `CREATE OR REPLACE`).
2. Re-run `db/deploy/grants_existing_db.sql` if new tables/functions were added (it ends with `NOTIFY pgrst, 'reload schema';`).

### Clean Uninstall (Touches Only `inventory`)

```sql
DROP SCHEMA IF EXISTS inventory CASCADE;
NOTIFY pgrst, 'reload schema';
```

Remove `"inventory"` from `PGRST_DB_SCHEMAS` (or stop the `inventory-postgrest` Nomad job) and stop `inventory-pwa`.
