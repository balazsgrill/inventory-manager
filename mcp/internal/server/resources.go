package server

import (
	"context"
	"encoding/json"
	"net/url"

	"github.com/balazsgrill/inventory-manager/mcp/internal/client"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func registerResources(s *mcp.Server, c *client.Client) {
	s.AddResource(&mcp.Resource{
		URI:         "inventory://overview",
		Name:        "inventory-overview",
		Description: "Live inventory summary: counts, category tree, location tree, low-stock items, and composite parts.",
		MIMEType:    "application/json",
	}, func(ctx context.Context, req *mcp.ReadResourceRequest) (*mcp.ReadResourceResult, error) {
		var parts []client.PartSummary
		var categories []client.CategoryTreeRow
		var locations []client.LocationTreeRow
		var openOrders []map[string]any

		if err := c.Get(ctx, "v_part_stock_summary", url.Values{"order": {"code.asc"}}, &parts); err != nil {
			return nil, err
		}
		if err := c.Get(ctx, "v_categories_tree", url.Values{"order": {"full_path.asc"}}, &categories); err != nil {
			return nil, err
		}
		if err := c.Get(ctx, "v_locations_tree", url.Values{"order": {"full_path.asc"}}, &locations); err != nil {
			return nil, err
		}
		if err := c.Get(ctx, "supply_orders", url.Values{
			"status": {"in.(draft,ordered,partially_received)"},
			"select": {"id,order_number,status,expected_date"},
		}, &openOrders); err != nil {
			return nil, err
		}
		if categories == nil {
			categories = []client.CategoryTreeRow{}
		}
		if locations == nil {
			locations = []client.LocationTreeRow{}
		}
		if openOrders == nil {
			openOrders = []map[string]any{}
		}

		lowStock := make([]map[string]any, 0)
		composites := make([]map[string]any, 0)
		totalUnits := 0.0
		for _, p := range parts {
			totalUnits += p.DirectStock
			if p.IsLowStock {
				lowStock = append(lowStock, map[string]any{
					"code":         p.Code,
					"name":         p.Name,
					"direct_stock": p.DirectStock,
					"min_stock":    p.MinStock,
					"unit":         p.Unit,
				})
			}
			if p.IsComposite {
				composites = append(composites, map[string]any{
					"code":           p.Code,
					"name":           p.Name,
					"direct_stock":   p.DirectStock,
					"bom_item_count": p.BomItemCount,
				})
			}
		}

		payload := map[string]any{
			"summary": map[string]any{
				"total_parts":          len(parts),
				"total_units_on_hand":  totalUnits,
				"low_stock_count":      len(lowStock),
				"composite_part_count": len(composites),
				"category_count":       len(categories),
				"location_count":       len(locations),
				"open_order_count":     len(openOrders),
			},
			"low_stock_parts": lowStock,
			"composite_parts": composites,
			"open_orders":     openOrders,
			"categories":      categories,
			"locations":       locations,
		}
		b, err := json.MarshalIndent(payload, "", "  ")
		if err != nil {
			return nil, err
		}
		return &mcp.ReadResourceResult{
			Contents: []*mcp.ResourceContents{
				{
					URI:      req.Params.URI,
					MIMEType: "application/json",
					Text:     string(b),
				},
			},
		}, nil
	})
}
