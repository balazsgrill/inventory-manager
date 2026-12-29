# Inventory Manager — Antigravity Plugin

Packages the `inventory-manager` MCP server, 4 workflow skills, always-on sourcing/safety rules, and curated sample prompts into a single installable Antigravity plugin.

## Installation

From the repository root:

```bash
./scripts/install-plugin.sh
```

By default, the script:
1. Builds `mcp/` (`npm run build`).
2. Copies this plugin to `~/.gemini/config/plugins/inventory-manager`.
3. Configures `mcp_config.json` with the absolute `node` binary, `<repo>/mcp/dist/index.js`, and `INVENTORY_API_URL` (default `http://localhost:3000`).

Override target location or API URL via env vars:

```bash
PLUGIN_DEST=/path/to/plugins/inventory-manager INVENTORY_API_URL=http://localhost:3000 ./scripts/install-plugin.sh
```

## Included Skills

| Skill | Purpose |
| --- | --- |
| `inventory-stock-intake` | Natural-language buying, restocking, moving, recounting, typo checks, and categorization |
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
