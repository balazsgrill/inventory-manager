# Generic Inventory Management System

A simple, generic, self-hosted inventory management system built on **PostgreSQL 16** + **PostgREST v12**, with two first-class clients:

1. **Human PWA Frontend** (`pwa/`): Installable, responsive React + TypeScript + Tailwind CSS Progressive Web App served over nginx with PostgREST API proxying.
2. **AI Agent MCP Server & Antigravity Plugin** (`mcp/`, `plugin/inventory-manager/`): Single static Go binary (`scratch` container) speaking **Streamable HTTP** (`/mcp` + `/healthz`, optional Bearer auth) for zero-hassle Nomad/Docker deployment, with `-transport stdio` available for optional local use. Exposes 26 tools, 4 workflow prompts, `inventory://overview` resource, 4 skills, and always-on rules.

```
┌──────────────────┐     ┌───────────────────────────┐
│   Human (PWA)    │     │     AI Agent (AGY)        │
│ React + Vite PWA │     │ Streamable HTTP /mcp      │
└────────┬─────────┘     └─────────────┬─────────────┘
         │ /api (nginx proxy)          │ HTTP (optional Bearer)
         │               ┌─────────────▼─────────────┐
         │               │   inventory-mcp (Go)      │
         │               │   port 8090 (scratch)     │
         │               └─────────────┬─────────────┘
         └─────────────┬───────────────┘
                       ▼
           ┌───────────────────────┐
           │   PostgREST v12.2.3   │
           │     (port 3000)       │
           └───────────┬───────────┘
                       ▼
           ┌───────────────────────┐
           │    PostgreSQL 16      │
           │  schema: inventory    │
           │  views + atomic RPCs  │
           └───────────────────────┘
```

## Features

- **Parts catalog** with unique code, name, description, unit, min-stock threshold, tags, flexible JSONB attributes, and hierarchical categorization.
- **Category-defined parameters** inherited down the category hierarchy (`text`, `number`, `boolean`, `enum`, units, choices, required flag) with validated, typed values on parts (preserved even if a part is moved to another category).
- **Composite parts & BOMs** with cycle detection, direct & replacement-aware readiness checks, dry-run previews, and atomic consumption + production (no double-allocation of shared parts/replacements).
- **Replacements / substitutes** supporting both bidirectional and one-way rules, priorities, and live effective-stock rollups.
- **Hierarchical locations & stock** (warehouse -> room -> shelf -> box -> bin) with subtree stock queries (`ancestor_ids`) and an append-only `stock_movements` audit log.
- **Optional suppliers, external links & supply orders** with datasheet/vendor URLs, SKUs, pricing, MOQ, lead times, and partial/full receiving straight into stock.
- **Fuzzy typo detection** via PostgreSQL `pg_trgm` (`search_parts_ranked`) so agents catch near-matches like `MCP23027` vs `MCP23017-E/SP`.

## Quick Start

```bash
cp .env.example .env   # optional: customize ports/passwords
docker compose up -d --build
```

- **PWA Frontend:** http://localhost:8080
- **MCP Streamable HTTP:** http://localhost:8090/mcp (health: `/healthz`)
- **PostgREST API:** http://localhost:3000 (OpenAPI spec at root)
- **PostgreSQL:** `localhost:5432` (db: `inventory`, user: `inventory_admin`)

The database initializes cleanly **empty** with the schema, views, and RPCs — no sample data or fixed taxonomy is seeded. As you add items through the PWA or via natural-language agent instructions, the MCP agent creates and evolves categories, locations, tags, and attributes organically.

## Pre-Built Images & Rolling `latest` Release

Every push to `main` runs GitHub Actions CI ([ci.yml](.github/workflows/ci.yml)) and updates the rolling `latest` release ([release-latest.yml](.github/workflows/release-latest.yml)):

- **Multi-arch GHCR images** (`linux/amd64`, `linux/arm64`):
  - `ghcr.io/<owner>/inventory-manager-mcp:latest` (and `:sha-<short7>`)
  - `ghcr.io/<owner>/inventory-manager-pwa:latest` (and `:sha-<short7>`)
- **Rolling GitHub Release `latest` assets:** static Go `inventory-mcp` binaries (`linux`/`darwin`/`windows`), `inventory-pwa-dist.tar.gz`, `inventory-manager-plugin.tar.gz`, `inventory-db-sql.tar.gz`, and `SHA256SUMS.txt`.

Versioned git tags (`v*`) also publish dedicated releases and matching container tags.

## Deploying on an Existing PostgreSQL + PostgREST + Nomad Stack

Inventory Manager is designed to share an existing PostgreSQL database cleanly: all tables, views, and RPCs live strictly inside the `inventory` schema, role creation is isolated from core SQL scripts, and both the PWA and MCP server support multi-schema PostgREST profile headers (`Accept-Profile` / `Content-Profile`).

See **[docs/DEPLOY_EXISTING_STACK.md](docs/DEPLOY_EXISTING_STACK.md)** for the full step-by-step guide covering:
- Applying `001_schema.sql`, `002_views.sql`, and `003_functions.sql` to a shared database
- Parameterized schema-scoped grants via [db/deploy/grants_existing_db.sql](db/deploy/grants_existing_db.sql) (single-role or split read-only anon + JWT read/write)
- Reusing a shared multi-schema PostgREST (`INVENTORY_API_SCHEMA=inventory`) **or** running a dedicated PostgREST Nomad job ([deploy/nomad/inventory-postgrest.nomad.hcl](deploy/nomad/inventory-postgrest.nomad.hcl))
- Deploying the single-binary Go MCP server on Nomad ([deploy/nomad/inventory-mcp.nomad.hcl](deploy/nomad/inventory-mcp.nomad.hcl))
- Deploying the PWA with configurable `POSTGREST_UPSTREAM` on Nomad ([deploy/nomad/inventory-pwa.nomad.hcl](deploy/nomad/inventory-pwa.nomad.hcl))
- Connecting the Antigravity plugin via Streamable HTTP (`INVENTORY_MCP_URL`, optional `MCP_AUTH_TOKEN`)

## Installing the Antigravity Plugin

The plugin uses Antigravity MCP `variables` (`INVENTORY_MCP_URL`, `MCP_AUTH_TOKEN`), so you install it unmodified and enter your endpoint URL/token in the Antigravity **Plugins** UI (or `/plugin`) — your settings persist across plugin updates:

```bash
# Default: install with configurable INVENTORY_MCP_URL & MCP_AUTH_TOKEN prompts
agy plugin install ./plugin/inventory-manager
# (or: ./scripts/install-plugin.sh)

# Optional: pre-bake an explicit URL & token into the installed mcp_config.json
INVENTORY_MCP_URL=https://inventory-mcp.example.com/mcp MCP_AUTH_TOKEN="<token>" ./scripts/install-plugin.sh

# Optional local stdio mode (compiles single Go binary mcp/bin/inventory-mcp):
MCP_MODE=local INVENTORY_API_URL=http://localhost:3000 ./scripts/install-plugin.sh
```

### Example Prompts

- *"Check what 5V relays, NPN transistors, and 10k resistors we have in stock before I finalize this schematic"*
- *"I bought 10pcs of MCP23027, and put them in the box A1"*
- *"I built one V4 relay board"*
- *"How many V4 relay boards can we build right now with and without replacements?"*
- *"Receive 10x SRD-05VDC-SL-C from order PO-2026-001 into Box B2"*

## Running Verification Tests

```bash
# 1. SQL schema, cycle prevention, replacement & build RPC tests (runs in ROLLBACK tx)
docker compose exec -T db psql -U inventory_admin -d inventory -v ON_ERROR_STOP=1 < db/tests/test_db.sql

# 2. Go MCP server vet, single-binary build & live Streamable HTTP integration tests
cd mcp && go vet ./... && go build -o bin/inventory-mcp ./cmd/inventory-mcp && \
  INVENTORY_API_URL=http://localhost:3000 INVENTORY_API_SCHEMA=inventory go test -v ./...

# 3. PWA typecheck & production build
cd pwa && npm install && npm run typecheck && npm run build
```

## Repository Structure

```text
inventory-manager/
├── docker-compose.yml        # PostgreSQL 16 + PostgREST v12 + PWA (nginx)
├── .env.example
├── db/
│   ├── init/
│   │   ├── 000_roles.sql     # Local Docker Compose roles only
│   │   ├── 001_schema.sql    # Tables, indexes, cycle-prevention triggers
│   │   ├── 002_views.sql     # Recursive trees, replacement expansion, summaries
│   │   ├── 003_functions.sql # Transactional RPCs
│   │   └── 004_grants.sql    # Local Docker Compose grants only
│   ├── deploy/
│   │   └── grants_existing_db.sql # Parameterized grants for shared PostgreSQL
│   ├── migrations/
│   │   └── 002_parameters.sql     # Idempotent zero-data-loss upgrade for existing DBs
│   └── tests/test_db.sql     # Self-contained rollback SQL test suite
├── mcp/                      # Single-binary Go MCP server (go-sdk, Streamable HTTP + stdio)
│   ├── Dockerfile            # Multi-stage -> FROM scratch image
│   ├── go.mod
│   ├── cmd/inventory-mcp/    # Dual-transport CLI entrypoint (http default, stdio optional)
│   └── internal/
│       ├── client/           # PostgREST HTTP client & fuzzy/hierarchy resolvers
│       └── server/           # 26 tools, 4 prompts, resource, auth middleware, tests
├── deploy/nomad/             # Nomad service job templates (pwa, mcp, optional postgrest)
├── pwa/                      # Vite + React + TypeScript + Tailwind v4 PWA
│   ├── Dockerfile & nginx.conf
│   └── src/
│       ├── lib/postgrest.ts
│       ├── components/
│       └── pages/
├── plugin/inventory-manager/ # Antigravity plugin (plugin.json, skills, rules, logo)
└── scripts/install-plugin.sh
```

> **Security Note:** The default local configuration runs PostgREST with an anonymous role (`inventory_anon`) for zero-friction local development. Before exposing this service on a shared network, configure `PGRST_JWT_SECRET`, tighten grants, and set a Bearer token in the PWA **Settings** page and MCP `INVENTORY_API_TOKEN`.

## License

This project is licensed under the MIT License — see [LICENSE](LICENSE) for details.
