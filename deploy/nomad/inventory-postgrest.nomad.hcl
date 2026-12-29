# Optional: Dedicated PostgREST instance for the `inventory` schema on Nomad.
# Use this (Option B) if you prefer isolating Inventory Manager from your shared PostgREST
# service, while still reusing your existing PostgreSQL database.
#
# Prerequisites:
# 1. Applied db/init/001_schema.sql, 002_views.sql, 003_functions.sql to your existing DB.
# 2. Applied db/deploy/grants_existing_db.sql for your PostgREST role.
# 3. Stored DB credentials (and optional JWT secret) in Nomad Variables or Vault.
#
# Example Nomad Variable:
#   nomad var put nomad/jobs/inventory-postgrest \
#     db_uri="postgres://authenticator:CHANGE_ME@postgres.internal:5432/shared_db" \
#     jwt_secret="CHANGE_ME_AT_LEAST_32_CHARS"

job "inventory-postgrest" {
  datacenters = ["dc1"]
  type        = "service"

  group "postgrest" {
    count = 1

    network {
      port "http" {
        to = 3000
      }
    }

    service {
      name     = "inventory-postgrest"
      port     = "http"
      provider = "nomad" # Change to "consul" if you use Consul

      check {
        type     = "http"
        path     = "/"
        interval = "15s"
        timeout  = "3s"
      }
    }

    task "postgrest" {
      driver = "docker"

      config {
        image = "postgrest/postgrest:v12.2.3"
        ports = ["http"]
      }

      template {
        destination = "secrets/postgrest.env"
        env         = true
        change_mode = "restart"
        data        = <<-EOF
          {{ with nomadVar "nomad/jobs/inventory-postgrest" }}
          PGRST_DB_URI={{ .db_uri }}
          PGRST_JWT_SECRET={{ .jwt_secret }}
          {{ end }}
          PGRST_DB_SCHEMAS=inventory
          PGRST_DB_EXTRA_SEARCH_PATH=public,extensions
          PGRST_DB_ANON_ROLE=inventory_anon
          PGRST_SERVER_PORT=3000
          PGRST_DB_POOL=5
        EOF
      }

      resources {
        cpu    = 100
        memory = 64
      }
    }
  }
}
