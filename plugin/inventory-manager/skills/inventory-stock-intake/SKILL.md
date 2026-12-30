---
name: inventory-stock-intake
description: Process natural-language stock purchases, restocks, moves, and recounts using inventory-manager MCP tools (checks for typos/fuzzy matches, categorizes new parts, resolves or creates locations, and updates stock atomically).
---

# Stock Intake & Adjustment Workflow

Use this skill when the user reports buying, receiving, finding, moving, using, or recounting parts in plain English (for example: *"I bought 10pcs of MCP23027, and put them in the box A1"*).

## Procedure

1. **Parse the instruction:** Extract part code/name, quantity, unit (default `pcs`), action (`receive` / `consume` / `move` / `adjust`), and location(s).
2. **Search exact and fuzzy matches:**
   - Call `search_parts` with the extracted code/name.
   - Watch carefully for close fuzzy matches (e.g. `MCP23027` vs `MCP23017-E/SP` with high `match_score`).
   - If no exact match exists **and** a high-similarity candidate is returned, **pause and confirm with the user** whether they meant the existing part or want to create a brand-new part record.
3. **Resolve location(s):**
   - Call `list_locations` to match colloquial names like `"the box A1"` -> `A1` (`Box A1`).
   - If the location does not exist yet, ask or create it cleanly with `upsert_location` under the appropriate parent (e.g. `SHELF-A`).
4. **Create & categorize new parts organically (when confirmed distinct):**
   - Call `list_categories` first to reuse existing categories when they fit.
   - Call `upsert_part` with clean `code`, `name`, `unit`, `description`, `tags`, `attributes`, and a hierarchical `category` path (e.g. `"Electronics / ICs / GPIO Expanders"`). Missing category levels are created automatically (`create_category_if_missing` defaults to `true`), so the taxonomy grows cleanly as items are added.
   - If the category has parameter definitions (`list_category_parameters`) or the user mentions technical specs (e.g. resistance, voltage, package, mount type), populate them via `set_part_parameters` (using `upsert_category_parameter` for reusable typed definitions).
   - Use `categorize_part` later to refine, move, or split categories as the catalog expands.
5. **Apply stock update atomically:**
   - Call `receive_stock`, `consume_stock`, `move_stock`, or `adjust_stock` with a concise human-readable `reason`.
6. **Summarize clearly:** Report the resolved part code, category, location path, previous quantity, delta, and new balance.

## Sample Prompts

- `"I bought 10pcs of MCP23027, and put them in the box A1"`
- `"Move 4 units of SRD-05VDC-SL-C from B2 to A2"`
- `"I counted Box B1 and there are actually 115 of RES-10K-0603 left"`
