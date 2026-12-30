package server_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"

	"github.com/balazsgrill/inventory-manager/mcp/internal/client"
	"github.com/balazsgrill/inventory-manager/mcp/internal/server"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type bearerRoundTripper struct {
	base  http.RoundTripper
	token string
}

func (rt bearerRoundTripper) RoundTrip(req *http.Request) (*http.Response, error) {
	clone := req.Clone(req.Context())
	clone.Header.Set("Authorization", "Bearer "+rt.token)
	return rt.base.RoundTrip(clone)
}

func callJSON(t *testing.T, ctx context.Context, session *mcp.ClientSession, name string, args map[string]any) (map[string]any, bool) {
	t.Helper()
	res, err := session.CallTool(ctx, &mcp.CallToolParams{
		Name:      name,
		Arguments: args,
	})
	if err != nil {
		t.Fatalf("CallTool(%s) transport error: %v", name, err)
	}
	if len(res.Content) == 0 {
		t.Fatalf("CallTool(%s) returned empty content", name)
	}
	tc, ok := res.Content[0].(*mcp.TextContent)
	if !ok {
		t.Fatalf("CallTool(%s) expected TextContent, got %T", name, res.Content[0])
	}
	var out map[string]any
	if err := json.Unmarshal([]byte(tc.Text), &out); err != nil {
		t.Fatalf("CallTool(%s) invalid JSON %q: %v", name, tc.Text, err)
	}
	return out, res.IsError
}

func mustCall(t *testing.T, ctx context.Context, session *mcp.ClientSession, name string, args map[string]any) map[string]any {
	t.Helper()
	out, isErr := callJSON(t, ctx, session, name, args)
	if isErr {
		t.Fatalf("CallTool(%s) returned isError=true: %#v", name, out)
	}
	return out
}

func TestStreamableHTTPIntegration(t *testing.T) {
	apiURL := strings.TrimSpace(os.Getenv("INVENTORY_API_URL"))
	if apiURL == "" {
		apiURL = "http://localhost:3000"
	}
	apiSchema := strings.TrimSpace(os.Getenv("INVENTORY_API_SCHEMA"))

	apiClient := client.New(client.Config{
		BaseURL:      apiURL,
		Schema:       apiSchema,
		DefaultActor: "go-mcp-test",
	})

	// Ensure PostgREST is reachable; skip only if explicitly unset and unreachable? No, fail loudly so CI catches it.
	ctx := context.Background()
	const authToken = "test-secret-token"
	mcpSrv := server.New(apiClient)
	ts := httptest.NewServer(server.NewHTTPHandler(mcpSrv, "/mcp", authToken, true))
	defer ts.Close()

	// 1. Health check must be unauthenticated and return 200 OK
	healthResp, err := http.Get(ts.URL + "/healthz")
	if err != nil {
		t.Fatalf("GET /healthz failed: %v", err)
	}
	healthResp.Body.Close()
	if healthResp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 from /healthz, got %d", healthResp.StatusCode)
	}

	// 2. /mcp must reject missing or invalid bearer tokens with 401
	unauthReq, _ := http.NewRequest(http.MethodPost, ts.URL+"/mcp", strings.NewReader(`{}`))
	unauthReq.Header.Set("Content-Type", "application/json")
	unauthResp, err := http.DefaultClient.Do(unauthReq)
	if err != nil {
		t.Fatalf("unauth POST /mcp failed: %v", err)
	}
	unauthResp.Body.Close()
	if unauthResp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 from /mcp without token, got %d", unauthResp.StatusCode)
	}

	// 2b. Verify initialize works on /mcp, /mcp/, and / while unknown paths stay 404
	initBody := `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"path-test","version":"1.0"}}}`
	for _, p := range []string{"/mcp", "/mcp/", "/"} {
		req, _ := http.NewRequest(http.MethodPost, ts.URL+p, strings.NewReader(initBody))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Accept", "application/json, text/event-stream")
		req.Header.Set("Authorization", "Bearer "+authToken)
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatalf("POST %s failed: %v", p, err)
		}
		resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("expected 200 from POST %s, got %d", p, resp.StatusCode)
		}
	}
	wkResp, err := http.Get(ts.URL + "/.well-known/oauth-protected-resource")
	if err != nil {
		t.Fatalf("GET /.well-known/oauth-protected-resource failed: %v", err)
	}
	wkResp.Body.Close()
	if wkResp.StatusCode != http.StatusNotFound {
		t.Fatalf("expected 404 from /.well-known/oauth-protected-resource, got %d", wkResp.StatusCode)
	}

	// 3. Connect official MCP Go client over Streamable HTTP with bearer token
	mcpClient := mcp.NewClient(&mcp.Implementation{Name: "inventory-test-client", Version: "1.0.0"}, nil)
	session, err := mcpClient.Connect(ctx, &mcp.StreamableClientTransport{
		Endpoint: ts.URL + "/mcp",
		HTTPClient: &http.Client{
			Transport: bearerRoundTripper{base: http.DefaultTransport, token: authToken},
		},
	}, nil)
	if err != nil {
		t.Fatalf("MCP client Connect failed: %v", err)
	}
	defer session.Close()

	// Cleanup tracking in dependency order
	var createdOrderIDs, createdBuildIDs, createdPartIDs, createdLocIDs, createdCatIDs, createdSupIDs []string
	t.Cleanup(func() {
		for _, id := range createdOrderIDs {
			_ = apiClient.Delete(ctx, "supply_orders", url.Values{"id": {"eq." + id}}, nil)
		}
		for _, id := range createdBuildIDs {
			_ = apiClient.Delete(ctx, "stock_builds", url.Values{"id": {"eq." + id}}, nil)
		}
		for _, id := range createdPartIDs {
			_ = apiClient.Delete(ctx, "bom_items", url.Values{"parent_part_id": {"eq." + id}}, nil)
			_ = apiClient.Delete(ctx, "stock_items", url.Values{"part_id": {"eq." + id}}, nil)
		}
		for _, id := range createdPartIDs {
			_ = apiClient.Delete(ctx, "parts", url.Values{"id": {"eq." + id}}, nil)
		}
		for i := len(createdLocIDs) - 1; i >= 0; i-- {
			_ = apiClient.Delete(ctx, "locations", url.Values{"id": {"eq." + createdLocIDs[i]}}, nil)
		}
		for i := len(createdCatIDs) - 1; i >= 0; i-- {
			_ = apiClient.Delete(ctx, "categories", url.Values{"id": {"eq." + createdCatIDs[i]}}, nil)
		}
		for _, id := range createdSupIDs {
			_ = apiClient.Delete(ctx, "suppliers", url.Values{"id": {"eq." + id}}, nil)
		}
	})

	// 4. Discovery: all 26 tools, 4 prompts, inventory://overview
	toolsRes, err := session.ListTools(ctx, nil)
	if err != nil {
		t.Fatalf("ListTools failed: %v", err)
	}
	toolNames := map[string]bool{}
	for _, tool := range toolsRes.Tools {
		toolNames[tool.Name] = true
	}
	expectedTools := []string{
		"search_parts", "get_part", "check_availability", "list_categories",
		"list_locations", "get_location_stock", "get_low_stock", "get_stock_history",
		"upsert_part", "categorize_part", "upsert_category", "upsert_location",
		"list_category_parameters", "upsert_category_parameter", "delete_category_parameter", "set_part_parameters",
		"manage_replacement", "manage_part_link", "receive_stock", "consume_stock",
		"adjust_stock", "move_stock", "set_bom", "check_build_readiness",
		"build_composite_part", "list_suppliers", "upsert_supplier",
		"list_supply_orders", "create_supply_order", "receive_supply_order_item",
	}
	for _, name := range expectedTools {
		if !toolNames[name] {
			t.Errorf("missing expected tool: %s", name)
		}
	}

	promptsRes, err := session.ListPrompts(ctx, nil)
	if err != nil {
		t.Fatalf("ListPrompts failed: %v", err)
	}
	if len(promptsRes.Prompts) != 4 {
		t.Fatalf("expected 4 prompts, got %d", len(promptsRes.Prompts))
	}

	resOut, err := session.ReadResource(ctx, &mcp.ReadResourceParams{URI: "inventory://overview"})
	if err != nil {
		t.Fatalf("ReadResource failed: %v", err)
	}
	var overview map[string]any
	if err := json.Unmarshal([]byte(resOut.Contents[0].Text), &overview); err != nil {
		t.Fatalf("invalid overview JSON: %v", err)
	}

	// 5. Organic 3-level category creation, fuzzy typo detection, intake & refinement
	shelf := mustCall(t, ctx, session, "upsert_location", map[string]any{
		"code": "GT-SHELF-A", "name": "GT Shelf A", "location_type": "shelf",
	})
	createdLocIDs = append(createdLocIDs, shelf["location"].(map[string]any)["id"].(string))

	boxA1 := mustCall(t, ctx, session, "upsert_location", map[string]any{
		"code": "GT-A1", "name": "GT Box A1", "parent": "GT-SHELF-A", "location_type": "box",
	})
	createdLocIDs = append(createdLocIDs, boxA1["location"].(map[string]any)["id"].(string))

	mcp17 := mustCall(t, ctx, session, "upsert_part", map[string]any{
		"code":     "GT-MCP23017-E/SP",
		"name":     "MCP23017 16-Bit I2C GPIO Expander",
		"category": "GT-Electronics / GT-ICs / GT-GPIO Expanders",
		"tags":     []string{"i2c", "gpio"},
	})
	createdPartIDs = append(createdPartIDs, mcp17["part"].(map[string]any)["id"].(string))

	cats := mustCall(t, ctx, session, "list_categories", map[string]any{"parent": "gt-electronics"})
	catList := cats["categories"].([]any)
	if len(catList) != 3 {
		t.Fatalf("expected 3 categories created organically, got %d", len(catList))
	}
	for _, raw := range catList {
		createdCatIDs = append(createdCatIDs, raw.(map[string]any)["id"].(string))
	}

	mustCall(t, ctx, session, "receive_stock", map[string]any{
		"part": "GT-MCP23017-E/SP", "location": "GT Box A1", "quantity": 4, "reason": "Initial fixture stock",
	})

	missOut, isErr := callJSON(t, ctx, session, "receive_stock", map[string]any{
		"part": "GT-MCP23027", "location": "GT Box A1", "quantity": 10,
	})
	if !isErr {
		t.Fatalf("expected isError=true for unknown GT-MCP23027, got %#v", missOut)
	}
	similar := missOut["details"].(map[string]any)["similar_parts"].([]any)
	if len(similar) == 0 || similar[0].(map[string]any)["code"] != "GT-MCP23017-E/SP" {
		t.Fatalf("expected GT-MCP23017-E/SP as top fuzzy match, got %#v", similar)
	}

	mcp27 := mustCall(t, ctx, session, "upsert_part", map[string]any{
		"code": "GT-MCP23027", "name": "MCP23027 Test Expander",
	})
	createdPartIDs = append(createdPartIDs, mcp27["part"].(map[string]any)["id"].(string))

	catRes := mustCall(t, ctx, session, "categorize_part", map[string]any{
		"part": "GT-MCP23027", "category": "GT-Electronics / GT-ICs / GT-I2C Expanders", "tags": []string{"i2c", "test"},
	})
	if cObj, ok := catRes["category"].(map[string]any); ok {
		createdCatIDs = append(createdCatIDs, cObj["id"].(string))
	}

	recRes := mustCall(t, ctx, session, "receive_stock", map[string]any{
		"part": "GT-MCP23027", "location": "GT Box A1", "quantity": 10, "reason": "Purchased 10pcs",
	})
	if recRes["new_quantity"].(float64) != 10 {
		t.Fatalf("expected new_quantity=10, got %v", recRes["new_quantity"])
	}

	locStock := mustCall(t, ctx, session, "get_location_stock", map[string]any{"location": "GT Shelf A"})
	foundInSubtree := false
	for _, raw := range locStock["items"].([]any) {
		item := raw.(map[string]any)
		if item["part_code"] == "GT-MCP23027" && item["quantity"].(float64) == 10 {
			foundInSubtree = true
		}
	}
	if !foundInSubtree {
		t.Fatalf("expected GT-MCP23027 (qty 10) inside GT Shelf A subtree")
	}

	hist := mustCall(t, ctx, session, "get_stock_history", map[string]any{"part": "GT-MCP23027"})
	if hist["count"].(float64) < 1 {
		t.Fatalf("expected at least 1 stock movement")
	}

	// 6. Replacements, check_availability, BOM & composite build
	locParts := mustCall(t, ctx, session, "upsert_location", map[string]any{"code": "GT-PARTS", "name": "GT Parts Bin", "location_type": "bin"})
	locBoards := mustCall(t, ctx, session, "upsert_location", map[string]any{"code": "GT-BOARDS", "name": "GT Boards Bin", "location_type": "bin"})
	createdLocIDs = append(createdLocIDs, locParts["location"].(map[string]any)["id"].(string), locBoards["location"].(map[string]any)["id"].(string))

	srd := mustCall(t, ctx, session, "upsert_part", map[string]any{"code": "GT-SRD-05V", "name": "Songle 5V Relay", "category": "GT-Electronics / GT-Relays"})
	g5le := mustCall(t, ctx, session, "upsert_part", map[string]any{"code": "GT-G5LE-5V", "name": "Omron 5V Relay", "category": "GT-Electronics / GT-Relays"})
	board := mustCall(t, ctx, session, "upsert_part", map[string]any{"code": "GT-V4-BOARD", "name": "V4 Relay Board", "category": "GT-Assemblies / GT-Relay Boards", "is_composite": true})
	createdPartIDs = append(createdPartIDs,
		srd["part"].(map[string]any)["id"].(string),
		g5le["part"].(map[string]any)["id"].(string),
		board["part"].(map[string]any)["id"].(string),
	)

	allCats := mustCall(t, ctx, session, "list_categories", map[string]any{})
	seenCat := map[string]bool{}
	for _, id := range createdCatIDs {
		seenCat[id] = true
	}
	for _, raw := range allCats["categories"].([]any) {
		cat := raw.(map[string]any)
		id := cat["id"].(string)
		if strings.HasPrefix(cat["slug"].(string), "gt-") && !seenCat[id] {
			createdCatIDs = append(createdCatIDs, id)
			seenCat[id] = true
		}
	}

	mustCall(t, ctx, session, "manage_replacement", map[string]any{
		"action": "add", "part": "GT-SRD-05V", "replacement_part": "GT-G5LE-5V", "bidirectional": true, "priority": 10,
	})
	mustCall(t, ctx, session, "receive_stock", map[string]any{"part": "GT-SRD-05V", "location": "GT-PARTS", "quantity": 6, "reason": "Test seed"})
	mustCall(t, ctx, session, "receive_stock", map[string]any{"part": "GT-G5LE-5V", "location": "GT-PARTS", "quantity": 4, "reason": "Test seed"})

	avail := mustCall(t, ctx, session, "check_availability", map[string]any{
		"items": []map[string]any{
			{"query_or_code": "GT-SRD-05V", "quantity": 8},
			{"query_or_code": "NONEXISTENT-XYZ-999", "quantity": 5},
		},
	})
	availItems := avail["items"].([]any)
	if availItems[0].(map[string]any)["status"] != "covered_by_replacements" {
		t.Fatalf("expected covered_by_replacements, got %#v", availItems[0])
	}
	if availItems[1].(map[string]any)["status"] != "not_in_stock" {
		t.Fatalf("expected not_in_stock, got %#v", availItems[1])
	}

	mustCall(t, ctx, session, "set_bom", map[string]any{
		"composite_part": "GT-V4-BOARD",
		"items":          []map[string]any{{"component_part": "GT-SRD-05V", "quantity": 4}},
	})

	ready := mustCall(t, ctx, session, "check_build_readiness", map[string]any{"composite_part": "GT-V4-BOARD"})
	if ready["can_build_direct"] != true || ready["max_buildable_with_replacements"].(float64) != 2 {
		t.Fatalf("unexpected build readiness: %#v", ready)
	}

	dry := mustCall(t, ctx, session, "build_composite_part", map[string]any{
		"composite_part": "GT-V4-BOARD", "quantity": 2, "target_location": "GT-BOARDS", "dry_run": true,
	})
	if dry["can_build"] != true || len(dry["used_replacements"].([]any)) == 0 {
		t.Fatalf("expected dry-run with replacement usage, got %#v", dry)
	}

	built := mustCall(t, ctx, session, "build_composite_part", map[string]any{
		"composite_part": "GT-V4-BOARD", "quantity": 1, "target_location": "GT-BOARDS", "notes": "Built one V4 board",
	})
	createdBuildIDs = append(createdBuildIDs, built["build_id"].(string))
	if built["composite_new_location_quantity"].(float64) != 1 {
		t.Fatalf("expected 1 built board, got %v", built["composite_new_location_quantity"])
	}

	// 7. Supplier & supply order receipt
	sup := mustCall(t, ctx, session, "upsert_supplier", map[string]any{"code": "GT-LCSC", "name": "LCSC Go Test"})
	createdSupIDs = append(createdSupIDs, sup["supplier"].(map[string]any)["id"].(string))

	order := mustCall(t, ctx, session, "create_supply_order", map[string]any{
		"order_number": "GT-PO-001",
		"supplier":     "GT-LCSC",
		"items": []map[string]any{
			{"part": "GT-SRD-05V", "quantity_ordered": 5, "unit_price": 0.42, "target_location": "GT-PARTS"},
		},
	})
	createdOrderIDs = append(createdOrderIDs, order["order"].(map[string]any)["id"].(string))
	itemID := order["items"].([]any)[0].(map[string]any)["id"].(string)

	recOrder := mustCall(t, ctx, session, "receive_supply_order_item", map[string]any{
		"order_item_id": itemID, "quantity": 5, "notes": "Go test receipt",
	})
	if recOrder["order_status"] != "received" {
		t.Fatalf("expected order_status=received, got %#v", recOrder)
	}

	// 8. Category parameters: inheritance, typing, validation, auto_define_missing, get_part & search filter
	mustCall(t, ctx, session, "upsert_category_parameter", map[string]any{
		"category":   "GT-Electronics",
		"key":        "mount",
		"name":       "Mount Type",
		"data_type":  "enum",
		"choices":    []string{"SMD", "THT", "Module"},
		"sort_order": 10,
	})
	mustCall(t, ctx, session, "upsert_category_parameter", map[string]any{
		"category":   "GT-Electronics / GT-Relays",
		"key":        "coil_voltage",
		"name":       "Coil Voltage",
		"data_type":  "number",
		"unit":       "V",
		"sort_order": 20,
	})

	catParams := mustCall(t, ctx, session, "list_category_parameters", map[string]any{
		"category": "GT-Relays",
	})
	if catParams["count"].(float64) != 2 {
		t.Fatalf("expected 2 effective parameters on GT-Relays, got %#v", catParams)
	}

	mustCall(t, ctx, session, "set_part_parameters", map[string]any{
		"part": "GT-SRD-05V",
		"parameters": map[string]any{
			"mount":        "THT",
			"coil_voltage": 5,
		},
	})

	// Reject invalid enum choice
	if badOut, isErr := callJSON(t, ctx, session, "set_part_parameters", map[string]any{
		"part":       "GT-SRD-05V",
		"parameters": map[string]any{"mount": "INVALID"},
	}); !isErr {
		t.Fatalf("expected enum validation error, got %#v", badOut)
	}

	// Auto-define missing parameter
	mustCall(t, ctx, session, "set_part_parameters", map[string]any{
		"part":                "GT-SRD-05V",
		"auto_define_missing": true,
		"parameters":          map[string]any{"latching": false},
	})

	partDetail := mustCall(t, ctx, session, "get_part", map[string]any{"part": "GT-SRD-05V"})
	if len(partDetail["parameters"].([]any)) < 3 {
		t.Fatalf("expected >= 3 effective parameters in get_part, got %#v", partDetail["parameters"])
	}

	filtered := mustCall(t, ctx, session, "search_parts", map[string]any{
		"category":   "GT-Relays",
		"parameters": map[string]any{"coil_voltage": "5", "mount": "THT"},
	})
	if filtered["count"].(float64) != 1 {
		t.Fatalf("expected 1 relay matching coil_voltage=5 & mount=THT, got %#v", filtered)
	}
}
