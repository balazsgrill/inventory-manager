#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PLUGIN_SRC="${REPO_ROOT}/plugin/inventory-manager"
PLUGIN_DEST="${PLUGIN_DEST:-${HOME}/.gemini/config/plugins/inventory-manager}"
MCP_MODE="${MCP_MODE:-http}" # 'http' (Streamable HTTP, default) or 'local' (compile Go binary for stdio)
INVENTORY_MCP_URL="${INVENTORY_MCP_URL:-}"
MCP_AUTH_TOKEN="${MCP_AUTH_TOKEN:-}"
INVENTORY_API_URL="${INVENTORY_API_URL:-http://localhost:3000}"
INVENTORY_API_SCHEMA="${INVENTORY_API_SCHEMA:-}"
INVENTORY_API_TOKEN="${INVENTORY_API_TOKEN:-}"

echo "Installing plugin to ${PLUGIN_DEST} (mode=${MCP_MODE}) ..."
mkdir -p "${PLUGIN_DEST}"
rm -rf "${PLUGIN_DEST}/assets" "${PLUGIN_DEST}/rules" "${PLUGIN_DEST}/skills"
cp "${PLUGIN_SRC}/plugin.json" "${PLUGIN_DEST}/plugin.json"
cp "${PLUGIN_SRC}/README.md" "${PLUGIN_DEST}/README.md"
cp -R "${PLUGIN_SRC}/assets" "${PLUGIN_DEST}/assets"
cp -R "${PLUGIN_SRC}/rules" "${PLUGIN_DEST}/rules"
cp -R "${PLUGIN_SRC}/skills" "${PLUGIN_DEST}/skills"

if [ "${MCP_MODE}" = "local" ]; then
  BIN_PATH="${REPO_ROOT}/mcp/bin/inventory-mcp"
  echo "Building single Go MCP binary at ${BIN_PATH} ..."
  mkdir -p "${REPO_ROOT}/mcp/bin"
  cd "${REPO_ROOT}/mcp"
  CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o "${BIN_PATH}" ./cmd/inventory-mcp

  BIN_PATH="${BIN_PATH}" \
  INVENTORY_API_URL="${INVENTORY_API_URL}" \
  INVENTORY_API_SCHEMA="${INVENTORY_API_SCHEMA}" \
  INVENTORY_API_TOKEN="${INVENTORY_API_TOKEN}" \
  DEST_CONFIG="${PLUGIN_DEST}/mcp_config.json" \
  python3 -c '
import json, os
env = {"INVENTORY_API_URL": os.environ["INVENTORY_API_URL"]}
if os.environ.get("INVENTORY_API_SCHEMA"):
    env["INVENTORY_API_SCHEMA"] = os.environ["INVENTORY_API_SCHEMA"]
if os.environ.get("INVENTORY_API_TOKEN"):
    env["INVENTORY_API_TOKEN"] = os.environ["INVENTORY_API_TOKEN"]
cfg = {
    "mcpServers": {
        "inv": {
            "command": os.environ["BIN_PATH"],
            "args": ["-transport", "stdio"],
            "env": env,
        }
    }
}
with open(os.environ["DEST_CONFIG"], "w") as f:
    json.dump(cfg, f, indent=2)
    f.write("\n")
'
  echo "Configured local stdio binary: ${BIN_PATH}"
  echo "API URL: ${INVENTORY_API_URL}"
elif [ -n "${INVENTORY_MCP_URL}" ]; then
  INVENTORY_MCP_URL="${INVENTORY_MCP_URL}" \
  MCP_AUTH_TOKEN="${MCP_AUTH_TOKEN}" \
  DEST_CONFIG="${PLUGIN_DEST}/mcp_config.json" \
  python3 -c '
import json, os
server = {"url": os.environ["INVENTORY_MCP_URL"]}
token = os.environ.get("MCP_AUTH_TOKEN", "").strip()
if token:
    server["headers"] = {"Authorization": f"Bearer {token}"}
cfg = {"mcpServers": {"inv": server}}
with open(os.environ["DEST_CONFIG"], "w") as f:
    json.dump(cfg, f, indent=2)
    f.write("\n")
'
  echo "Configured explicit Streamable HTTP endpoint: ${INVENTORY_MCP_URL}"
  if [ -n "${MCP_AUTH_TOKEN}" ]; then
    echo "Bearer auth header: (configured)"
  fi
else
  cp "${PLUGIN_SRC}/mcp_config.json" "${PLUGIN_DEST}/mcp_config.json"
  echo "Installed with configurable MCP variables (INVENTORY_MCP_URL, MCP_AUTH_TOKEN)."
  echo "Open [Inventory Manager](customization://inventory-manager) (or /plugin) to enter your URL & token and enable it."
fi

echo "Manage/toggle in Antigravity: [Inventory Manager](customization://inventory-manager)"
