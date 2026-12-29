import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { InventoryClient, InventoryError, runTool } from "../client.js";

export function registerStockTools(server: McpServer, client: InventoryClient) {
  server.tool(
    "receive_stock",
    "Add newly purchased or found stock of a part into a storage location. Logs a 'receive' movement atomically.",
    {
      part: z.string().describe("Part UUID, exact code, or exact name."),
      location: z.string().describe("Destination location UUID, code, name, or path (e.g. 'A1' or 'Box A1')."),
      quantity: z.number().positive().describe("Quantity received."),
      reason: z.string().default("Stock received").describe("Human-readable reason or note."),
      performed_by: z.string().optional().describe("Actor label (defaults to INVENTORY_ACTOR or 'agent')."),
    },
    async ({ part, location, quantity, reason, performed_by }) =>
      runTool(async () => {
        const p = await client.resolvePart(part);
        const l = await client.resolveLocation(location);
        return client.rpc("adjust_stock", {
          p_part_id: p.id,
          p_location_id: l.id,
          p_delta: quantity,
          p_new_quantity: null,
          p_movement_type: "receive",
          p_reason: reason,
          p_performed_by: performed_by ?? client.defaultActor,
        });
      })
  );

  server.tool(
    "consume_stock",
    "Remove/consume stock of a part from a location. If location is omitted and the part is only stocked in one location, that location is used automatically.",
    {
      part: z.string().describe("Part UUID, exact code, or exact name."),
      location: z.string().optional().describe("Source location UUID, code, or name."),
      quantity: z.number().positive().describe("Quantity consumed."),
      reason: z.string().default("Stock consumed").describe("Human-readable reason or note."),
      performed_by: z.string().optional(),
    },
    async ({ part, location, quantity, reason, performed_by }) =>
      runTool(async () => {
        const p = await client.resolvePart(part);
        let locId: string;
        if (location) {
          const l = await client.resolveLocation(location);
          locId = l.id;
        } else if (p.locations.length === 1) {
          locId = p.locations[0].location_id;
        } else {
          throw new InventoryError(
            `Location is required to consume ${p.code}: currently stocked in ${p.locations.length} locations.`,
            { locations: p.locations }
          );
        }
        return client.rpc("adjust_stock", {
          p_part_id: p.id,
          p_location_id: locId,
          p_delta: -quantity,
          p_new_quantity: null,
          p_movement_type: "consume",
          p_reason: reason,
          p_performed_by: performed_by ?? client.defaultActor,
        });
      })
  );

  server.tool(
    "adjust_stock",
    "Adjust stock at a location by a signed delta OR by setting an exact recounted quantity. Provide exactly one of delta or new_quantity.",
    {
      part: z.string().describe("Part UUID, exact code, or exact name."),
      location: z.string().describe("Location UUID, code, or name."),
      delta: z.number().optional().describe("Signed change to apply (mutually exclusive with new_quantity)."),
      new_quantity: z.number().min(0).optional().describe("Exact recounted quantity (mutually exclusive with delta)."),
      reason: z.string().default("Inventory adjustment").describe("Reason for adjustment."),
      performed_by: z.string().optional(),
    },
    async ({ part, location, delta, new_quantity, reason, performed_by }) =>
      runTool(async () => {
        if ((delta === undefined) === (new_quantity === undefined)) {
          throw new InventoryError("Specify exactly one of delta or new_quantity.");
        }
        const p = await client.resolvePart(part);
        const l = await client.resolveLocation(location);
        return client.rpc("adjust_stock", {
          p_part_id: p.id,
          p_location_id: l.id,
          p_delta: delta ?? null,
          p_new_quantity: new_quantity ?? null,
          p_movement_type: "adjust",
          p_reason: reason,
          p_performed_by: performed_by ?? client.defaultActor,
        });
      })
  );

  server.tool(
    "move_stock",
    "Atomically transfer a quantity of a part from one storage location to another.",
    {
      part: z.string().describe("Part UUID, exact code, or exact name."),
      from_location: z.string().describe("Source location UUID, code, or name."),
      to_location: z.string().describe("Destination location UUID, code, or name."),
      quantity: z.number().positive().describe("Quantity to transfer."),
      reason: z.string().default("Moved stock").describe("Reason for move."),
      performed_by: z.string().optional(),
    },
    async ({ part, from_location, to_location, quantity, reason, performed_by }) =>
      runTool(async () => {
        const p = await client.resolvePart(part);
        const fromLoc = await client.resolveLocation(from_location);
        const toLoc = await client.resolveLocation(to_location);
        return client.rpc("move_stock", {
          p_part_id: p.id,
          p_from_location_id: fromLoc.id,
          p_to_location_id: toLoc.id,
          p_quantity: quantity,
          p_reason: reason,
          p_performed_by: performed_by ?? client.defaultActor,
        });
      })
  );
}
