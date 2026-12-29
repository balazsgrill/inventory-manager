package main

import (
	"context"
	"errors"
	"flag"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/balazsgrill/inventory-manager/mcp/internal/client"
	"github.com/balazsgrill/inventory-manager/mcp/internal/server"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func envOr(key, def string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return def
}

func envBoolOr(key string, def bool) bool {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return def
	}
	b, err := strconv.ParseBool(v)
	if err != nil {
		return def
	}
	return b
}

func main() {
	transport := flag.String("transport", envOr("MCP_TRANSPORT", "http"), "Transport mode: 'http' (Streamable HTTP) or 'stdio'")
	listenAddr := flag.String("listen", envOr("MCP_LISTEN_ADDR", ":8090"), "HTTP listen address (when transport=http)")
	endpointPath := flag.String("path", envOr("MCP_ENDPOINT_PATH", "/mcp"), "Streamable HTTP endpoint path")
	stateless := flag.Bool("stateless", envBoolOr("MCP_STATELESS", true), "Run Streamable HTTP handler in stateless mode")
	flag.Parse()

	authToken := strings.TrimSpace(os.Getenv("MCP_AUTH_TOKEN"))

	apiClient := client.NewFromEnv()
	srv := server.New(apiClient)

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	switch strings.ToLower(*transport) {
	case "stdio":
		if err := srv.Run(ctx, &mcp.StdioTransport{}); err != nil && !errors.Is(err, context.Canceled) {
			log.Fatalf("inventory-mcp stdio error: %v", err)
		}
	case "http":
		handler := server.NewHTTPHandler(srv, *endpointPath, authToken, *stateless)
		httpSrv := &http.Server{
			Addr:              *listenAddr,
			Handler:           handler,
			ReadHeaderTimeout: 10 * time.Second,
		}

		go func() {
			<-ctx.Done()
			shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			if err := httpSrv.Shutdown(shutdownCtx); err != nil {
				log.Printf("http shutdown error: %v", err)
			}
		}()

		authState := "disabled"
		if authToken != "" {
			authState = "bearer-token"
		}
		log.Printf("inventory-mcp listening on %s%s (api=%s schema=%q stateless=%v auth=%s)",
			*listenAddr, *endpointPath, apiClient.BaseURL, apiClient.Schema, *stateless, authState)

		if err := httpSrv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("inventory-mcp http error: %v", err)
		}
	default:
		log.Fatalf("unsupported transport %q (expected 'http' or 'stdio')", *transport)
	}
}
