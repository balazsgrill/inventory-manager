---
name: inventory-design-sourcing
description: Check on-hand inventory and valid replacements during hardware or project design before choosing new parts or generating purchase lists.
---

# Design-Time Inventory Sourcing Workflow

Use this skill during any engineering, PCB, schematic, or project design task to prefer parts already in stock before specifying new parts that must be ordered.

## Procedure

1. **Extract requirements:** List every needed component/material (exact part code or functional description such as `"5V SPDT relay"`, `"NPN transistor"`, `"10k 0603 resistor"`) and its required quantity.
2. **Run batch availability check:** Call `check_availability` with `allow_replacements: true`.
3. **Interpret statuses:**
   - `in_stock`: Exact part satisfies quantity directly. Prefer using it and cite its location.
   - `covered_by_replacements`: Direct stock is short, but combined with valid registered substitutes it covers the requirement. Cite the exact replacement rule and notes (e.g. footprint or pinout differences).
   - `candidate_available`: Keyword matched one or more stocked candidates; review specs before selecting.
   - `insufficient` / `not_in_stock`: True shortage — include on the buy list, checking supplier links via `get_part` if available.
4. **Present a concise sourcing table:** Columns: Requirement | Qty Needed | Best Match / Substitute | Direct / Effective Stock | Location(s) | Status.
5. **Follow with recommendations:** Only recommend purchasing true shortages, and note if an open supply order (`list_supply_orders`) already covers them.

## Sample Prompts

- `"Check what 5V relays, NPN transistors, and 10k resistors we have in stock before I finalize this schematic"`
- `"I need 2x MCP23017 and 8x 1N4148 for a new board—do we have them or valid substitutes?"`
