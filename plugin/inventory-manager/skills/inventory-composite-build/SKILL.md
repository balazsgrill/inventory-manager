---
name: inventory-composite-build
description: Author composite part BOMs, check build readiness with replacement awareness, and record atomic builds (e.g. "I built one V4 relay board") using inventory-manager MCP tools.
---

# Composite Assembly Build Workflow

Use this skill when the user says they built/assembled a composite product (e.g. *"I built one V4 relay board"*), wants to check how many units can be built, or wants to define/update a BOM.

## Procedure

1. **Locate the composite part:** Call `search_parts` and `get_part` to inspect its current BOM, stock locations, and registered replacements.
2. **Check readiness:** Call `check_build_readiness` with `allow_replacements: true`. Report `max_buildable_direct`, `max_buildable_with_replacements`, and any component shortages.
3. **Preview the build plan:** Call `build_composite_part` with `dry_run: true`.
   - Inspect `used_replacements` and `consumption_plan`.
   - If the target location is ambiguous (0 or >1 locations currently stock the composite part), check `list_locations` or ask the user.
   - If replacements will be substituted, clearly list which substitute will be used and how many, and ask for confirmation before committing if the user didn't already approve substitutions.
4. **Commit atomically:** Call `build_composite_part` with `dry_run: false` and a helpful `notes` string.
5. **Report the outcome:** Summarize:
   - Quantity built & new finished stock at the target location
   - Components consumed (and from which locations)
   - Any replacements substituted
   - Any `low_stock_warnings` triggered by the build

## Authoring / Updating BOMs

Use `set_bom` with component part codes and quantities per unit. The database automatically marks the parent as composite and blocks cyclic dependencies.

## Sample Prompts

- `"I built one V4 relay board"`
- `"How many V4 relay boards can I build right now with and without replacements?"`
- `"Dry-run building 2 V4 relay boards and show me which relays would be consumed"`
