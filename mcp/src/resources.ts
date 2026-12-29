import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { InventoryClient, PartSummary } from "./client.js";

export function registerResources(server: McpServer, client: InventoryClient) {
  server.resource(
    "inventory-overview",
    "inventory://overview",
    {
      description: "Live inventory summary: counts, category tree, location tree, low-stock items, and composite parts.",
      mimeType: "application/json",
    },
    async (uri) => {
      const [parts, categories, locations, openOrders] = await Promise.all([
        client.get<PartSummary[]>("v_part_stock_summary", { order: "code.asc" }),
        client.get<unknown[]>("v_categories_tree", { order: "full_path.asc" }),
        client.get<unknown[]>("v_locations_tree", { order: "full_path.asc" }),
        client.get<unknown[]>("supply_orders", {
          status: "in.(draft,ordered,partially_received)",
          select: "id,order_number,status,expected_date",
        }),
      ]);

      const lowStock = parts.filter((p) => p.is_low_stock);
      const composites = parts.filter((p) => p.is_composite);
      const totalUnits = parts.reduce((acc, p) => acc + Number(p.direct_stock || 0), 0);

      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(
              {
                summary: {
                  total_parts: parts.length,
                  total_units_on_hand: totalUnits,
                  low_stock_count: lowStock.length,
                  composite_part_count: composites.length,
                  category_count: categories.length,
                  location_count: locations.length,
                  open_order_count: openOrders.length,
                },
                low_stock_parts: lowStock.map((p) => ({
                  code: p.code,
                  name: p.name,
                  direct_stock: p.direct_stock,
                  min_stock: p.min_stock,
                  unit: p.unit,
                })),
                composite_parts: composites.map((p) => ({
                  code: p.code,
                  name: p.name,
                  direct_stock: p.direct_stock,
                  bom_item_count: p.bom_item_count,
                })),
                open_orders: openOrders,
                categories,
                locations,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );
}
