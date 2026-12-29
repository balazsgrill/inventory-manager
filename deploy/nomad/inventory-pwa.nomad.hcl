# Deploy the Inventory Manager PWA on Nomad.
# Replace image registry and POSTGREST_UPSTREAM with your environment's values.
#
# Run:
#   nomad job run deploy/nomad/inventory-pwa.nomad.hcl

job "inventory-pwa" {
  datacenters = ["dc1"]
  type        = "service"

  group "pwa" {
    count = 1

    network {
      port "http" {
        to = 80
      }
    }

    service {
      name     = "inventory-pwa"
      port     = "http"
      provider = "nomad" # Change to "consul" if you use Consul + Traefik

      # Example Traefik tags (when using Consul provider):
      # tags = [
      #   "traefik.enable=true",
      #   "traefik.http.routers.inventory.rule=Host(`inventory.example.com`)",
      #   "traefik.http.routers.inventory.entrypoints=websecure",
      #   "traefik.http.routers.inventory.tls.certresolver=letsencrypt",
      # ]

      check {
        type     = "http"
        path     = "/manifest.webmanifest"
        interval = "15s"
        timeout  = "3s"
      }
    }

    task "nginx" {
      driver = "docker"

      config {
        image = "ghcr.io/your-org/inventory-manager-pwa:latest"
        ports = ["http"]
      }

      env {
        # Point at your existing or dedicated PostgREST endpoint (no trailing slash needed).
        # Example shared PostgREST: http://postgrest.service.consul:3000
        # Example dedicated job:    http://inventory-postgrest.service.consul:3000
        POSTGREST_UPSTREAM = "http://postgrest.example.internal:3000"
      }

      # Alternative: dynamically render POSTGREST_UPSTREAM from Nomad/Consul service discovery:
      # template {
      #   destination = "local/upstream.env"
      #   env         = true
      #   change_mode = "restart"
      #   data        = <<-EOF
      #     {{- range nomadService "inventory-postgrest" }}
      #     POSTGREST_UPSTREAM=http://{{ .Address }}:{{ .Port }}
      #     {{- end }}
      #   EOF
      # }

      resources {
        cpu    = 100
        memory = 64
      }
    }
  }
}
