#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PLUGIN_SRC="${REPO_ROOT}/plugin/inventory-manager"
PLUGIN_DEST="${PLUGIN_DEST:-${HOME}/.gemini/config/plugins/inventory-manager}"
INVENTORY_API_URL="${INVENTORY_API_URL:-http://localhost:3000}"
INVENTORY_API_SCHEMA="${INVENTORY_API_SCHEMA:-}"
INVENTORY_API_TOKEN="${INVENTORY_API_TOKEN:-}"
NODE_BIN="$(command -v node)"

echo "Building MCP server in ${REPO_ROOT}/mcp ..."
cd "${REPO_ROOT}/mcp"
if [ ! -d node_modules ]; then
  npm install
fi
npm run build

echo "Installing plugin to ${PLUGIN_DEST} ..."
mkdir -p "${PLUGIN_DEST}"
rm -rf "${PLUGIN_DEST}/assets" "${PLUGIN_DEST}/rules" "${PLUGIN_DEST}/skills"
cp "${PLUGIN_SRC}/plugin.json" "${PLUGIN_DEST}/plugin.json"
cp "${PLUGIN_SRC}/README.md" "${PLUGIN_DEST}/README.md"
cp -R "${PLUGIN_SRC}/assets" "${PLUGIN_DEST}/assets"
cp -R "${PLUGIN_SRC}/rules" "${PLUGIN_DEST}/rules"
cp -R "${PLUGIN_SRC}/skills" "${PLUGIN_DEST}/skills"

NODE_BIN="${NODE_BIN}" \
SERVER_ENTRY="${REPO_ROOT}/mcp/dist/index.js" \
INVENTORY_API_URL="${INVENTORY_API_URL}" \
INVENTORY_API_SCHEMA="${INVENTORY_API_SCHEMA}" \
INVENTORY_API_TOKEN="${INVENTORY_API_TOKEN}" \
DEST_CONFIG="${PLUGIN_DEST}/mcp_config.json" \
node -e '
const fs = require("fs");
const env = { INVENTORY_API_URL: process.env.INVENTORY_API_URL };
if (process.env.INVENTORY_API_SCHEMA) env.INVENTORY_API_SCHEMA = process.env.INVENTORY_API_SCHEMA;
if (process.env.INVENTORY_API_TOKEN) env.INVENTORY_API_TOKEN = process.env.INVENTORY_API_TOKEN;
const cfg = {
  mcpServers: {
    "inventory-manager": {
      command: process.env.NODE_BIN,
      args: [process.env.SERVER_ENTRY],
      env,
    },
  },
};
fs.writeFileSync(process.env.DEST_CONFIG, JSON.stringify(cfg, null, 2) + "\n");
'

echo ""
echo "Installed Inventory Manager plugin to: ${PLUGIN_DEST}"
echo "API URL: ${INVENTORY_API_URL}"
if [ -n "${INVENTORY_API_SCHEMA}" ]; then
  echo "API Schema/Profile: ${INVENTORY_API_SCHEMA}"
fi
if [ -n "${INVENTORY_API_TOKEN}" ]; then
  echo "API Token: (configured)"
fi
echo "Manage/toggle in Antigravity: [Inventory Manager](customization://inventory-manager)"
