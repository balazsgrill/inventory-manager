package server

import (
	"context"
	"fmt"

	"github.com/balazsgrill/inventory-manager/mcp/internal/client"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func registerStockTools(s *mcp.Server, c *client.Client) {
	type receiveStockIn struct {
		Part        string  `json:"part" jsonschema:"Part UUID, exact code, or exact name."`
		Location    string  `json:"location" jsonschema:"Destination location UUID, code, name, or path."`
		Quantity    float64 `json:"quantity" jsonschema:"Positive quantity received."`
		Reason      string  `json:"reason,omitempty" jsonschema:"Human-readable reason or note."`
		PerformedBy string  `json:"performed_by,omitempty"`
	}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "receive_stock",
		Description: "Add newly purchased or found stock of a part into a storage location. Logs a 'receive' movement atomically.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in receiveStockIn) (*mcp.CallToolResult, any, error) {
		if in.Quantity <= 0 {
			return jsonErr(&client.APIError{Message: "quantity must be greater than zero"})
		}
		p, err := c.ResolvePart(ctx, in.Part)
		if err != nil {
			return jsonErr(err)
		}
		l, err := c.ResolveLocation(ctx, in.Location)
		if err != nil {
			return jsonErr(err)
		}
		var out map[string]any
		err = c.RPC(ctx, "adjust_stock", map[string]any{
			"p_part_id":       p.ID,
			"p_location_id":   l.ID,
			"p_delta":         in.Quantity,
			"p_new_quantity":  nil,
			"p_movement_type": "receive",
			"p_reason":        stringOr(&in.Reason, "Stock received"),
			"p_performed_by":  stringOr(&in.PerformedBy, c.DefaultActor),
		}, &out)
		if err != nil {
			return jsonErr(err)
		}
		return jsonOK(out)
	})

	type consumeStockIn struct {
		Part        string  `json:"part" jsonschema:"Part UUID, exact code, or exact name."`
		Location    string  `json:"location,omitempty" jsonschema:"Source location UUID, code, or name. Auto-selected if stocked in exactly one location."`
		Quantity    float64 `json:"quantity" jsonschema:"Positive quantity consumed."`
		Reason      string  `json:"reason,omitempty"`
		PerformedBy string  `json:"performed_by,omitempty"`
	}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "consume_stock",
		Description: "Remove/consume stock of a part from a location. If location is omitted and the part is only stocked in one location, that location is used automatically.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in consumeStockIn) (*mcp.CallToolResult, any, error) {
		if in.Quantity <= 0 {
			return jsonErr(&client.APIError{Message: "quantity must be greater than zero"})
		}
		p, err := c.ResolvePart(ctx, in.Part)
		if err != nil {
			return jsonErr(err)
		}
		var locID string
		if in.Location != "" {
			l, err := c.ResolveLocation(ctx, in.Location)
			if err != nil {
				return jsonErr(err)
			}
			locID = l.ID
		} else if len(p.Locations) == 1 {
			locID = p.Locations[0].LocationID
		} else {
			return jsonErr(&client.APIError{
				Message: fmt.Sprintf("Location is required to consume %s: currently stocked in %d locations.", p.Code, len(p.Locations)),
				Details: map[string]any{"locations": p.Locations},
			})
		}
		var out map[string]any
		err = c.RPC(ctx, "adjust_stock", map[string]any{
			"p_part_id":       p.ID,
			"p_location_id":   locID,
			"p_delta":         -in.Quantity,
			"p_new_quantity":  nil,
			"p_movement_type": "consume",
			"p_reason":        stringOr(&in.Reason, "Stock consumed"),
			"p_performed_by":  stringOr(&in.PerformedBy, c.DefaultActor),
		}, &out)
		if err != nil {
			return jsonErr(err)
		}
		return jsonOK(out)
	})

	type adjustStockIn struct {
		Part        string   `json:"part" jsonschema:"Part UUID, exact code, or exact name."`
		Location    string   `json:"location" jsonschema:"Location UUID, code, or name."`
		Delta       *float64 `json:"delta,omitempty" jsonschema:"Signed change to apply (mutually exclusive with new_quantity)."`
		NewQuantity *float64 `json:"new_quantity,omitempty" jsonschema:"Exact recounted quantity >= 0 (mutually exclusive with delta)."`
		Reason      string   `json:"reason,omitempty"`
		PerformedBy string   `json:"performed_by,omitempty"`
	}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "adjust_stock",
		Description: "Adjust stock at a location by a signed delta OR by setting an exact recounted quantity. Provide exactly one of delta or new_quantity.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in adjustStockIn) (*mcp.CallToolResult, any, error) {
		if (in.Delta == nil) == (in.NewQuantity == nil) {
			return jsonErr(&client.APIError{Message: "Specify exactly one of delta or new_quantity."})
		}
		if in.NewQuantity != nil && *in.NewQuantity < 0 {
			return jsonErr(&client.APIError{Message: "new_quantity must be >= 0"})
		}
		p, err := c.ResolvePart(ctx, in.Part)
		if err != nil {
			return jsonErr(err)
		}
		l, err := c.ResolveLocation(ctx, in.Location)
		if err != nil {
			return jsonErr(err)
		}
		var out map[string]any
		err = c.RPC(ctx, "adjust_stock", map[string]any{
			"p_part_id":       p.ID,
			"p_location_id":   l.ID,
			"p_delta":         in.Delta,
			"p_new_quantity":  in.NewQuantity,
			"p_movement_type": "adjust",
			"p_reason":        stringOr(&in.Reason, "Inventory adjustment"),
			"p_performed_by":  stringOr(&in.PerformedBy, c.DefaultActor),
		}, &out)
		if err != nil {
			return jsonErr(err)
		}
		return jsonOK(out)
	})

	type moveStockIn struct {
		Part         string  `json:"part" jsonschema:"Part UUID, exact code, or exact name."`
		FromLocation string  `json:"from_location" jsonschema:"Source location UUID, code, or name."`
		ToLocation   string  `json:"to_location" jsonschema:"Destination location UUID, code, or name."`
		Quantity     float64 `json:"quantity" jsonschema:"Positive quantity to transfer."`
		Reason       string  `json:"reason,omitempty"`
		PerformedBy  string  `json:"performed_by,omitempty"`
	}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "move_stock",
		Description: "Atomically transfer a quantity of a part from one storage location to another.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in moveStockIn) (*mcp.CallToolResult, any, error) {
		if in.Quantity <= 0 {
			return jsonErr(&client.APIError{Message: "quantity must be greater than zero"})
		}
		p, err := c.ResolvePart(ctx, in.Part)
		if err != nil {
			return jsonErr(err)
		}
		fromLoc, err := c.ResolveLocation(ctx, in.FromLocation)
		if err != nil {
			return jsonErr(err)
		}
		toLoc, err := c.ResolveLocation(ctx, in.ToLocation)
		if err != nil {
			return jsonErr(err)
		}
		var out map[string]any
		err = c.RPC(ctx, "move_stock", map[string]any{
			"p_part_id":          p.ID,
			"p_from_location_id": fromLoc.ID,
			"p_to_location_id":   toLoc.ID,
			"p_quantity":         in.Quantity,
			"p_reason":           stringOr(&in.Reason, "Moved stock"),
			"p_performed_by":     stringOr(&in.PerformedBy, c.DefaultActor),
		}, &out)
		if err != nil {
			return jsonErr(err)
		}
		return jsonOK(out)
	})
}
