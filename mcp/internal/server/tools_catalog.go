package server

import (
	"context"
	"fmt"
	"net/url"
	"strings"

	"github.com/balazsgrill/inventory-manager/mcp/internal/client"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func registerCatalogTools(s *mcp.Server, c *client.Client) {
	type upsertPartIn struct {
		Code                    string         `json:"code" jsonschema:"Unique part code / SKU / MPN."`
		Name                    string         `json:"name" jsonschema:"Human-readable part name."`
		Description             string         `json:"description,omitempty"`
		Category                string         `json:"category,omitempty" jsonschema:"Category UUID, slug, name, or '/'-delimited path (e.g. 'Electronics / ICs / GPIO Expanders')."`
		CreateCategoryIfMissing *bool          `json:"create_category_if_missing,omitempty" jsonschema:"Automatically create missing categories along the path (default true)."`
		Unit                    string         `json:"unit,omitempty" jsonschema:"Unit of measure (default 'pcs')."`
		IsComposite             *bool          `json:"is_composite,omitempty"`
		MinStock                *float64       `json:"min_stock,omitempty"`
		Tags                    []string       `json:"tags,omitempty"`
		Attributes              map[string]any `json:"attributes,omitempty"`
	}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "upsert_part",
		Description: "Create a new part or update an existing part matched by code. Automatically creates missing hierarchical category paths (e.g. 'Electronics / ICs / GPIO Expanders') by default.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in upsertPartIn) (*mcp.CallToolResult, any, error) {
		code := strings.TrimSpace(in.Code)
		name := strings.TrimSpace(in.Name)
		if code == "" || name == "" {
			return jsonErr(&client.APIError{Message: "code and name are required"})
		}

		body := map[string]any{
			"code":        code,
			"name":        name,
			"description": in.Description,
			"unit":        stringOr(&in.Unit, "pcs"),
		}

		if strings.TrimSpace(in.Category) != "" {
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
			body["category_id"] = cat.ID
		}
		if in.IsComposite != nil {
			body["is_composite"] = *in.IsComposite
		}
		if in.MinStock != nil {
			if *in.MinStock < 0 {
				return jsonErr(&client.APIError{Message: "min_stock must be >= 0"})
			}
			body["min_stock"] = *in.MinStock
		}
		if in.Tags != nil {
			body["tags"] = in.Tags
		}
		if in.Attributes != nil {
			body["attributes"] = in.Attributes
		}

		var existing []struct {
			ID string `json:"id"`
		}
		if err := c.Get(ctx, "parts", url.Values{"code": {"ilike." + code}, "select": {"id,code"}, "limit": {"1"}}, &existing); err != nil {
			return jsonErr(err)
		}
		if len(existing) > 0 {
			var updated []map[string]any
			if err := c.Patch(ctx, "parts", url.Values{"id": {"eq." + existing[0].ID}}, body, &updated); err != nil {
				return jsonErr(err)
			}
			return jsonOK(map[string]any{"action": "updated", "part": updated[0]})
		}
		var created []map[string]any
		if err := c.Post(ctx, "parts", nil, body, &created); err != nil {
			return jsonErr(err)
		}
		return jsonOK(map[string]any{"action": "created", "part": created[0]})
	})

	type categorizePartIn struct {
		Part                    string         `json:"part" jsonschema:"Part UUID, code, or name."`
		Category                *string        `json:"category,omitempty" jsonschema:"Category UUID, slug, name, or '/'-delimited path."`
		CreateCategoryIfMissing *bool          `json:"create_category_if_missing,omitempty" jsonschema:"Automatically create missing categories along the path (default true)."`
		ParentCategory          string         `json:"parent_category,omitempty" jsonschema:"Optional parent category when creating new category(ies)."`
		Tags                    []string       `json:"tags,omitempty"`
		MergeTags               *bool          `json:"merge_tags,omitempty" jsonschema:"Union with existing tags (default true)."`
		Attributes              map[string]any `json:"attributes,omitempty"`
		MergeAttributes         *bool          `json:"merge_attributes,omitempty" jsonschema:"Shallow-merge into existing attributes (default true)."`
	}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "categorize_part",
		Description: "Assign or update a part's category (creating missing hierarchical category paths automatically by default), tags, and structured attributes.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in categorizePartIn) (*mcp.CallToolResult, any, error) {
		existingPart, err := c.ResolvePart(ctx, in.Part)
		if err != nil {
			return jsonErr(err)
		}
		patch := map[string]any{}
		var resolvedCat *client.CategoryTreeRow

		if in.Category != nil {
			if boolOr(in.CreateCategoryIfMissing, true) {
				resolvedCat, err = c.EnsureCategoryPath(ctx, *in.Category, in.ParentCategory)
			} else {
				resolvedCat, err = c.ResolveCategory(ctx, *in.Category)
			}
			if err != nil {
				return jsonErr(err)
			}
			patch["category_id"] = resolvedCat.ID
		}

		if in.Tags != nil {
			if boolOr(in.MergeTags, true) {
				seen := map[string]bool{}
				merged := make([]string, 0, len(existingPart.Tags)+len(in.Tags))
				for _, t := range append(existingPart.Tags, in.Tags...) {
					tt := strings.TrimSpace(t)
					if tt != "" && !seen[tt] {
						seen[tt] = true
						merged = append(merged, tt)
					}
				}
				patch["tags"] = merged
			} else {
				cleaned := make([]string, 0, len(in.Tags))
				for _, t := range in.Tags {
					if tt := strings.TrimSpace(t); tt != "" {
						cleaned = append(cleaned, tt)
					}
				}
				patch["tags"] = cleaned
			}
		}

		if in.Attributes != nil {
			if boolOr(in.MergeAttributes, true) {
				merged := map[string]any{}
				for k, v := range existingPart.Attributes {
					merged[k] = v
				}
				for k, v := range in.Attributes {
					merged[k] = v
				}
				patch["attributes"] = merged
			} else {
				patch["attributes"] = in.Attributes
			}
		}

		if len(patch) == 0 {
			return jsonErr(&client.APIError{Message: "Nothing to update: provide at least one of category, tags, or attributes."})
		}

		var updated []map[string]any
		if err := c.Patch(ctx, "parts", url.Values{"id": {"eq." + existingPart.ID}}, patch, &updated); err != nil {
			return jsonErr(err)
		}
		return jsonOK(map[string]any{
			"part":     updated[0],
			"category": resolvedCat,
		})
	})

	type upsertCategoryIn struct {
		Slug        string  `json:"slug" jsonschema:"URL-safe unique identifier (e.g. 'gpio-expanders')."`
		Name        string  `json:"name" jsonschema:"Display name."`
		Parent      *string `json:"parent,omitempty" jsonschema:"Parent category UUID, slug, or name (empty string clears parent)."`
		Description string  `json:"description,omitempty"`
	}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "upsert_category",
		Description: "Create or update a category in the hierarchical category tree.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in upsertCategoryIn) (*mcp.CallToolResult, any, error) {
		cleanSlug := client.Slugify(in.Slug)
		if cleanSlug == "" {
			return jsonErr(&client.APIError{Message: "Category slug cannot be empty"})
		}
		name := strings.TrimSpace(in.Name)
		if name == "" {
			return jsonErr(&client.APIError{Message: "Category name cannot be empty"})
		}
		body := map[string]any{
			"slug":        cleanSlug,
			"name":        name,
			"description": in.Description,
		}
		if in.Parent != nil {
			if strings.TrimSpace(*in.Parent) == "" {
				body["parent_id"] = nil
			} else {
				p, err := c.ResolveCategory(ctx, *in.Parent)
				if err != nil {
					return jsonErr(err)
				}
				body["parent_id"] = p.ID
			}
		}

		var existing []struct {
			ID string `json:"id"`
		}
		if err := c.Get(ctx, "categories", url.Values{"slug": {"eq." + cleanSlug}, "limit": {"1"}}, &existing); err != nil {
			return jsonErr(err)
		}
		if len(existing) > 0 {
			var updated []map[string]any
			if err := c.Patch(ctx, "categories", url.Values{"id": {"eq." + existing[0].ID}}, body, &updated); err != nil {
				return jsonErr(err)
			}
			return jsonOK(map[string]any{"action": "updated", "category": updated[0]})
		}
		var created []map[string]any
		if err := c.Post(ctx, "categories", nil, body, &created); err != nil {
			return jsonErr(err)
		}
		return jsonOK(map[string]any{"action": "created", "category": created[0]})
	})

	type upsertLocationIn struct {
		Code         string  `json:"code" jsonschema:"Unique short code (e.g. 'A1', 'SHELF-A')."`
		Name         string  `json:"name" jsonschema:"Display name (e.g. 'Box A1')."`
		Parent       *string `json:"parent,omitempty" jsonschema:"Parent location UUID, code, or name (empty string clears parent)."`
		LocationType string  `json:"location_type,omitempty" jsonschema:"Type label (room, shelf, rack, cabinet, box, organizer, bin). Default 'bin'."`
		Description  string  `json:"description,omitempty"`
	}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "upsert_location",
		Description: "Create or update a storage location in the hierarchical location tree.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in upsertLocationIn) (*mcp.CallToolResult, any, error) {
		code := strings.TrimSpace(in.Code)
		name := strings.TrimSpace(in.Name)
		if code == "" || name == "" {
			return jsonErr(&client.APIError{Message: "code and name are required"})
		}
		body := map[string]any{
			"code":          code,
			"name":          name,
			"location_type": stringOr(&in.LocationType, "bin"),
			"description":   in.Description,
		}
		if in.Parent != nil {
			if strings.TrimSpace(*in.Parent) == "" {
				body["parent_id"] = nil
			} else {
				p, err := c.ResolveLocation(ctx, *in.Parent)
				if err != nil {
					return jsonErr(err)
				}
				body["parent_id"] = p.ID
			}
		}

		var existing []struct {
			ID string `json:"id"`
		}
		if err := c.Get(ctx, "locations", url.Values{"code": {"ilike." + code}, "limit": {"1"}}, &existing); err != nil {
			return jsonErr(err)
		}
		if len(existing) > 0 {
			var updated []map[string]any
			if err := c.Patch(ctx, "locations", url.Values{"id": {"eq." + existing[0].ID}}, body, &updated); err != nil {
				return jsonErr(err)
			}
			return jsonOK(map[string]any{"action": "updated", "location": updated[0]})
		}
		var created []map[string]any
		if err := c.Post(ctx, "locations", nil, body, &created); err != nil {
			return jsonErr(err)
		}
		return jsonOK(map[string]any{"action": "created", "location": created[0]})
	})

	type manageReplacementIn struct {
		Action          string `json:"action" jsonschema:"'add' or 'remove'."`
		Part            string `json:"part" jsonschema:"Primary part UUID, code, or name."`
		ReplacementPart string `json:"replacement_part" jsonschema:"Substitute part UUID, code, or name."`
		Bidirectional   *bool  `json:"bidirectional,omitempty" jsonschema:"Whether either part can substitute for the other (default true)."`
		Priority        *int   `json:"priority,omitempty" jsonschema:"Lower number = higher priority (default 100)."`
		Notes           string `json:"notes,omitempty"`
	}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "manage_replacement",
		Description: "Add or remove a replacement/substitute relationship between two parts.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in manageReplacementIn) (*mcp.CallToolResult, any, error) {
		p1, err := c.ResolvePart(ctx, in.Part)
		if err != nil {
			return jsonErr(err)
		}
		p2, err := c.ResolvePart(ctx, in.ReplacementPart)
		if err != nil {
			return jsonErr(err)
		}

		if in.Action == "remove" {
			var deleted []map[string]any
			filter := fmt.Sprintf("(and(part_id.eq.%s,replacement_part_id.eq.%s),and(part_id.eq.%s,replacement_part_id.eq.%s))", p1.ID, p2.ID, p2.ID, p1.ID)
			if err := c.Delete(ctx, "part_replacements", url.Values{"or": {filter}}, &deleted); err != nil {
				return jsonErr(err)
			}
			return jsonOK(map[string]any{"action": "removed", "deleted_count": len(deleted), "deleted": deleted})
		}
		if in.Action != "add" {
			return jsonErr(&client.APIError{Message: "action must be 'add' or 'remove'"})
		}

		var existing []struct {
			ID string `json:"id"`
		}
		if err := c.Get(ctx, "part_replacements", url.Values{
			"part_id":             {"eq." + p1.ID},
			"replacement_part_id": {"eq." + p2.ID},
			"limit":               {"1"},
		}, &existing); err != nil {
			return jsonErr(err)
		}

		body := map[string]any{
			"part_id":             p1.ID,
			"replacement_part_id": p2.ID,
			"bidirectional":       boolOr(in.Bidirectional, true),
			"priority":            intOr(in.Priority, 100),
			"notes":               in.Notes,
		}
		if len(existing) > 0 {
			var updated []map[string]any
			if err := c.Patch(ctx, "part_replacements", url.Values{"id": {"eq." + existing[0].ID}}, body, &updated); err != nil {
				return jsonErr(err)
			}
			return jsonOK(map[string]any{"action": "updated", "replacement": updated[0]})
		}
		var created []map[string]any
		if err := c.Post(ctx, "part_replacements", nil, body, &created); err != nil {
			return jsonErr(err)
		}
		return jsonOK(map[string]any{"action": "created", "replacement": created[0]})
	})

	type managePartLinkIn struct {
		Action       string   `json:"action" jsonschema:"'add' or 'remove'."`
		Part         string   `json:"part,omitempty" jsonschema:"Part UUID, code, or name (required for 'add')."`
		LinkID       string   `json:"link_id,omitempty" jsonschema:"Link UUID (required for 'remove')."`
		LinkType     string   `json:"link_type,omitempty" jsonschema:"supplier, datasheet, product_page, schematic, cad, documentation, image, or external (default 'external')."`
		URL          string   `json:"url,omitempty"`
		Title        string   `json:"title,omitempty"`
		Supplier     string   `json:"supplier,omitempty" jsonschema:"Supplier UUID, code, or name."`
		SupplierSKU  string   `json:"supplier_sku,omitempty"`
		UnitPrice    *float64 `json:"unit_price,omitempty"`
		Currency     string   `json:"currency,omitempty"`
		MOQ          *int     `json:"moq,omitempty"`
		LeadTimeDays *int     `json:"lead_time_days,omitempty"`
		Notes        string   `json:"notes,omitempty"`
	}
	mcp.AddTool(s, &mcp.Tool{
		Name:        "manage_part_link",
		Description: "Add or remove an external/datasheet/supplier link attached to a part.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in managePartLinkIn) (*mcp.CallToolResult, any, error) {
		if in.Action == "remove" {
			if strings.TrimSpace(in.LinkID) == "" {
				return jsonErr(&client.APIError{Message: "link_id is required when action is 'remove'"})
			}
			var deleted []map[string]any
			if err := c.Delete(ctx, "part_links", url.Values{"id": {"eq." + strings.TrimSpace(in.LinkID)}}, &deleted); err != nil {
				return jsonErr(err)
			}
			return jsonOK(map[string]any{"action": "removed", "deleted": deleted})
		}
		if in.Action != "add" {
			return jsonErr(&client.APIError{Message: "action must be 'add' or 'remove'"})
		}
		if strings.TrimSpace(in.Part) == "" || strings.TrimSpace(in.URL) == "" {
			return jsonErr(&client.APIError{Message: "part and url are required when action is 'add'"})
		}
		p, err := c.ResolvePart(ctx, in.Part)
		if err != nil {
			return jsonErr(err)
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
		payload := map[string]any{
			"part_id":        p.ID,
			"supplier_id":    supplierID,
			"link_type":      stringOr(&in.LinkType, "external"),
			"title":          in.Title,
			"url":            strings.TrimSpace(in.URL),
			"supplier_sku":   in.SupplierSKU,
			"unit_price":     in.UnitPrice,
			"currency":       stringOr(&in.Currency, "USD"),
			"moq":            in.MOQ,
			"lead_time_days": in.LeadTimeDays,
			"notes":          in.Notes,
		}
		var created []map[string]any
		if err := c.Post(ctx, "part_links", nil, payload, &created); err != nil {
			return jsonErr(err)
		}
		return jsonOK(map[string]any{"action": "created", "link": created[0]})
	})
}
