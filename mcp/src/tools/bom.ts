import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { InventoryClient, runTool } from "../client.js";

export function registerBomTools(server: McpServer, client: InventoryClient) {
  server.tool(
    "set_bom",
    "Define or update the bill of materials (BOM) for a composite part. Automatically marks the parent part as composite and prevents cyclic BOMs.",
    {
      composite_part: z.string().describe("Composite/assembly part UUID, code, or name."),
      items: z
        .array(
          z.object({
            component_part: z.string().describe("Component part UUID, code, or name."),
            quantity: z.number().positive().describe("Quantity required per 1 unit of composite part."),
            reference_designators: z.string().optional().default(""),
            allow_replacements: z.boolean().optional().default(true),
            notes: z.string().optional().default(""),
          })
        )
        .min(1),
      replace_existing: z.boolean().default(true).describe("If true, removes existing BOM items not in the provided list."),
    },
    async ({ composite_part, items, replace_existing }) =>
      runTool(async () => {
        const parent = await client.resolvePart(composite_part);
        const resolvedItems = [];
        for (const item of items) {
          const comp = await client.resolvePart(item.component_part);
          resolvedItems.push({
            parent_part_id: parent.id,
            component_part_id: comp.id,
            quantity: item.quantity,
            reference_designators: item.reference_designators ?? "",
            allow_replacements: item.allow_replacements ?? true,
            notes: item.notes ?? "",
          });
        }

        if (replace_existing) {
          await client.delete("bom_items", { parent_part_id: `eq.${parent.id}` });
          const inserted = await client.post<unknown[]>("bom_items", resolvedItems);
          return { composite_part: parent.code, action: "replaced", count: inserted.length, items: inserted };
        }

        const results = [];
        for (const row of resolvedItems) {
          const existing = await client.get<Array<{ id: string }>>("bom_items", {
            parent_part_id: `eq.${row.parent_part_id}`,
            component_part_id: `eq.${row.component_part_id}`,
            limit: "1",
          });
          if (existing[0]) {
            const upd = await client.patch<unknown[]>("bom_items", { id: `eq.${existing[0].id}` }, row);
            results.push(upd[0]);
          } else {
            const ins = await client.post<unknown[]>("bom_items", row);
            results.push(ins[0]);
          }
        }
        return { composite_part: parent.code, action: "merged", count: results.length, items: results };
      })
  );

  server.tool(
    "check_build_readiness",
    "Check whether a composite part can be built in the requested quantity, showing direct stock, eligible replacements, shortages, and maximum buildable counts.",
    {
      composite_part: z.string().describe("Composite part UUID, code, or name (e.g. 'V4-RELAY-BOARD')."),
      quantity: z.number().positive().default(1),
      allow_replacements: z.boolean().default(true),
    },
    async ({ composite_part, quantity, allow_replacements }) =>
      runTool(async () => {
        const p = await client.resolvePart(composite_part);
        return client.rpc("check_build_availability", {
          p_composite_part_id: p.id,
          p_quantity: quantity,
          p_allow_replacements: allow_replacements,
        });
      })
  );

  server.tool(
    "build_composite_part",
    "Build one or more units of a composite part by atomically consuming BOM components (using replacements if enabled and needed) and adding finished units to the target location. Supports dry_run preview.",
    {
      composite_part: z.string().describe("Composite part UUID, code, or name."),
      quantity: z.number().positive().default(1),
      target_location: z.string().optional().describe("Destination location for built units. Auto-selected if stocked in exactly one location."),
      source_location: z.string().optional().describe("Optional preferred source location (and descendants) to draw components from first."),
      allow_replacements: z.boolean().default(true),
      notes: z.string().optional().default(""),
      performed_by: z.string().optional(),
      dry_run: z.boolean().default(false).describe("Preview the consumption plan and replacements without modifying stock."),
    },
    async ({ composite_part, quantity, target_location, source_location, allow_replacements, notes, performed_by, dry_run }) =>
      runTool(async () => {
        const p = await client.resolvePart(composite_part);
        let targetLocId: string | null = null;
        if (target_location) {
          const l = await client.resolveLocation(target_location);
          targetLocId = l.id;
        }
        let sourceLocId: string | null = null;
        if (source_location) {
          const l = await client.resolveLocation(source_location);
          sourceLocId = l.id;
        }

        return client.rpc("build_composite_part", {
          p_composite_part_id: p.id,
          p_quantity: quantity,
          p_target_location_id: targetLocId,
          p_allow_replacements: allow_replacements,
          p_source_location_id: sourceLocId,
          p_notes: notes ?? "",
          p_performed_by: performed_by ?? client.defaultActor,
          p_dry_run: dry_run,
        });
      })
  );
}
