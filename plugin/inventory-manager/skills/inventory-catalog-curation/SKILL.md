---
name: inventory-catalog-curation
description: Curate part categories, tags, structured attributes, replacement links, supplier/datasheet URLs, and supply orders using inventory-manager MCP tools.
---

# Catalog Curation & Supply Orders Workflow

Use this skill when organizing inventory, documenting parts with external links/datasheets, defining part substitutions, or tracking purchase orders.

## Procedure

1. **Organic categorization & metadata:**
   - The catalog starts empty with no rigid preset taxonomy.
   - Call `list_categories` first so you reuse the existing hierarchy where appropriate.
   - Pass hierarchical `'/'`-delimited paths (e.g. `"Electronics / Passives / Resistors"`) to `categorize_part` or `upsert_part` — missing levels are created automatically (`create_category_if_missing: true` by default).
   - Use `upsert_category` and `categorize_part` to reorganize or split broad categories as inventory grows, keeping `merge_tags: true` and `merge_attributes: true` unless explicitly replacing metadata.
2. **Category parameters & part values:**
   - Call `list_category_parameters` to check existing and inherited parameter definitions for a category.
   - Define typed parameters (`text`, `number`, `boolean`, `enum`, optional `unit` and `choices`) with `upsert_category_parameter` — child categories inherit ancestor parameters automatically and can override by `key`.
   - Record or update values on parts with `set_part_parameters` (pass `null` to clear a value, or `auto_define_missing: true` to define new keys on the fly).
3. **Replacements / Substitutes:**
   - Use `manage_replacement` with `action: "add"`.
   - Set `bidirectional: true` **only** when either part is truly interchangeable in both directions. Use `bidirectional: false` for directional upgrades or package-limited substitutes (e.g. SMD vs THT), and explain the caveat in `notes`.
3. **External links & suppliers:**
   - Use `list_suppliers` / `upsert_supplier` for vendors.
   - Attach datasheets, vendor product pages, SKUs, unit prices, MOQ, and lead times with `manage_part_link`.
4. **Supply orders (optional):**
   - Check open orders via `list_supply_orders`.
   - Record new orders with `create_supply_order`.
   - When shipments arrive, call `receive_supply_order_item` (supports partial and full receipts; automatically increments stock and updates order status to `partially_received` or `received`).

## Sample Prompts

- `"Find any uncategorized parts and organize them into the category tree"`
- `"Link OM5V as a one-way replacement for SRD-05VDC-SL-C with priority 20"`
- `"Receive the remaining 20 relays from supply order PO-2026-001 into Box B2"`
