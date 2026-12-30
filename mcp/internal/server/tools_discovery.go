package server

import (
	"context"
	"fmt"
	"net/url"
	"strconv"
	"strings"

	"github.com/balazsgrill/inventory-manager/mcp/internal/client"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func registerDiscoveryTools(s *mcp.Server, c *client.Client) {
	type searchPartsIn struct {
		Query       string            `json:"query,omitempty" jsonschema:"Part code, name, keyword, parameter value, or tag to search for. Empty returns all parts."`
		Category    string            `json:"category,omitempty" jsonschema:"Filter by category UUID, slug, name, or path (includes sub-categories)."`
		OnlyInStock bool              `json:"only_in_stock,omitempty" jsonschema:"Only return parts with effective stock > 0."`
		Parameters  map[string]string `json:"parameters,omitempty" jsonschema:"Optional parameter key->value filter (case-insensitive substring match)."`
		Limit       *int              `json:"limit,omitempty" jsonschema:"Maximum number of results (1-200, default 25)."`
	}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "search_parts",
		Description: "Search parts by code, name, description, tag, parameter value, or attribute using exact and fuzzy trigram matching. Returns direct stock, replacement stock, effective stock, category path, parameters, and storage locations.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in searchPartsIn) (*mcp.CallToolResult, any, error) {
		var catID *string
		if in.Category != "" {
			cat, err := c.ResolveCategory(ctx, in.Category)
			if err != nil {
				return jsonErr(err)
			}
			id := cat.ID
			catID = &id
		}
		limit := intOr(in.Limit, 25)
		if limit < 1 {
			limit = 1
		}
		if limit > 200 {
			limit = 200
		}
		fetchLimit := limit
		if len(in.Parameters) > 0 {
			fetchLimit = 200
		}
		results, err := c.SearchPartsRanked(ctx, in.Query, catID, in.OnlyInStock, fetchLimit)
		if err != nil {
			return jsonErr(err)
		}
		if len(in.Parameters) > 0 {
			filtered := make([]client.PartSummary, 0, len(results))
			for _, p := range results {
				match := true
				for fk, fv := range in.Parameters {
					want := strings.ToLower(strings.TrimSpace(fv))
					raw, ok := p.Parameters[strings.ToLower(strings.TrimSpace(fk))]
					if !ok {
						// Also try exact key casing
						raw, ok = p.Parameters[fk]
					}
					if !ok {
						match = false
						break
					}
					entry, ok := raw.(map[string]any)
					if !ok {
						match = false
						break
					}
					got := strings.ToLower(fmt.Sprint(entry["value"]))
					if !strings.Contains(got, want) {
						match = false
						break
					}
				}
				if match {
					filtered = append(filtered, p)
					if len(filtered) >= limit {
						break
					}
				}
			}
			results = filtered
		}
		return jsonOK(map[string]any{
			"query": in.Query,
			"count": len(results),
			"parts": results,
		})
	})

	type getPartIn struct {
		Part string `json:"part" jsonschema:"Part UUID, exact code, or exact name."`
	}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "get_part",
		Description: "Fetch the complete record for a part: metadata, stock by location, BOM (if composite), used-in assemblies, valid replacements with live stock, supplier/datasheet links, and recent movements.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in getPartIn) (*mcp.CallToolResult, any, error) {
		summary, err := c.ResolvePart(ctx, in.Part)
		if err != nil {
			return jsonErr(err)
		}
		var bom, usedIn, replacements, links, movements []map[string]any
		if err := c.Get(ctx, "v_bom_items_detail", url.Values{
			"parent_part_id": {"eq." + summary.ID},
			"order":          {"component_code.asc"},
		}, &bom); err != nil {
			return jsonErr(err)
		}
		if err := c.Get(ctx, "v_bom_items_detail", url.Values{
			"component_part_id": {"eq." + summary.ID},
			"order":             {"parent_code.asc"},
		}, &usedIn); err != nil {
			return jsonErr(err)
		}
		if err := c.Get(ctx, "v_part_replacements", url.Values{
			"part_id": {"eq." + summary.ID},
			"order":   {"priority.asc,replacement_code.asc"},
		}, &replacements); err != nil {
			return jsonErr(err)
		}
		if err := c.Get(ctx, "part_links", url.Values{
			"part_id": {"eq." + summary.ID},
			"select":  {"*,suppliers(id,code,name,website_url)"},
			"order":   {"link_type.asc,title.asc"},
		}, &links); err != nil {
			return jsonErr(err)
		}
		if err := c.Get(ctx, "v_stock_movements_detail", url.Values{
			"part_id": {"eq." + summary.ID},
			"order":   {"created_at.desc"},
			"limit":   {"20"},
		}, &movements); err != nil {
			return jsonErr(err)
		}
		var effectiveParams []client.PartEffectiveParameterRow
		if err := c.Get(ctx, "v_part_effective_parameters", url.Values{
			"part_id": {"eq." + summary.ID},
			"order":   {"is_orphaned.asc,sort_order.asc,key.asc"},
		}, &effectiveParams); err != nil {
			return jsonErr(err)
		}
		if bom == nil {
			bom = []map[string]any{}
		}
		if usedIn == nil {
			usedIn = []map[string]any{}
		}
		if replacements == nil {
			replacements = []map[string]any{}
		}
		if links == nil {
			links = []map[string]any{}
		}
		if movements == nil {
			movements = []map[string]any{}
		}
		if effectiveParams == nil {
			effectiveParams = []client.PartEffectiveParameterRow{}
		}
		return jsonOK(map[string]any{
			"id":                summary.ID,
			"code":              summary.Code,
			"name":              summary.Name,
			"description":       summary.Description,
			"category_id":       summary.CategoryID,
			"category_slug":     summary.CategorySlug,
			"category_name":     summary.CategoryName,
			"category_path":     summary.CategoryPath,
			"unit":              summary.Unit,
			"is_composite":      summary.IsComposite,
			"min_stock":         summary.MinStock,
			"tags":              summary.Tags,
			"attributes":        summary.Attributes,
			"parameters":        effectiveParams,
			"direct_stock":      summary.DirectStock,
			"replacement_stock": summary.ReplacementStock,
			"effective_stock":   summary.EffectiveStock,
			"is_low_stock":      summary.IsLowStock,
			"bom_item_count":    summary.BomItemCount,
			"used_in_count":     summary.UsedInCount,
			"replacement_count": summary.ReplacementCount,
			"locations":         summary.Locations,
			"bom":               bom,
			"used_in":           usedIn,
			"replacements":      replacements,
			"links":             links,
			"recent_movements":  movements,
		})
	})

	type availabilityItem struct {
		QueryOrCode       string   `json:"query_or_code" jsonschema:"Exact part code, UUID, name, or search keyword."`
		Quantity          *float64 `json:"quantity,omitempty" jsonschema:"Required quantity (default 1)."`
		AllowReplacements *bool    `json:"allow_replacements,omitempty" jsonschema:"Include stock from registered replacement parts (default true)."`
	}
	type checkAvailabilityIn struct {
		Items []availabilityItem `json:"items" jsonschema:"List of required parts/keywords and quantities to check."`
	}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "check_availability",
		Description: "Batch design-time availability check. Before selecting new parts or ordering, pass required parts/keywords and quantities to see exact matches, fuzzy candidates, valid in-stock replacements, and shortages.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in checkAvailabilityIn) (*mcp.CallToolResult, any, error) {
		if len(in.Items) == 0 {
			return jsonErr(&client.APIError{Message: "At least one item is required"})
		}
		results := make([]map[string]any, 0, len(in.Items))
		shortages := make([]map[string]any, 0)
		allSatisfiedExact := true

		for _, item := range in.Items {
			qty := floatOr(item.Quantity, 1)
			if qty <= 0 {
				return jsonErr(&client.APIError{Message: fmt.Sprintf("Quantity must be positive for %q", item.QueryOrCode)})
			}
			allowRepl := boolOr(item.AllowReplacements, true)

			exact, err := c.FindPartExact(ctx, item.QueryOrCode)
			if err != nil {
				return jsonErr(err)
			}
			if exact != nil {
				var replacements []map[string]any
				if allowRepl {
					if err := c.Get(ctx, "v_part_replacements", url.Values{
						"part_id": {"eq." + exact.ID},
						"order":   {"priority.asc,replacement_stock.desc"},
					}, &replacements); err != nil {
						return jsonErr(err)
					}
				}
				if replacements == nil {
					replacements = []map[string]any{}
				}
				available := exact.DirectStock
				if allowRepl {
					available = exact.EffectiveStock
				}
				shortage := qty - available
				if shortage < 0 {
					shortage = 0
				}
				status := "insufficient"
				if exact.DirectStock >= qty {
					status = "in_stock"
				} else if available >= qty {
					status = "covered_by_replacements"
				} else {
					allSatisfiedExact = false
				}
				if shortage > 0 {
					shortages = append(shortages, map[string]any{
						"query_or_code": item.QueryOrCode,
						"matched_code":  exact.Code,
						"required":      qty,
						"available":     available,
						"shortage":      shortage,
					})
				}
				results = append(results, map[string]any{
					"query_or_code": item.QueryOrCode,
					"match_type":    "exact",
					"status":        status,
					"required":      qty,
					"available":     available,
					"shortage":      shortage,
					"part":          exact,
					"replacements":  replacements,
				})
				continue
			}

			allSatisfiedExact = false
			candidates, err := c.SearchPartsRanked(ctx, item.QueryOrCode, nil, false, 5)
			if err != nil {
				return jsonErr(err)
			}
			bestAvail := 0.0
			if len(candidates) > 0 {
				if allowRepl {
					bestAvail = candidates[0].EffectiveStock
				} else {
					bestAvail = candidates[0].DirectStock
				}
			}
			hasCovering := false
			candOut := make([]map[string]any, 0, len(candidates))
			for _, cand := range candidates {
				avail := cand.DirectStock
				if allowRepl {
					avail = cand.EffectiveStock
				}
				if avail >= qty {
					hasCovering = true
				}
				candOut = append(candOut, map[string]any{
					"id":                cand.ID,
					"code":              cand.Code,
					"name":              cand.Name,
					"category_path":     cand.CategoryPath,
					"direct_stock":      cand.DirectStock,
					"replacement_stock": cand.ReplacementStock,
					"effective_stock":   cand.EffectiveStock,
					"locations":         cand.Locations,
					"match_score":       cand.MatchScore,
				})
			}
			if !hasCovering {
				shortage := qty - bestAvail
				if shortage < 0 {
					shortage = 0
				}
				shortages = append(shortages, map[string]any{
					"query_or_code": item.QueryOrCode,
					"matched_code":  nil,
					"required":      qty,
					"available":     bestAvail,
					"shortage":      shortage,
				})
			}
			matchType := "not_found"
			if len(candidates) > 0 {
				matchType = "candidates"
			}
			status := "not_in_stock"
			if hasCovering {
				status = "candidate_available"
			}
			results = append(results, map[string]any{
				"query_or_code": item.QueryOrCode,
				"match_type":    matchType,
				"status":        status,
				"required":      qty,
				"candidates":    candOut,
			})
		}

		return jsonOK(map[string]any{
			"all_satisfied_exact": allSatisfiedExact,
			"shortage_count":      len(shortages),
			"shortages":           shortages,
			"items":               results,
		})
	})

	type listCategoriesIn struct {
		Parent string `json:"parent,omitempty" jsonschema:"Optional parent category UUID, slug, or name to list descendants of."`
	}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "list_categories",
		Description: "List the hierarchical category tree with part counts and full paths.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in listCategoriesIn) (*mcp.CallToolResult, any, error) {
		params := url.Values{"order": {"full_path.asc"}}
		if in.Parent != "" {
			pCat, err := c.ResolveCategory(ctx, in.Parent)
			if err != nil {
				return jsonErr(err)
			}
			params.Set("ancestor_ids", "cs.{"+pCat.ID+"}")
		}
		var categories []client.CategoryTreeRow
		if err := c.Get(ctx, "v_categories_tree", params, &categories); err != nil {
			return jsonErr(err)
		}
		if categories == nil {
			categories = []client.CategoryTreeRow{}
		}
		return jsonOK(map[string]any{
			"count":      len(categories),
			"categories": categories,
		})
	})

	type listLocationsIn struct {
		Parent string `json:"parent,omitempty" jsonschema:"Optional parent location UUID, code, or name to list descendants of."`
	}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "list_locations",
		Description: "List the hierarchical storage location tree with direct item counts and quantities.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in listLocationsIn) (*mcp.CallToolResult, any, error) {
		params := url.Values{"order": {"full_path.asc"}}
		if in.Parent != "" {
			pLoc, err := c.ResolveLocation(ctx, in.Parent)
			if err != nil {
				return jsonErr(err)
			}
			params.Set("ancestor_ids", "cs.{"+pLoc.ID+"}")
		}
		var locations []client.LocationTreeRow
		if err := c.Get(ctx, "v_locations_tree", params, &locations); err != nil {
			return jsonErr(err)
		}
		if locations == nil {
			locations = []client.LocationTreeRow{}
		}
		return jsonOK(map[string]any{
			"count":     len(locations),
			"locations": locations,
		})
	})

	type getLocationStockIn struct {
		Location           string `json:"location" jsonschema:"Location UUID, code, name, or path."`
		IncludeDescendants *bool  `json:"include_descendants,omitempty" jsonschema:"Include stock in child/descendant locations (default true)."`
	}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "get_location_stock",
		Description: "List all stocked parts at a location. By default includes stock inside all nested sub-locations.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in getLocationStockIn) (*mcp.CallToolResult, any, error) {
		loc, err := c.ResolveLocation(ctx, in.Location)
		if err != nil {
			return jsonErr(err)
		}
		includeDesc := boolOr(in.IncludeDescendants, true)
		var params url.Values
		if includeDesc {
			params = url.Values{
				"ancestor_ids": {"cs.{" + loc.ID + "}"},
				"order":        {"location_path.asc,part_code.asc"},
			}
		} else {
			params = url.Values{
				"location_id": {"eq." + loc.ID},
				"order":       {"part_code.asc"},
			}
		}
		var items []map[string]any
		if err := c.Get(ctx, "v_stock_by_location", params, &items); err != nil {
			return jsonErr(err)
		}
		if items == nil {
			items = []map[string]any{}
		}
		return jsonOK(map[string]any{
			"location":            loc,
			"include_descendants": includeDesc,
			"count":               len(items),
			"items":               items,
		})
	})

	type getLowStockIn struct {
		Limit *int `json:"limit,omitempty" jsonschema:"Maximum number of results (1-200, default 50)."`
	}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "get_low_stock",
		Description: "List all parts whose direct stock is below their configured minimum stock threshold.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in getLowStockIn) (*mcp.CallToolResult, any, error) {
		limit := intOr(in.Limit, 50)
		if limit < 1 {
			limit = 1
		}
		if limit > 200 {
			limit = 200
		}
		var parts []client.PartSummary
		if err := c.Get(ctx, "v_part_stock_summary", url.Values{
			"is_low_stock": {"eq.true"},
			"order":        {"direct_stock.asc,code.asc"},
			"limit":        {strconv.Itoa(limit)},
		}, &parts); err != nil {
			return jsonErr(err)
		}
		if parts == nil {
			parts = []client.PartSummary{}
		}
		return jsonOK(map[string]any{
			"count": len(parts),
			"parts": parts,
		})
	})

	type getStockHistoryIn struct {
		Part         string `json:"part,omitempty" jsonschema:"Part UUID, code, or name."`
		Location     string `json:"location,omitempty" jsonschema:"Location UUID, code, or name (matches source or destination)."`
		MovementType string `json:"movement_type,omitempty" jsonschema:"One of: receive, consume, adjust, move, build_consume, build_produce, order_receive."`
		Limit        *int   `json:"limit,omitempty" jsonschema:"Maximum number of movements (1-200, default 25)."`
	}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "get_stock_history",
		Description: "Query the stock movement audit log, optionally filtered by part, location, or movement type.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in getStockHistoryIn) (*mcp.CallToolResult, any, error) {
		limit := intOr(in.Limit, 25)
		if limit < 1 {
			limit = 1
		}
		if limit > 200 {
			limit = 200
		}
		params := url.Values{
			"order": {"created_at.desc"},
			"limit": {strconv.Itoa(limit)},
		}
		if in.Part != "" {
			p, err := c.ResolvePart(ctx, in.Part)
			if err != nil {
				return jsonErr(err)
			}
			params.Set("part_id", "eq."+p.ID)
		}
		if in.Location != "" {
			l, err := c.ResolveLocation(ctx, in.Location)
			if err != nil {
				return jsonErr(err)
			}
			params.Set("or", fmt.Sprintf("(from_location_id.eq.%s,to_location_id.eq.%s)", l.ID, l.ID))
		}
		if in.MovementType != "" {
			params.Set("movement_type", "eq."+in.MovementType)
		}
		var movements []map[string]any
		if err := c.Get(ctx, "v_stock_movements_detail", params, &movements); err != nil {
			return jsonErr(err)
		}
		if movements == nil {
			movements = []map[string]any{}
		}
		return jsonOK(map[string]any{
			"count":     len(movements),
			"movements": movements,
		})
	})
}
