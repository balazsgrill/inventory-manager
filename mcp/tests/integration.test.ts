import assert from "node:assert/strict";
import { describe, it, before, after } from "node:test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const API_URL = process.env.INVENTORY_API_URL ?? "http://localhost:3000";
const API_SCHEMA = process.env.INVENTORY_API_SCHEMA;

function apiHeaders(extra?: Record<string, string>): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json", ...extra };
  if (API_SCHEMA) {
    h["Accept-Profile"] = API_SCHEMA;
    h["Content-Profile"] = API_SCHEMA;
  }
  return h;
}

function parseToolJson(result: { content?: unknown[]; isError?: boolean }) {
  const first = result.content?.[0] as { type?: string; text?: string } | undefined;
  assert.ok(first?.text, "Expected text content in MCP tool result");
  return JSON.parse(first.text);
}

describe("inventory-manager MCP server integration (self-contained on empty DB)", () => {
  let client: Client;
  let transport: StdioClientTransport;

  const createdOrderIds: string[] = [];
  const createdBuildIds: string[] = [];
  const createdPartIds: string[] = [];
  const createdLocationIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const createdSupplierIds: string[] = [];

  async function callOk(name: string, args: Record<string, unknown>) {
    const res = await client.callTool({ name, arguments: args });
    assert.equal(res.isError, undefined, `Tool ${name} returned error: ${JSON.stringify(res.content)}`);
    return parseToolJson(res as { content?: unknown[]; isError?: boolean });
  }

  before(async () => {
    transport = new StdioClientTransport({
      command: "node",
      args: [path.resolve(__dirname, "../dist/index.js")],
      env: {
        ...process.env,
        INVENTORY_API_URL: API_URL,
        INVENTORY_ACTOR: "mcp-test",
      },
    });
    client = new Client({ name: "inventory-test-client", version: "1.0.0" });
    await client.connect(transport);
  });

  after(async () => {
    // Clean up in FK-safe dependency order
    for (const id of createdOrderIds) {
      await fetch(`${API_URL}/supply_orders?id=eq.${id}`, { method: "DELETE", headers: apiHeaders() });
    }
    for (const id of createdBuildIds) {
      await fetch(`${API_URL}/stock_builds?id=eq.${id}`, { method: "DELETE", headers: apiHeaders() });
    }
    for (const id of createdPartIds) {
      await fetch(`${API_URL}/bom_items?parent_part_id=eq.${id}`, { method: "DELETE", headers: apiHeaders() });
      await fetch(`${API_URL}/stock_items?part_id=eq.${id}`, { method: "DELETE", headers: apiHeaders() });
    }
    for (const id of createdPartIds) {
      await fetch(`${API_URL}/parts?id=eq.${id}`, { method: "DELETE", headers: apiHeaders() });
    }
    // Delete child locations/categories before parents
    for (const id of [...createdLocationIds].reverse()) {
      await fetch(`${API_URL}/locations?id=eq.${id}`, { method: "DELETE", headers: apiHeaders() });
    }
    for (const id of [...createdCategoryIds].reverse()) {
      await fetch(`${API_URL}/categories?id=eq.${id}`, { method: "DELETE", headers: apiHeaders() });
    }
    for (const id of createdSupplierIds) {
      await fetch(`${API_URL}/suppliers?id=eq.${id}`, { method: "DELETE", headers: apiHeaders() });
    }
    await client.close();
  });

  it("exposes tools, prompts, and inventory://overview resource even when DB is empty", async () => {
    const tools = await client.listTools();
    const names = new Set(tools.tools.map((t) => t.name));
    for (const expected of [
      "search_parts",
      "get_part",
      "check_availability",
      "list_categories",
      "list_locations",
      "get_location_stock",
      "get_low_stock",
      "get_stock_history",
      "upsert_part",
      "categorize_part",
      "upsert_category",
      "upsert_location",
      "manage_replacement",
      "manage_part_link",
      "receive_stock",
      "consume_stock",
      "adjust_stock",
      "move_stock",
      "set_bom",
      "check_build_readiness",
      "build_composite_part",
      "list_suppliers",
      "upsert_supplier",
      "list_supply_orders",
      "create_supply_order",
      "receive_supply_order_item",
    ]) {
      assert.ok(names.has(expected), `Missing tool: ${expected}`);
    }

    const prompts = await client.listPrompts();
    assert.ok(prompts.prompts.some((p) => p.name === "intake-stock"));
    assert.ok(prompts.prompts.some((p) => p.name === "record-build"));
    assert.ok(prompts.prompts.some((p) => p.name === "design-availability-check"));

    const res = await client.readResource({ uri: "inventory://overview" });
    const text = (res.contents[0] as { text?: string }).text ?? "{}";
    const overview = JSON.parse(text);
    assert.equal(typeof overview.summary.total_parts, "number");
  });

  it("creates categories organically on the fly, detects fuzzy typo on MCP23027, and receives into Box A1", async () => {
    // 1. Create Shelf A -> Box A1
    const shelf = await callOk("upsert_location", {
      code: "IT-SHELF-A",
      name: "IT Shelf A",
      location_type: "shelf",
    });
    createdLocationIds.push(shelf.location.id);

    const boxA1 = await callOk("upsert_location", {
      code: "IT-A1",
      name: "IT Box A1",
      parent: "IT-SHELF-A",
      location_type: "box",
    });
    createdLocationIds.push(boxA1.location.id);

    // 2. Create MCP23017-E/SP with a brand-new 3-level category path (created organically!)
    const mcp = await callOk("upsert_part", {
      code: "IT-MCP23017-E/SP",
      name: "MCP23017 16-Bit I2C GPIO Expander",
      category: "IT-Electronics / IT-ICs / IT-GPIO Expanders",
      tags: ["i2c", "gpio"],
    });
    createdPartIds.push(mcp.part.id);

    // Track created categories so cleanup removes them
    const cats = await callOk("list_categories", { parent: "it-electronics" });
    assert.equal(cats.count, 3, "Expected 3 hierarchical categories created on the fly");
    for (const c of cats.categories) {
      createdCategoryIds.push(c.id);
    }

    await callOk("receive_stock", {
      part: "IT-MCP23017-E/SP",
      location: "IT Box A1",
      quantity: 4,
      reason: "Initial fixture stock",
    });

    // 3. Receiving unknown 'IT-MCP23027' must flag fuzzy match 'IT-MCP23017-E/SP'
    const miss = await client.callTool({
      name: "receive_stock",
      arguments: { part: "IT-MCP23027", location: "IT Box A1", quantity: 10 },
    });
    assert.equal(miss.isError, true);
    const missData = parseToolJson(miss as { content?: unknown[]; isError?: boolean });
    assert.equal(missData.details.similar_parts[0].code, "IT-MCP23017-E/SP");

    // 4. Create distinct part and refine categorization into a new subcategory
    const mcp27 = await callOk("upsert_part", {
      code: "IT-MCP23027",
      name: "MCP23027 Test Expander",
    });
    createdPartIds.push(mcp27.part.id);

    const catRes = await callOk("categorize_part", {
      part: "IT-MCP23027",
      category: "IT-Electronics / IT-ICs / IT-I2C Expanders",
      tags: ["i2c", "test"],
    });
    if (catRes.category?.id && !createdCategoryIds.includes(catRes.category.id)) {
      createdCategoryIds.push(catRes.category.id);
    }

    const recRes = await callOk("receive_stock", {
      part: "IT-MCP23027",
      location: "IT Box A1",
      quantity: 10,
      reason: "Purchased 10pcs",
    });
    assert.equal(Number(recRes.new_quantity), 10);

    const locStock = await callOk("get_location_stock", {
      location: "IT Shelf A",
      include_descendants: true,
    });
    assert.ok(
      locStock.items.some((i: { part_code: string; quantity: number }) => i.part_code === "IT-MCP23027" && Number(i.quantity) === 10)
    );

    const hist = await callOk("get_stock_history", { part: "IT-MCP23027" });
    assert.ok(hist.count >= 1);
  });

  it("handles replacements, check_availability, and composite build end-to-end", async () => {
    const locParts = await callOk("upsert_location", { code: "IT-PARTS", name: "IT Parts Bin", location_type: "bin" });
    const locBoards = await callOk("upsert_location", { code: "IT-BOARDS", name: "IT Boards Bin", location_type: "bin" });
    createdLocationIds.push(locParts.location.id, locBoards.location.id);

    const srd = await callOk("upsert_part", {
      code: "IT-SRD-05V",
      name: "Songle 5V Relay",
      category: "IT-Electronics / IT-Relays",
    });
    const g5le = await callOk("upsert_part", {
      code: "IT-G5LE-5V",
      name: "Omron 5V Relay",
      category: "IT-Electronics / IT-Relays",
    });
    const board = await callOk("upsert_part", {
      code: "IT-V4-BOARD",
      name: "V4 Relay Board",
      category: "IT-Assemblies / IT-Relay Boards",
      is_composite: true,
    });
    createdPartIds.push(srd.part.id, g5le.part.id, board.part.id);

    const allCats = await callOk("list_categories", {});
    for (const c of allCats.categories) {
      if (c.slug.startsWith("it-") && !createdCategoryIds.includes(c.id)) {
        createdCategoryIds.push(c.id);
      }
    }

    await callOk("manage_replacement", {
      action: "add",
      part: "IT-SRD-05V",
      replacement_part: "IT-G5LE-5V",
      bidirectional: true,
      priority: 10,
    });

    await callOk("receive_stock", { part: "IT-SRD-05V", location: "IT-PARTS", quantity: 6, reason: "Test seed" });
    await callOk("receive_stock", { part: "IT-G5LE-5V", location: "IT-PARTS", quantity: 4, reason: "Test seed" });

    // Design-time availability check
    const avail = await callOk("check_availability", {
      items: [
        { query_or_code: "IT-SRD-05V", quantity: 8, allow_replacements: true },
        { query_or_code: "NONEXISTENT-XYZ-999", quantity: 5, allow_replacements: true },
      ],
    });
    assert.equal(avail.items[0].status, "covered_by_replacements");
    assert.equal(avail.items[1].status, "not_in_stock");
    assert.equal(avail.shortage_count, 1);

    // Define BOM & check build readiness
    await callOk("set_bom", {
      composite_part: "IT-V4-BOARD",
      items: [{ component_part: "IT-SRD-05V", quantity: 4, allow_replacements: true }],
    });

    const readiness = await callOk("check_build_readiness", {
      composite_part: "IT-V4-BOARD",
      quantity: 1,
      allow_replacements: true,
    });
    assert.equal(readiness.can_build_direct, true);
    assert.equal(Number(readiness.max_buildable_with_replacements), 2);

    // Dry-run building 2 must plan replacement usage for IT-G5LE-5V
    const dry = await callOk("build_composite_part", {
      composite_part: "IT-V4-BOARD",
      quantity: 2,
      target_location: "IT-BOARDS",
      allow_replacements: true,
      dry_run: true,
    });
    assert.equal(dry.dry_run, true);
    assert.equal(dry.can_build, true);
    assert.ok(dry.used_replacements.some((r: { replacement_code: string }) => r.replacement_code === "IT-G5LE-5V"));

    // Commit building 1 board
    const built = await callOk("build_composite_part", {
      composite_part: "IT-V4-BOARD",
      quantity: 1,
      target_location: "IT-BOARDS",
      allow_replacements: true,
      dry_run: false,
      notes: "Built one V4 board",
    });
    createdBuildIds.push(built.build_id);
    assert.equal(Number(built.composite_new_location_quantity), 1);
  });

  it("creates supplier, supply order, and receives items into stock", async () => {
    const sup = await callOk("upsert_supplier", { code: "IT-LCSC", name: "LCSC Test" });
    createdSupplierIds.push(sup.supplier.id);

    const created = await callOk("create_supply_order", {
      order_number: `IT-PO-${Date.now()}`,
      supplier: "IT-LCSC",
      status: "ordered",
      items: [{ part: "IT-SRD-05V", quantity_ordered: 5, unit_price: 0.42, target_location: "IT-PARTS" }],
    });
    createdOrderIds.push(created.order.id);

    const rec = await callOk("receive_supply_order_item", {
      order_item_id: created.items[0].id,
      quantity: 5,
      notes: "MCP test receipt",
    });
    assert.equal(rec.order_status, "received");
  });
});
