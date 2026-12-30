package server

import (
	"context"
	"fmt"
	"net/url"
	"strings"

	"github.com/balazsgrill/inventory-manager/mcp/internal/client"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func inferParamType(v any) string {
	switch v.(type) {
	case bool:
		return "boolean"
	case float64, float32, int, int64, int32:
		return "number"
	default:
		return "text"
	}
}

func registerParameterTools(s *mcp.Server, c *client.Client) {
	type listCatParamsIn struct {
		Category         string `json:"category" jsonschema:"Category UUID, slug, name, or path."`
		IncludeInherited *bool  `json:"include_inherited,omitempty" jsonschema:"Include parameters inherited from parent categories (default true)."`
	}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "list_category_parameters",
		Description: "List parameter definitions for a category, including inherited parameters from ancestor categories by default.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in listCatParamsIn) (*mcp.CallToolResult, any, error) {
		cat, err := c.ResolveCategory(ctx, in.Category)
		if err != nil {
			return jsonErr(err)
		}
		includeInherited := boolOr(in.IncludeInherited, true)
		params := url.Values{
			"category_id": {"eq." + cat.ID},
			"order":       {"sort_order.asc,key.asc"},
		}
		if !includeInherited {
			params.Set("is_inherited", "eq.false")
		}
		var rows []client.CategoryParameterRow
		if err := c.Get(ctx, "v_category_parameters", params, &rows); err != nil {
			return jsonErr(err)
		}
		if rows == nil {
			rows = []client.CategoryParameterRow{}
		}
		return jsonOK(map[string]any{
			"category":          cat,
			"include_inherited": includeInherited,
			"count":             len(rows),
			"parameters":        rows,
		})
	})

	type upsertCatParamIn struct {
		Category                string   `json:"category" jsonschema:"Category UUID, slug, name, or '/'-delimited path."`
		CreateCategoryIfMissing *bool    `json:"create_category_if_missing,omitempty" jsonschema:"Automatically create missing categories along the path (default true)."`
		Key                     string   `json:"key" jsonschema:"Stable parameter key (e.g. 'resistance', 'package', 'coil_voltage'). Slugified to lowercase."`
		Name                    string   `json:"name" jsonschema:"Human-readable display name (e.g. 'Resistance')."`
		DataType                string   `json:"data_type,omitempty" jsonschema:"text, number, boolean, or enum (default 'text')."`
		Unit                    string   `json:"unit,omitempty" jsonschema:"Display unit (e.g. 'ohm', 'V', 'uF', '%')."`
		Choices                 []string `json:"choices,omitempty" jsonschema:"Allowed choices when data_type='enum'."`
		DefaultValue            *string  `json:"default_value,omitempty" jsonschema:"Optional default value hint."`
		IsRequired              *bool    `json:"is_required,omitempty"`
		SortOrder               *int     `json:"sort_order,omitempty" jsonschema:"Display order (default 100)."`
		Description             string   `json:"description,omitempty"`
	}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "upsert_category_parameter",
		Description: "Define or update a typed parameter on a category. Child categories inherit parameters automatically and can override by key.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in upsertCatParamIn) (*mcp.CallToolResult, any, error) {
		var cat *client.CategoryTreeRow
		var err error
		if boolOr(in.CreateCategoryIfMissing, true) {
			cat, err = c.EnsureCategoryPath(ctx, in.Category, "")
		} else {
			cat, err = c.ResolveCategory(ctx, in.Category)
		}
		if err != nil {
			return jsonErr(err)
		}

		key := client.Slugify(strings.ReplaceAll(in.Key, "_", "-"))
		if key == "" {
			key = client.Slugify(in.Name)
		}
		if key == "" {
			return jsonErr(&client.APIError{Message: "key or name is required"})
		}
		// Allow underscore-style keys cleanly if explicitly provided
		rawKey := strings.ToLower(strings.TrimSpace(in.Key))
		if rawKey != "" {
			rawKey = strings.ReplaceAll(rawKey, " ", "_")
			key = rawKey
		}

		name := strings.TrimSpace(in.Name)
		if name == "" {
			name = key
		}
		dataType := strings.ToLower(strings.TrimSpace(in.DataType))
		if dataType == "" {
			dataType = "text"
		}
		switch dataType {
		case "text", "number", "boolean", "enum":
		default:
			return jsonErr(&client.APIError{Message: fmt.Sprintf("invalid data_type %q (expected text, number, boolean, or enum)", dataType)})
		}

		choices := in.Choices
		if choices == nil {
			choices = []string{}
		}

		body := map[string]any{
			"category_id":   cat.ID,
			"key":           key,
			"name":          name,
			"data_type":     dataType,
			"unit":          strings.TrimSpace(in.Unit),
			"choices":       choices,
			"default_value": in.DefaultValue,
			"is_required":   boolOr(in.IsRequired, false),
			"sort_order":    intOr(in.SortOrder, 100),
			"description":   in.Description,
		}

		var existing []struct {
			ID string `json:"id"`
		}
		if err := c.Get(ctx, "category_parameters", url.Values{
			"category_id": {"eq." + cat.ID},
			"key":         {"eq." + key},
			"limit":       {"1"},
		}, &existing); err != nil {
			return jsonErr(err)
		}
		if len(existing) > 0 {
			var updated []map[string]any
			if err := c.Patch(ctx, "category_parameters", url.Values{"id": {"eq." + existing[0].ID}}, body, &updated); err != nil {
				return jsonErr(err)
			}
			return jsonOK(map[string]any{"action": "updated", "category": cat.FullPath, "parameter": updated[0]})
		}
		var created []map[string]any
		if err := c.Post(ctx, "category_parameters", nil, body, &created); err != nil {
			return jsonErr(err)
		}
		return jsonOK(map[string]any{"action": "created", "category": cat.FullPath, "parameter": created[0]})
	})

	type deleteCatParamIn struct {
		ParameterID string `json:"parameter_id,omitempty" jsonschema:"UUID of category_parameters row."`
		Category    string `json:"category,omitempty" jsonschema:"Category UUID, slug, name, or path (when deleting by category + key)."`
		Key         string `json:"key,omitempty" jsonschema:"Parameter key (when deleting by category + key)."`
	}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "delete_category_parameter",
		Description: "Delete a parameter definition from a category by parameter_id or by category + key. Note: cascades to stored part values for that parameter.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in deleteCatParamIn) (*mcp.CallToolResult, any, error) {
		var params url.Values
		if strings.TrimSpace(in.ParameterID) != "" {
			params = url.Values{"id": {"eq." + strings.TrimSpace(in.ParameterID)}}
		} else if strings.TrimSpace(in.Category) != "" && strings.TrimSpace(in.Key) != "" {
			cat, err := c.ResolveCategory(ctx, in.Category)
			if err != nil {
				return jsonErr(err)
			}
			params = url.Values{
				"category_id": {"eq." + cat.ID},
				"key":         {"eq." + strings.ToLower(strings.TrimSpace(in.Key))},
			}
		} else {
			return jsonErr(&client.APIError{Message: "Provide either parameter_id or both category and key"})
		}
		var deleted []map[string]any
		if err := c.Delete(ctx, "category_parameters", params, &deleted); err != nil {
			return jsonErr(err)
		}
		return jsonOK(map[string]any{"deleted_count": len(deleted), "deleted": deleted})
	})

	type setPartParamsIn struct {
		Part              string         `json:"part" jsonschema:"Part UUID, exact code, or exact name."`
		Parameters        map[string]any `json:"parameters" jsonschema:"Object mapping parameter keys to values (set value to null to clear)."`
		Replace           *bool          `json:"replace,omitempty" jsonschema:"Remove existing parameter values not present in parameters (default false)."`
		AutoDefineMissing *bool          `json:"auto_define_missing,omitempty" jsonschema:"Automatically create missing parameter definitions on the part's category, inferring type from value (default false)."`
	}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "set_part_parameters",
		Description: "Set or clear typed parameter values on a part based on its category's parameter definitions (and inherited ancestor parameters). Optionally auto-define missing parameter keys on the part's category.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in setPartParamsIn) (*mcp.CallToolResult, any, error) {
		if in.Parameters == nil {
			return jsonErr(&client.APIError{Message: "parameters object is required"})
		}
		p, err := c.ResolvePart(ctx, in.Part)
		if err != nil {
			return jsonErr(err)
		}
		if p.CategoryID == nil || *p.CategoryID == "" {
			return jsonErr(&client.APIError{Message: fmt.Sprintf("Part %s has no category assigned; categorize it first", p.Code)})
		}

		if boolOr(in.AutoDefineMissing, false) {
			var existing []client.CategoryParameterRow
			if err := c.Get(ctx, "v_category_parameters", url.Values{
				"category_id": {"eq." + *p.CategoryID},
			}, &existing); err != nil {
				return jsonErr(err)
			}
			known := map[string]bool{}
			for _, row := range existing {
				known[strings.ToLower(row.Key)] = true
				known[strings.ToLower(row.ParameterID)] = true
			}
			for k, v := range in.Parameters {
				if v == nil {
					continue
				}
				lk := strings.ToLower(strings.TrimSpace(k))
				if known[lk] {
					continue
				}
				display := strings.ReplaceAll(lk, "_", " ")
				if len(display) > 0 {
					display = strings.ToUpper(display[:1]) + display[1:]
				}
				if err := c.Post(ctx, "category_parameters", nil, map[string]any{
					"category_id": *p.CategoryID,
					"key":         lk,
					"name":        display,
					"data_type":   inferParamType(v),
					"sort_order":  100,
				}, nil); err != nil {
					return jsonErr(err)
				}
				known[lk] = true
			}
		}

		var out map[string]any
		err = c.RPC(ctx, "set_part_parameters", map[string]any{
			"p_part_id": p.ID,
			"p_values":  in.Parameters,
			"p_replace": boolOr(in.Replace, false),
		}, &out)
		if err != nil {
			return jsonErr(err)
		}
		return jsonOK(out)
	})
}
