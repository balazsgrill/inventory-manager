import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { InventoryClient, runTool } from "../client.js";

export function registerSupplyTools(server: McpServer, client: InventoryClient) {
  server.tool(
    "list_suppliers",
    "List all configured suppliers.",
    {},
    async () =>
      runTool(async () => {
        const suppliers = await client.get<unknown[]>("suppliers", { order: "name.asc" });
        return { count: suppliers.length, suppliers };
      })
  );

  server.tool(
    "upsert_supplier",
    "Create or update a supplier matched by code.",
    {
      code: z.string().min(1).describe("Short unique code (e.g. 'DIGIKEY', 'LCSC')."),
      name: z.string().min(1),
      website_url: z.string().optional().default(""),
      contact_email: z.string().optional().default(""),
      notes: z.string().optional().default(""),
    },
    async ({ code, name, website_url, contact_email, notes }) =>
      runTool(async () => {
        const existing = await client.get<Array<{ id: string }>>("suppliers", {
          code: `ilike.${code.trim()}`,
          limit: "1",
        });
        const body = {
          code: code.trim().toUpperCase(),
          name: name.trim(),
          website_url: website_url ?? "",
          contact_email: contact_email ?? "",
          notes: notes ?? "",
        };
        if (existing[0]) {
          const updated = await client.patch<unknown[]>("suppliers", { id: `eq.${existing[0].id}` }, body);
          return { action: "updated", supplier: updated[0] };
        }
        const created = await client.post<unknown[]>("suppliers", body);
        return { action: "created", supplier: created[0] };
      })
  );

  server.tool(
    "list_supply_orders",
    "List supply orders with their supplier and line items.",
    {
      status: z.enum(["draft", "ordered", "partially_received", "received", "cancelled"]).optional(),
    },
    async ({ status }) =>
      runTool(async () => {
        const params: Record<string, string | undefined> = {
          select: "*,suppliers(id,code,name),supply_order_items(*,parts(id,code,name,unit),locations(id,code,name))",
          order: "created_at.desc",
        };
        if (status) {
          params.status = `eq.${status}`;
        }
        const orders = await client.get<unknown[]>("supply_orders", params);
        return { count: orders.length, orders };
      })
  );

  server.tool(
    "create_supply_order",
    "Create a supply order with one or more line items.",
    {
      order_number: z.string().min(1),
      supplier: z.string().optional().describe("Supplier UUID, code, or name."),
      status: z.enum(["draft", "ordered"]).default("ordered"),
      order_date: z.string().optional().describe("ISO date YYYY-MM-DD."),
      expected_date: z.string().optional().describe("ISO date YYYY-MM-DD."),
      external_url: z.string().optional().default(""),
      currency: z.string().default("USD"),
      total_cost: z.number().min(0).optional(),
      notes: z.string().optional().default(""),
      items: z
        .array(
          z.object({
            part: z.string().describe("Part UUID, code, or name."),
            quantity_ordered: z.number().positive(),
            unit_price: z.number().min(0).optional(),
            supplier_sku: z.string().optional().default(""),
            target_location: z.string().optional().describe("Default receiving location UUID, code, or name."),
            notes: z.string().optional().default(""),
          })
        )
        .min(1),
    },
    async (args) =>
      runTool(async () => {
        let supplierId: string | null = null;
        if (args.supplier) {
          const s = await client.resolveSupplier(args.supplier);
          supplierId = s.id;
        }

        const resolvedItems = [];
        let computedTotal = 0;
        let hasAnyPrice = false;
        for (const item of args.items) {
          const p = await client.resolvePart(item.part);
          let locId: string | null = null;
          if (item.target_location) {
            const l = await client.resolveLocation(item.target_location);
            locId = l.id;
          }
          if (item.unit_price !== undefined) {
            computedTotal += item.unit_price * item.quantity_ordered;
            hasAnyPrice = true;
          }
          resolvedItems.push({
            part_id: p.id,
            supplier_sku: item.supplier_sku ?? "",
            quantity_ordered: item.quantity_ordered,
            quantity_received: 0,
            unit_price: item.unit_price ?? null,
            target_location_id: locId,
            notes: item.notes ?? "",
          });
        }

        const createdOrders = await client.post<Array<{ id: string }>>("supply_orders", {
          order_number: args.order_number.trim(),
          supplier_id: supplierId,
          status: args.status,
          order_date: args.order_date ?? new Date().toISOString().slice(0, 10),
          expected_date: args.expected_date ?? null,
          external_url: args.external_url ?? "",
          currency: args.currency,
          total_cost: args.total_cost ?? (hasAnyPrice ? Number(computedTotal.toFixed(4)) : null),
          notes: args.notes ?? "",
        });

        const order = createdOrders[0];
        const itemsWithOrder = resolvedItems.map((i) => ({ ...i, order_id: order.id }));
        const createdItems = await client.post<unknown[]>("supply_order_items", itemsWithOrder);

        return { order, items: createdItems };
      })
  );

  server.tool(
    "receive_supply_order_item",
    "Receive a partial or full quantity for a supply order line item into stock and update order status atomically.",
    {
      order_item_id: z.string().uuid().describe("UUID of the supply_order_items row."),
      quantity: z.number().positive(),
      location: z.string().optional().describe("Optional override receiving location UUID, code, or name."),
      notes: z.string().optional().default(""),
      performed_by: z.string().optional(),
    },
    async ({ order_item_id, quantity, location, notes, performed_by }) =>
      runTool(async () => {
        let locId: string | null = null;
        if (location) {
          const l = await client.resolveLocation(location);
          locId = l.id;
        }
        return client.rpc("receive_supply_order_item", {
          p_order_item_id: order_item_id,
          p_quantity: quantity,
          p_location_id: locId,
          p_notes: notes ?? "",
          p_performed_by: performed_by ?? client.defaultActor,
        });
      })
  );
}
