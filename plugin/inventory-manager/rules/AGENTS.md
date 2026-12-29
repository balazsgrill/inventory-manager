# Inventory Manager Rules

When working with the `inventory-manager` MCP tools:

- **Check existing stock before proposing new parts:** During any design, schematic, or BOM task, call `check_availability` (or `search_parts`) with `allow_replacements: true` before recommending new parts to buy. Clearly report direct stock, valid replacements, locations, and true shortages.
- **Guard against part-code typos before creating parts:** Always search for exact and fuzzy matches (`search_parts`) before calling `upsert_part` from a natural-language request (for example, `MCP23027` closely matches `MCP23017-E/SP`). When a close fuzzy match exists, pause and flag the possible typo to the user unless they explicitly confirm it is a distinct part.
- **Build and evolve categorization organically:** The database starts empty with no pre-seeded taxonomy. Always check `list_categories` and `list_locations` first; reuse existing entries when they fit, create missing hierarchical category paths on the fly (e.g. `"Electronics / ICs / GPIO Expanders"` via `upsert_part` or `categorize_part`, where `create_category_if_missing` defaults to `true`), and split/reorganize overly broad categories as inventory grows.
- **Always record clear reasons and preview risky builds:** Include a concise, human-readable `reason` on every stock mutation (`receive_stock`, `consume_stock`, `adjust_stock`, `move_stock`). For composite builds (`build_composite_part`), run `dry_run: true` first when replacements might be substituted or when the target location is ambiguous.
