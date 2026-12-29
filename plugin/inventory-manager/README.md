# Inventory Manager — Antigravity Plugin

Packages the `inventory-manager` MCP server definition, 4 workflow skills, always-on sourcing/safety rules, and curated sample prompts into a single installable Antigravity plugin.

## Installation

### Remote / Deployed Mode (Default — Recommended)

The plugin declares Antigravity MCP `variables` (`INVENTORY_MCP_URL` and `MCP_AUTH_TOKEN`), so **no hardcoded URL or secrets live in the plugin files**. Your values are stored separately in Antigravity's user config and survive plugin updates.

Install the unmodified plugin via any of:

```bash
# Option 1: Antigravity CLI (from repo checkout or extracted release archive)
agy plugin install ./plugin/inventory-manager

# Option 2: Installer script (copies plugin with configurable variables intact)
./scripts/install-plugin.sh
```

Because `variables` are declared, the plugin installs **disabled** until you open **Plugins** in Antigravity (or `/plugin` in CLI), enter:
- **`INVENTORY_MCP_URL`**: e.g. `https://inventory-mcp.example.com/mcp` or `http://localhost:8090/mcp`
- **`MCP_AUTH_TOKEN`**: matching `MCP_AUTH_TOKEN` on your server *(any value is ignored if server auth is disabled)*

and turn the plugin on.

*(To pre-bake an explicit URL during installation instead of using UI prompts, pass `INVENTORY_MCP_URL=... [MCP_AUTH_TOKEN=...] ./scripts/install-plugin.sh`.)*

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
