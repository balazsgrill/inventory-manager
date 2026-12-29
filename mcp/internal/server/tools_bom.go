package server

import (
	"context"
	"net/url"

	"github.com/balazsgrill/inventory-manager/mcp/internal/client"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func registerBomTools(s *mcp.Server, c *client.Client) {
	type bomItemIn struct {
		ComponentPart        string  `json:"component_part" jsonschema:"Component part UUID, code, or name."`
		Quantity             float64 `json:"quantity" jsonschema:"Quantity required per 1 unit of composite part."`
		ReferenceDesignators string  `json:"reference_designators,omitempty"`
		AllowReplacements    *bool   `json:"allow_replacements,omitempty" jsonschema:"Allow registered replacements for this BOM line (default true)."`
		Notes                string  `json:"notes,omitempty"`
	}
	type setBomIn struct {
		CompositePart   string      `json:"composite_part" jsonschema:"Composite/assembly part UUID, code, or name."`
		Items           []bomItemIn `json:"items"`
		ReplaceExisting *bool       `json:"replace_existing,omitempty" jsonschema:"Remove existing BOM items not in the provided list (default true)."`
	}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "set_bom",
		Description: "Define or update the bill of materials (BOM) for a composite part. Automatically marks the parent part as composite and prevents cyclic BOMs.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in setBomIn) (*mcp.CallToolResult, any, error) {
		if len(in.Items) == 0 {
			return jsonErr(&client.APIError{Message: "At least one BOM item is required"})
		}
		parent, err := c.ResolvePart(ctx, in.CompositePart)
		if err != nil {
			return jsonErr(err)
		}
		rows := make([]map[string]any, 0, len(in.Items))
		for _, item := range in.Items {
			if item.Quantity <= 0 {
				return jsonErr(&client.APIError{Message: "BOM item quantity must be greater than zero"})
			}
			comp, err := c.ResolvePart(ctx, item.ComponentPart)
			if err != nil {
				return jsonErr(err)
			}
			rows = append(rows, map[string]any{
				"parent_part_id":        parent.ID,
				"component_part_id":     comp.ID,
				"quantity":              item.Quantity,
				"reference_designators": item.ReferenceDesignators,
				"allow_replacements":    boolOr(item.AllowReplacements, true),
				"notes":                 item.Notes,
			})
		}

		if boolOr(in.ReplaceExisting, true) {
			if err := c.Delete(ctx, "bom_items", url.Values{"parent_part_id": {"eq." + parent.ID}}, nil); err != nil {
				return jsonErr(err)
			}
			var inserted []map[string]any
			if err := c.Post(ctx, "bom_items", nil, rows, &inserted); err != nil {
				return jsonErr(err)
			}
			return jsonOK(map[string]any{
				"composite_part": parent.Code,
				"action":         "replaced",
				"count":          len(inserted),
				"items":          inserted,
			})
		}

		results := make([]map[string]any, 0, len(rows))
		for _, row := range rows {
			var existing []struct {
				ID string `json:"id"`
			}
			if err := c.Get(ctx, "bom_items", url.Values{
				"parent_part_id":    {"eq." + parent.ID},
				"component_part_id": {"eq." + row["component_part_id"].(string)},
				"limit":             {"1"},
			}, &existing); err != nil {
				return jsonErr(err)
			}
			if len(existing) > 0 {
				var upd []map[string]any
				if err := c.Patch(ctx, "bom_items", url.Values{"id": {"eq." + existing[0].ID}}, row, &upd); err != nil {
					return jsonErr(err)
				}
				results = append(results, upd[0])
			} else {
				var ins []map[string]any
				if err := c.Post(ctx, "bom_items", nil, row, &ins); err != nil {
					return jsonErr(err)
				}
				results = append(results, ins[0])
			}
		}
		return jsonOK(map[string]any{
			"composite_part": parent.Code,
			"action":         "merged",
			"count":          len(results),
			"items":          results,
		})
	})

	type checkBuildIn struct {
		CompositePart     string   `json:"composite_part" jsonschema:"Composite part UUID, code, or name."`
		Quantity          *float64 `json:"quantity,omitempty" jsonschema:"Quantity to check (default 1)."`
		AllowReplacements *bool    `json:"allow_replacements,omitempty" jsonschema:"Allow registered replacements (default true)."`
	}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "check_build_readiness",
		Description: "Check whether a composite part can be built in the requested quantity, showing direct stock, eligible replacements, shortages, and maximum buildable counts.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in checkBuildIn) (*mcp.CallToolResult, any, error) {
		p, err := c.ResolvePart(ctx, in.CompositePart)
		if err != nil {
			return jsonErr(err)
		}
		qty := floatOr(in.Quantity, 1)
		if qty <= 0 {
			return jsonErr(&client.APIError{Message: "quantity must be greater than zero"})
		}
		var out map[string]any
		err = c.RPC(ctx, "check_build_availability", map[string]any{
			"p_composite_part_id":  p.ID,
			"p_quantity":           qty,
			"p_allow_replacements": boolOr(in.AllowReplacements, true),
		}, &out)
		if err != nil {
			return jsonErr(err)
		}
		return jsonOK(out)
	})

	type buildCompositeIn struct {
		CompositePart     string   `json:"composite_part" jsonschema:"Composite part UUID, code, or name."`
		Quantity          *float64 `json:"quantity,omitempty" jsonschema:"Quantity to build (default 1)."`
		TargetLocation    string   `json:"target_location,omitempty" jsonschema:"Destination location for built units. Auto-selected if stocked in exactly one location."`
		SourceLocation    string   `json:"source_location,omitempty" jsonschema:"Optional preferred source location (and descendants) to draw components from first."`
		AllowReplacements *bool    `json:"allow_replacements,omitempty" jsonschema:"Allow registered replacements (default true)."`
		Notes             string   `json:"notes,omitempty"`
		PerformedBy       string   `json:"performed_by,omitempty"`
		DryRun            bool     `json:"dry_run,omitempty" jsonschema:"Preview consumption plan and replacements without modifying stock."`
	}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "build_composite_part",
		Description: "Build one or more units of a composite part by atomically consuming BOM components (using replacements if enabled and needed) and adding finished units to the target location. Supports dry_run preview.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in buildCompositeIn) (*mcp.CallToolResult, any, error) {
		p, err := c.ResolvePart(ctx, in.CompositePart)
		if err != nil {
			return jsonErr(err)
		}
		qty := floatOr(in.Quantity, 1)
		if qty <= 0 {
			return jsonErr(&client.APIError{Message: "quantity must be greater than zero"})
		}
		var targetLocID, sourceLocID *string
		if in.TargetLocation != "" {
			l, err := c.ResolveLocation(ctx, in.TargetLocation)
			if err != nil {
				return jsonErr(err)
			}
			id := l.ID
			targetLocID = &id
		}
		if in.SourceLocation != "" {
			l, err := c.ResolveLocation(ctx, in.SourceLocation)
			if err != nil {
				return jsonErr(err)
			}
			id := l.ID
			sourceLocID = &id
		}
		var out map[string]any
		err = c.RPC(ctx, "build_composite_part", map[string]any{
			"p_composite_part_id":  p.ID,
			"p_quantity":           qty,
			"p_target_location_id": targetLocID,
			"p_allow_replacements": boolOr(in.AllowReplacements, true),
			"p_source_location_id": sourceLocID,
			"p_notes":              in.Notes,
			"p_performed_by":       stringOr(&in.PerformedBy, c.DefaultActor),
			"p_dry_run":            in.DryRun,
		}, &out)
		if err != nil {
			return jsonErr(err)
		}
		return jsonOK(out)
	})
}
