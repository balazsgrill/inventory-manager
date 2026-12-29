#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { InventoryClient } from "./client.js";
import { registerDiscoveryTools } from "./tools/discovery.js";
import { registerCatalogTools } from "./tools/catalog.js";
import { registerStockTools } from "./tools/stock.js";
import { registerBomTools } from "./tools/bom.js";
import { registerSupplyTools } from "./tools/supply.js";
import { registerPrompts } from "./prompts.js";
import { registerResources } from "./resources.js";

async function main() {
  const client = new InventoryClient();

  const server = new McpServer({
    name: "inventory-manager",
    version: "0.1.0",
  });

  registerDiscoveryTools(server, client);
  registerCatalogTools(server, client);
  registerStockTools(server, client);
  registerBomTools(server, client);
  registerSupplyTools(server, client);
  registerPrompts(server);
  registerResources(server, client);

  const transport = new StdioServerTransport();
  await server.connect(transport);

  const shutdown = async () => {
    await server.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("inventory-manager MCP server error:", err);
  process.exit(1);
});
