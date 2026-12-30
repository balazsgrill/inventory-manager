package server

import (
	"encoding/json"
	"errors"

	"github.com/balazsgrill/inventory-manager/mcp/internal/client"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// New builds the MCP server and registers all tools, prompts, and resources.
func New(c *client.Client) *mcp.Server {
	s := mcp.NewServer(&mcp.Implementation{
		Name:    "inventory-manager",
		Version: "0.2.0",
	}, nil)

	registerDiscoveryTools(s, c)
	registerCatalogTools(s, c)
	registerParameterTools(s, c)
	registerStockTools(s, c)
	registerBomTools(s, c)
	registerSupplyTools(s, c)
	registerPrompts(s)
	registerResources(s, c)

	return s
}

func boolOr(p *bool, def bool) bool {
	if p == nil {
		return def
	}
	return *p
}

func intOr(p *int, def int) int {
	if p == nil {
		return def
	}
	return *p
}

func floatOr(p *float64, def float64) float64 {
	if p == nil {
		return def
	}
	return *p
}

func stringOr(p *string, def string) string {
	if p == nil || *p == "" {
		return def
	}
	return *p
}

func jsonOK(data any) (*mcp.CallToolResult, any, error) {
	b, err := json.MarshalIndent(data, "", "  ")
	if err != nil {
		return jsonErr(err)
	}
	return &mcp.CallToolResult{
		Content: []mcp.Content{
			&mcp.TextContent{Text: string(b)},
		},
	}, nil, nil
}

func jsonErr(err error) (*mcp.CallToolResult, any, error) {
	payload := map[string]any{"error": err.Error()}
	var apiErr *client.APIError
	if errors.As(err, &apiErr) && apiErr.Details != nil {
		payload["details"] = apiErr.Details
	}
	b, _ := json.MarshalIndent(payload, "", "  ")
	return &mcp.CallToolResult{
		IsError: true,
		Content: []mcp.Content{
			&mcp.TextContent{Text: string(b)},
		},
	}, nil, nil
}
