import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

export function registerPrompts(server: McpServer) {
  server.prompt(
    "intake-stock",
    "Process a natural-language stock purchase/intake instruction (checks for typos/fuzzy matches, categorizes new parts, resolves or creates locations, and receives stock).",
    {
      instruction: z
        .string()
        .describe("Human instruction, e.g. 'I bought 10pcs of MCP23027, and put them in the box A1'"),
    },
    ({ instruction }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Process this inventory intake request carefully:\n\n"${instruction}"\n\nFollow these steps:\n1. Parse the part code/name, quantity, unit, and storage location.\n2. Run search_parts to check exact AND fuzzy matches (watch for typos like MCP23027 vs MCP23017-E/SP!). If a close fuzzy match exists, pause and flag it clearly before silently creating a duplicate — unless the user explicitly confirms it is a distinct part.\n3. Check list_locations to resolve the storage location (or create it cleanly with upsert_location if missing).\n4. Check list_categories so you reuse existing categories when appropriate. For a confirmed new part, create it with upsert_part and assign or create a clean hierarchical category path (e.g. 'Electronics / ICs / GPIO Expanders' — create_category_if_missing defaults to true) plus tags and attributes.\n5. Call receive_stock with a clear human-readable reason and summarize the updated balance, category path, and location path.`,
          },
        },
      ],
    })
  );

  server.prompt(
    "record-build",
    "Record building one or more composite assemblies using BOM deduction and replacement checking.",
    {
      instruction: z.string().describe("Human instruction, e.g. 'I built one V4 relay board'"),
    },
    ({ instruction }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Process this composite build request:\n\n"${instruction}"\n\nFollow these steps:\n1. Search for the composite assembly with search_parts and inspect its BOM via get_part.\n2. Run check_build_readiness and build_composite_part with dry_run=true to verify direct stock, eligible replacements, and target location.\n3. If replacements will be used or any ambiguity exists, report the exact dry-run plan before committing.\n4. Commit with build_composite_part (dry_run=false) and report consumed components, any replacements used, new finished stock, and low-stock warnings.`,
          },
        },
      ],
    })
  );

  server.prompt(
    "design-availability-check",
    "Check what parts and valid replacements are currently on hand before finalizing a design BOM or recommending purchases.",
    {
      requirements: z
        .string()
        .describe("List of needed parts/functions and quantities, e.g. '4x 5V SPDT relay, 4x NPN transistor, 10x 10k resistor'"),
    },
    ({ requirements }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Before selecting new parts to order for this design, check current inventory:\n\n${requirements}\n\nCall check_availability for all required items (with allow_replacements=true). Present a table showing:\n- Requirement & Qty\n- Best In-Stock Match / Replacement\n- Direct vs Effective Stock & Location(s)\n- Status (In Stock / Covered by Replacement / Shortage / Missing)\n\nRecommend reusing available stock or valid replacements first, and list only true shortages as items to purchase.`,
          },
        },
      ],
    })
  );

  server.prompt(
    "categorize-uncategorized",
    "Find uncategorized parts, propose appropriate categories/tags/attributes using the existing hierarchy, and apply updates once confirmed.",
    {},
    () => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: "Inspect inventory with search_parts (empty query) and list_categories. Identify any uncategorized parts, overly broad categories, missing tags, or missing structured attributes. Propose and apply a clean hierarchical category taxonomy — reusing existing categories where they fit and creating/refining new ones organically using upsert_category and categorize_part.",
          },
        },
      ],
    })
  );
}
