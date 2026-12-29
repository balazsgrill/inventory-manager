package server

import (
	"context"
	"math"
	"net/url"
	"strings"
	"time"

	"github.com/balazsgrill/inventory-manager/mcp/internal/client"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func registerSupplyTools(s *mcp.Server, c *client.Client) {
	type emptyIn struct{}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "list_suppliers",
		Description: "List all configured suppliers.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, _ emptyIn) (*mcp.CallToolResult, any, error) {
		var suppliers []client.SupplierRow
		if err := c.Get(ctx, "suppliers", url.Values{"order": {"name.asc"}}, &suppliers); err != nil {
			return jsonErr(err)
		}
		if suppliers == nil {
			suppliers = []client.SupplierRow{}
		}
		return jsonOK(map[string]any{
			"count":     len(suppliers),
			"suppliers": suppliers,
		})
	})

	type upsertSupplierIn struct {
		Code         string `json:"code" jsonschema:"Short unique code (e.g. 'DIGIKEY', 'LCSC')."`
		Name         string `json:"name"`
		WebsiteURL   string `json:"website_url,omitempty"`
		ContactEmail string `json:"contact_email,omitempty"`
		Notes        string `json:"notes,omitempty"`
	}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "upsert_supplier",
		Description: "Create or update a supplier matched by code.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in upsertSupplierIn) (*mcp.CallToolResult, any, error) {
		code := strings.TrimSpace(in.Code)
		name := strings.TrimSpace(in.Name)
		if code == "" || name == "" {
			return jsonErr(&client.APIError{Message: "code and name are required"})
		}
		var existing []struct {
			ID string `json:"id"`
		}
		if err := c.Get(ctx, "suppliers", url.Values{"code": {"ilike." + code}, "limit": {"1"}}, &existing); err != nil {
			return jsonErr(err)
		}
		body := map[string]any{
			"code":          strings.ToUpper(code),
			"name":          name,
			"website_url":   in.WebsiteURL,
			"contact_email": in.ContactEmail,
			"notes":         in.Notes,
		}
		if len(existing) > 0 {
			var updated []map[string]any
			if err := c.Patch(ctx, "suppliers", url.Values{"id": {"eq." + existing[0].ID}}, body, &updated); err != nil {
				return jsonErr(err)
			}
			return jsonOK(map[string]any{"action": "updated", "supplier": updated[0]})
		}
		var created []map[string]any
		if err := c.Post(ctx, "suppliers", nil, body, &created); err != nil {
			return jsonErr(err)
		}
		return jsonOK(map[string]any{"action": "created", "supplier": created[0]})
	})

	type listOrdersIn struct {
		Status string `json:"status,omitempty" jsonschema:"draft, ordered, partially_received, received, or cancelled."`
	}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "list_supply_orders",
		Description: "List supply orders with their supplier and line items.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in listOrdersIn) (*mcp.CallToolResult, any, error) {
		params := url.Values{
			"select": {"*,suppliers(id,code,name),supply_order_items(*,parts(id,code,name,unit),locations(id,code,name))"},
			"order":  {"created_at.desc"},
		}
		if in.Status != "" {
			params.Set("status", "eq."+in.Status)
		}
		var orders []map[string]any
		if err := c.Get(ctx, "supply_orders", params, &orders); err != nil {
			return jsonErr(err)
		}
		if orders == nil {
			orders = []map[string]any{}
		}
		return jsonOK(map[string]any{
			"count":  len(orders),
			"orders": orders,
		})
	})

	type orderItemIn struct {
		Part            string   `json:"part" jsonschema:"Part UUID, code, or name."`
		QuantityOrdered float64  `json:"quantity_ordered"`
		UnitPrice       *float64 `json:"unit_price,omitempty"`
		SupplierSKU     string   `json:"supplier_sku,omitempty"`
		TargetLocation  string   `json:"target_location,omitempty" jsonschema:"Default receiving location UUID, code, or name."`
		Notes           string   `json:"notes,omitempty"`
	}
	type createOrderIn struct {
		OrderNumber  string        `json:"order_number"`
		Supplier     string        `json:"supplier,omitempty" jsonschema:"Supplier UUID, code, or name."`
		Status       string        `json:"status,omitempty" jsonschema:"'draft' or 'ordered' (default 'ordered')."`
		OrderDate    string        `json:"order_date,omitempty" jsonschema:"ISO date YYYY-MM-DD."`
		ExpectedDate string        `json:"expected_date,omitempty" jsonschema:"ISO date YYYY-MM-DD."`
		ExternalURL  string        `json:"external_url,omitempty"`
		Currency     string        `json:"currency,omitempty"`
		TotalCost    *float64      `json:"total_cost,omitempty"`
		Notes        string        `json:"notes,omitempty"`
		Items        []orderItemIn `json:"items"`
	}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "create_supply_order",
		Description: "Create a supply order with one or more line items.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in createOrderIn) (*mcp.CallToolResult, any, error) {
		if strings.TrimSpace(in.OrderNumber) == "" || len(in.Items) == 0 {
			return jsonErr(&client.APIError{Message: "order_number and at least one item are required"})
		}
		var supplierID *string
		if strings.TrimSpace(in.Supplier) != "" {
			sup, err := c.ResolveSupplier(ctx, in.Supplier)
			if err != nil {
				return jsonErr(err)
			}
			id := sup.ID
			supplierID = &id
		}

		resolvedItems := make([]map[string]any, 0, len(in.Items))
		computedTotal := 0.0
		hasAnyPrice := false
		for _, item := range in.Items {
			if item.QuantityOrdered <= 0 {
				return jsonErr(&client.APIError{Message: "quantity_ordered must be greater than zero"})
			}
			p, err := c.ResolvePart(ctx, item.Part)
			if err != nil {
				return jsonErr(err)
			}
			var locID *string
			if strings.TrimSpace(item.TargetLocation) != "" {
				l, err := c.ResolveLocation(ctx, item.TargetLocation)
				if err != nil {
					return jsonErr(err)
				}
				id := l.ID
				locID = &id
			}
			if item.UnitPrice != nil {
				computedTotal += *item.UnitPrice * item.QuantityOrdered
				hasAnyPrice = true
			}
			resolvedItems = append(resolvedItems, map[string]any{
				"part_id":            p.ID,
				"supplier_sku":       item.SupplierSKU,
				"quantity_ordered":   item.QuantityOrdered,
				"quantity_received":  0,
				"unit_price":         item.UnitPrice,
				"target_location_id": locID,
				"notes":              item.Notes,
			})
		}

		var totalCost *float64 = in.TotalCost
		if totalCost == nil && hasAnyPrice {
			rounded := math.Round(computedTotal*10000) / 10000
			totalCost = &rounded
		}
		var expectedDate *string
		if strings.TrimSpace(in.ExpectedDate) != "" {
			ed := strings.TrimSpace(in.ExpectedDate)
			expectedDate = &ed
		}
		orderDate := strings.TrimSpace(in.OrderDate)
		if orderDate == "" {
			orderDate = time.Now().Format("2006-01-02")
		}

		var createdOrders []map[string]any
		if err := c.Post(ctx, "supply_orders", nil, map[string]any{
			"order_number":  strings.TrimSpace(in.OrderNumber),
			"supplier_id":   supplierID,
			"status":        stringOr(&in.Status, "ordered"),
			"order_date":    orderDate,
			"expected_date": expectedDate,
			"external_url":  in.ExternalURL,
			"currency":      stringOr(&in.Currency, "USD"),
			"total_cost":    totalCost,
			"notes":         in.Notes,
		}, &createdOrders); err != nil {
			return jsonErr(err)
		}
		order := createdOrders[0]
		orderID := order["id"].(string)
		for i := range resolvedItems {
			resolvedItems[i]["order_id"] = orderID
		}
		var createdItems []map[string]any
		if err := c.Post(ctx, "supply_order_items", nil, resolvedItems, &createdItems); err != nil {
			return jsonErr(err)
		}
		return jsonOK(map[string]any{"order": order, "items": createdItems})
	})

	type receiveOrderItemIn struct {
		OrderItemID string  `json:"order_item_id" jsonschema:"UUID of the supply_order_items row."`
		Quantity    float64 `json:"quantity"`
		Location    string  `json:"location,omitempty" jsonschema:"Optional override receiving location UUID, code, or name."`
		Notes       string  `json:"notes,omitempty"`
		PerformedBy string  `json:"performed_by,omitempty"`
	}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "receive_supply_order_item",
		Description: "Receive a partial or full quantity for a supply order line item into stock and update order status atomically.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in receiveOrderItemIn) (*mcp.CallToolResult, any, error) {
		if in.Quantity <= 0 {
			return jsonErr(&client.APIError{Message: "quantity must be greater than zero"})
		}
		var locID *string
		if strings.TrimSpace(in.Location) != "" {
			l, err := c.ResolveLocation(ctx, in.Location)
			if err != nil {
				return jsonErr(err)
			}
			id := l.ID
			locID = &id
		}
		var out map[string]any
		err := c.RPC(ctx, "receive_supply_order_item", map[string]any{
			"p_order_item_id": in.OrderItemID,
			"p_quantity":      in.Quantity,
			"p_location_id":   locID,
			"p_notes":         in.Notes,
			"p_performed_by":  stringOr(&in.PerformedBy, c.DefaultActor),
		}, &out)
		if err != nil {
			return jsonErr(err)
		}
		return jsonOK(out)
	})
}
