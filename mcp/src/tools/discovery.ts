import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { InventoryClient, PartSummary, runTool } from "../client.js";

export function registerDiscoveryTools(server: McpServer, client: InventoryClient) {
  server.tool(
    "search_parts",
    "Search parts by code, name, description, tag, or attribute using exact and fuzzy trigram matching. Returns direct stock, replacement stock, effective stock, category path, and storage locations.",
    {
      query: z.string().default("").describe("Part code, name, keyword, or tag to search for. Empty returns all parts."),
      category: z.string().optional().describe("Filter by category UUID, slug, name, or path (includes sub-categories)."),
      only_in_stock: z.boolean().default(false).describe("Only return parts with effective stock > 0."),
      limit: z.number().int().min(1).max(200).default(25).describe("Maximum number of results."),
    },
    async ({ query, category, only_in_stock, limit }) =>
      runTool(async () => {
        let categoryId: string | null = null;
        if (category) {
          const cat = await client.resolveCategory(category);
          categoryId = cat.id;
        }
        const results = await client.searchPartsRanked(query, {
          categoryId,
          onlyInStock: only_in_stock,
          limit,
        });
        return { query, count: results.length, parts: results };
      })
  );

  server.tool(
    "get_part",
    "Fetch the complete record for a part: metadata, stock by location, BOM (if composite), used-in assemblies, valid replacements with live stock, supplier/datasheet links, and recent movements.",
    {
      part: z.string().describe("Part UUID, exact code, or exact name."),
    },
    async ({ part }) =>
      runTool(async () => {
        const summary = await client.resolvePart(part);
        const [bom, usedIn, replacements, links, movements] = await Promise.all([
          client.get<unknown[]>("v_bom_items_detail", {
            parent_part_id: `eq.${summary.id}`,
            order: "component_code.asc",
          }),
          client.get<unknown[]>("v_bom_items_detail", {
            component_part_id: `eq.${summary.id}`,
            order: "parent_code.asc",
          }),
          client.get<unknown[]>("v_part_replacements", {
            part_id: `eq.${summary.id}`,
            order: "priority.asc,replacement_code.asc",
          }),
          client.get<unknown[]>("part_links", {
            part_id: `eq.${summary.id}`,
            select: "*,suppliers(id,code,name,website_url)",
            order: "link_type.asc,title.asc",
          }),
          client.get<unknown[]>("v_stock_movements_detail", {
            part_id: `eq.${summary.id}`,
            order: "created_at.desc",
            limit: "20",
          }),
        ]);

        return {
          ...summary,
          bom,
          used_in: usedIn,
          replacements,
          links,
          recent_movements: movements,
        };
      })
  );

  server.tool(
    "check_availability",
    "Batch design-time availability check. Before selecting new parts or ordering, pass required parts/keywords and quantities to see exact matches, fuzzy candidates, valid in-stock replacements, and shortages.",
    {
      items: z
        .array(
          z.object({
            query_or_code: z.string().describe("Exact part code, UUID, name, or search keyword (e.g. '5V relay', '10k resistor', 'MCP23017-E/SP')."),
            quantity: z.number().positive().default(1).describe("Required quantity."),
            allow_replacements: z.boolean().default(true).describe("Include stock from registered replacement parts."),
          })
        )
        .min(1),
    },
    async ({ items }) =>
      runTool(async () => {
        const results = [];
        const shortages = [];

        for (const item of items) {
          const exact = await client.findPartExact(item.query_or_code);
          if (exact) {
            const replacements = item.allow_replacements
              ? await client.get<Array<Record<string, unknown>>>("v_part_replacements", {
                  part_id: `eq.${exact.id}`,
                  order: "priority.asc,replacement_stock.desc",
                })
              : [];
            const available = item.allow_replacements ? exact.effective_stock : exact.direct_stock;
            const shortage = Math.max(0, item.quantity - available);
            const status =
              exact.direct_stock >= item.quantity
                ? "in_stock"
                : available >= item.quantity
                ? "covered_by_replacements"
                : "insufficient";

            if (shortage > 0) {
              shortages.push({
                query_or_code: item.query_or_code,
                matched_code: exact.code,
                required: item.quantity,
                available,
                shortage,
              });
            }

            results.push({
              query_or_code: item.query_or_code,
              match_type: "exact",
              status,
              required: item.quantity,
              available,
              shortage,
              part: exact,
              replacements,
            });
          } else {
            const candidates = await client.searchPartsRanked(item.query_or_code, { limit: 5 });
            const best = candidates[0] as PartSummary | undefined;
            const bestAvail = best
              ? item.allow_replacements
                ? best.effective_stock
                : best.direct_stock
              : 0;
            const hasCoveringCandidate = candidates.some((c) =>
              (item.allow_replacements ? c.effective_stock : c.direct_stock) >= item.quantity
            );

            if (!hasCoveringCandidate) {
              shortages.push({
                query_or_code: item.query_or_code,
                matched_code: null,
                required: item.quantity,
                available: bestAvail,
                shortage: Math.max(0, item.quantity - bestAvail),
              });
            }

            results.push({
              query_or_code: item.query_or_code,
              match_type: candidates.length ? "candidates" : "not_found",
              status: hasCoveringCandidate ? "candidate_available" : "not_in_stock",
              required: item.quantity,
              candidates: candidates.map((c) => ({
                id: c.id,
                code: c.code,
                name: c.name,
                category_path: c.category_path,
                direct_stock: c.direct_stock,
                replacement_stock: c.replacement_stock,
                effective_stock: c.effective_stock,
                locations: c.locations,
                match_score: c.match_score,
              })),
            });
          }
        }

        return {
          all_satisfied_exact: results.every((r) => r.status === "in_stock" || r.status === "covered_by_replacements"),
          shortage_count: shortages.length,
          shortages,
          items: results,
        };
      })
  );

  server.tool(
    "list_categories",
    "List the hierarchical category tree with part counts and full paths.",
    {
      parent: z.string().optional().describe("Optional parent category UUID, slug, or name to list descendants of."),
    },
    async ({ parent }) =>
      runTool(async () => {
        const params: Record<string, string | undefined> = { order: "full_path.asc" };
        if (parent) {
          const pCat = await client.resolveCategory(parent);
          params.ancestor_ids = `cs.{${pCat.id}}`;
        }
        const categories = await client.get<unknown[]>("v_categories_tree", params);
        return { count: categories.length, categories };
      })
  );

  server.tool(
    "list_locations",
    "List the hierarchical storage location tree with direct item counts and quantities.",
    {
      parent: z.string().optional().describe("Optional parent location UUID, code, or name to list descendants of."),
    },
    async ({ parent }) =>
      runTool(async () => {
        const params: Record<string, string | undefined> = { order: "full_path.asc" };
        if (parent) {
          const pLoc = await client.resolveLocation(parent);
          params.ancestor_ids = `cs.{${pLoc.id}}`;
        }
        const locations = await client.get<unknown[]>("v_locations_tree", params);
        return { count: locations.length, locations };
      })
  );

  server.tool(
    "get_location_stock",
    "List all stocked parts at a location. By default includes stock inside all nested sub-locations.",
    {
      location: z.string().describe("Location UUID, code, name, or path (e.g. 'A1', 'Box A1', 'Shelf B')."),
      include_descendants: z.boolean().default(true).describe("Include stock in child/descendant locations."),
    },
    async ({ location, include_descendants }) =>
      runTool(async () => {
        const loc = await client.resolveLocation(location);
        const params: Record<string, string | undefined> = include_descendants
          ? { ancestor_ids: `cs.{${loc.id}}`, order: "location_path.asc,part_code.asc" }
          : { location_id: `eq.${loc.id}`, order: "part_code.asc" };
        const items = await client.get<unknown[]>("v_stock_by_location", params);
        return {
          location: loc,
          include_descendants,
          count: items.length,
          items,
        };
      })
  );

  server.tool(
    "get_low_stock",
    "List all parts whose direct stock is below their configured minimum stock threshold.",
    {
      limit: z.number().int().min(1).max(200).default(50),
    },
    async ({ limit }) =>
      runTool(async () => {
        const parts = await client.get<PartSummary[]>("v_part_stock_summary", {
          is_low_stock: "eq.true",
          order: "direct_stock.asc,code.asc",
          limit: String(limit),
        });
        return { count: parts.length, parts };
      })
  );

  server.tool(
    "get_stock_history",
    "Query the stock movement audit log, optionally filtered by part, location, or movement type.",
    {
      part: z.string().optional().describe("Part UUID, code, or name."),
      location: z.string().optional().describe("Location UUID, code, or name (matches either source or destination)."),
      movement_type: z
        .enum(["receive", "consume", "adjust", "move", "build_consume", "build_produce", "order_receive"])
        .optional(),
      limit: z.number().int().min(1).max(200).default(25),
    },
    async ({ part, location, movement_type, limit }) =>
      runTool(async () => {
        const params: Record<string, string | undefined> = {
          order: "created_at.desc",
          limit: String(limit),
        };
        if (part) {
          const p = await client.resolvePart(part);
          params.part_id = `eq.${p.id}`;
        }
        if (location) {
          const l = await client.resolveLocation(location);
          params.or = `(from_location_id.eq.${l.id},to_location_id.eq.${l.id})`;
        }
        if (movement_type) {
          params.movement_type = `eq.${movement_type}`;
        }
        const movements = await client.get<unknown[]>("v_stock_movements_detail", params);
        return { count: movements.length, movements };
      })
  );
}
