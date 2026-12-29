# Inventory Manager — Antigravity Plugin

Packages the `inventory-manager` MCP server configuration, 4 workflow skills, always-on sourcing/safety rules, and curated sample prompts into a single installable Antigravity plugin.

## Installation

### Remote / Deployed Mode (Default — Recommended)

Point the plugin at your deployed Go `inventory-mcp` Streamable HTTP endpoint (Docker Compose or Nomad):

```bash
INVENTORY_MCP_URL=https://inventory-mcp.example.com/mcp \
MCP_AUTH_TOKEN="<optional-bearer-token>" \
./scripts/install-plugin.sh
```

For local Docker Compose (`http://localhost:8090/mcp`), simply run:

```bash
./scripts/install-plugin.sh
```

### Local Stdio Mode (Optional)

If you prefer running the single Go binary locally without HTTP:

```bash
MCP_MODE=local \
INVENTORY_API_URL=http://localhost:3000 \
INVENTORY_API_SCHEMA=inventory \
./scripts/install-plugin.sh
```

## Included Skills

| Skill | Purpose |
| --- | --- |
| `inventory-stock-intake` | Natural-language buying, restocking, moving, recounting, typo checks, and organic categorization |
| `inventory-composite-build` | BOM authoring, readiness checks, replacement-aware dry-runs, and atomic builds |
| `inventory-design-sourcing` | Check on-hand stock & valid replacements before designing or buying |
| `inventory-catalog-curation` | Categories, tags, attributes, replacement rules, links/suppliers, and supply orders |

## Sample Prompts

1. `"I bought 10pcs of MCP23027, and put them in the box A1"`
2. `"I built one V4 relay board"`
3. `"Check what 5V relays, NPN transistors, and 10k resistors we have in stock before I finalize this schematic"`
4. `"How many V4 relay boards can we build right now with and without replacements?"`
5. `"Receive 10x SRD-05VDC-SL-C from order PO-2026-001 into Box B2"`
6. `"Find any low-stock parts and check if open supply orders cover them"`
