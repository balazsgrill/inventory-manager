# Deploy the Inventory Manager Go MCP server (Streamable HTTP) on Nomad.
# Single static binary packaged in a `scratch` container image (~10 MB).
#
# Prerequisites:
# 1. Build & push image:
#      docker build -t ghcr.io/your-org/inventory-manager-mcp:latest ./mcp
#      docker push ghcr.io/your-org/inventory-manager-mcp:latest
# 2. Create Nomad Variable with secrets/endpoints:
#      nomad var put nomad/jobs/inventory-mcp \
#        api_url="http://postgrest.service.consul:3000" \
#        api_schema="inventory" \
#        api_token="" \
#        mcp_auth_token="REPLACE_WITH_LONG_RANDOM_TOKEN"
# 3. Run:
#      nomad job run deploy/nomad/inventory-mcp.nomad.hcl

job "inventory-mcp" {
  datacenters = ["dc1"]
  type        = "service"

  group "mcp" {
    count = 1

    network {
      port "http" {
        to = 8090
      }
    }

    service {
      name     = "inventory-mcp"
      port     = "http"
      provider = "nomad" # Change to "consul" if you use Consul + Traefik

      # Example Traefik tags (when using Consul provider):
      # tags = [
      #   "traefik.enable=true",
      #   "traefik.http.routers.inventory-mcp.rule=Host(`inventory-mcp.example.com`)",
      #   "traefik.http.routers.inventory-mcp.entrypoints=websecure",
      #   "traefik.http.routers.inventory-mcp.tls.certresolver=letsencrypt",
      # ]

      check {
        type     = "http"
        path     = "/healthz"
        interval = "15s"
        timeout  = "3s"
      }
    }

    task "mcp" {
      driver = "docker"

      config {
        image = "ghcr.io/your-org/inventory-manager-mcp:latest"
        ports = ["http"]
      }

      template {
        destination = "secrets/mcp.env"
        env         = true
        change_mode = "restart"
        data        = <<-EOF
          MCP_TRANSPORT=http
          MCP_LISTEN_ADDR=:8090
          MCP_ENDPOINT_PATH=/mcp
          MCP_STATELESS=true
          INVENTORY_ACTOR=agent
          {{ with nomadVar "nomad/jobs/inventory-mcp" }}
          INVENTORY_API_URL={{ .api_url }}
          INVENTORY_API_SCHEMA={{ .api_schema }}
          INVENTORY_API_TOKEN={{ .api_token }}
          MCP_AUTH_TOKEN={{ .mcp_auth_token }}
          {{ end }}
        EOF
      }

      resources {
        cpu    = 100
        memory = 64
      }
    }
  }
}
