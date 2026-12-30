package client

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strings"
	"time"
)

var (
	uuidRe    = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)
	nonSlugRe = regexp.MustCompile(`[^a-z0-9]+`)
)

// APIError represents an actionable error returned by PostgREST or identifier resolution.
type APIError struct {
	Message string `json:"error"`
	Details any    `json:"details,omitempty"`
}

func (e *APIError) Error() string {
	return e.Message
}

// Config configures the PostgREST HTTP client.
type Config struct {
	BaseURL      string
	Token        string
	Schema       string
	DefaultActor string
	HTTPClient   *http.Client
}

// NewFromEnv builds a Client from INVENTORY_* environment variables.
func NewFromEnv() *Client {
	base := strings.TrimSpace(os.Getenv("INVENTORY_API_URL"))
	if base == "" {
		base = "http://localhost:3000"
	}
	actor := strings.TrimSpace(os.Getenv("INVENTORY_ACTOR"))
	if actor == "" {
		actor = "agent"
	}
	return New(Config{
		BaseURL:      base,
		Token:        strings.TrimSpace(os.Getenv("INVENTORY_API_TOKEN")),
		Schema:       strings.TrimSpace(os.Getenv("INVENTORY_API_SCHEMA")),
		DefaultActor: actor,
	})
}

// Client wraps HTTP access to PostgREST.
type Client struct {
	BaseURL      string
	Token        string
	Schema       string
	DefaultActor string
	httpClient   *http.Client
}

// New constructs a Client with sane defaults.
func New(cfg Config) *Client {
	hc := cfg.HTTPClient
	if hc == nil {
		hc = &http.Client{Timeout: 30 * time.Second}
	}
	base := strings.TrimRight(strings.TrimSpace(cfg.BaseURL), "/")
	if base == "" {
		base = "http://localhost:3000"
	}
	actor := strings.TrimSpace(cfg.DefaultActor)
	if actor == "" {
		actor = "agent"
	}
	return &Client{
		BaseURL:      base,
		Token:        strings.TrimSpace(cfg.Token),
		Schema:       strings.TrimSpace(cfg.Schema),
		DefaultActor: actor,
		httpClient:   hc,
	}
}

// PartLocationQty represents stock of a part at a specific location.
type PartLocationQty struct {
	LocationID   string  `json:"location_id"`
	LocationCode string  `json:"location_code"`
	LocationName string  `json:"location_name"`
	FullPath     string  `json:"full_path"`
	Quantity     float64 `json:"quantity"`
}

// PartSummary mirrors inventory.v_part_stock_summary (and search_parts_ranked).
type PartSummary struct {
	ID               string            `json:"id"`
	Code             string            `json:"code"`
	Name             string            `json:"name"`
	Description      string            `json:"description"`
	CategoryID       *string           `json:"category_id"`
	CategorySlug     *string           `json:"category_slug"`
	CategoryName     *string           `json:"category_name"`
	CategoryPath     *string           `json:"category_path"`
	Unit             string            `json:"unit"`
	IsComposite      bool              `json:"is_composite"`
	MinStock         float64           `json:"min_stock"`
	Tags             []string          `json:"tags"`
	Attributes       map[string]any    `json:"attributes"`
	DirectStock      float64           `json:"direct_stock"`
	ReplacementStock float64           `json:"replacement_stock"`
	EffectiveStock   float64           `json:"effective_stock"`
	IsLowStock       bool              `json:"is_low_stock"`
	BomItemCount     int               `json:"bom_item_count"`
	UsedInCount      int               `json:"used_in_count"`
	ReplacementCount int               `json:"replacement_count"`
	Locations        []PartLocationQty `json:"locations"`
	Parameters       map[string]any    `json:"parameters,omitempty"`
	ImageURL         *string           `json:"image_url,omitempty"`
	MatchScore       *float64          `json:"match_score,omitempty"`
}

// CategoryTreeRow mirrors inventory.v_categories_tree.
type CategoryTreeRow struct {
	ID             string   `json:"id"`
	Slug           string   `json:"slug"`
	Name           string   `json:"name"`
	ParentID       *string  `json:"parent_id"`
	Description    string   `json:"description"`
	Depth          int      `json:"depth"`
	FullPath       string   `json:"full_path"`
	SlugPath       string   `json:"slug_path"`
	AncestorIDs    []string `json:"ancestor_ids"`
	PartCount      int      `json:"part_count"`
	ParameterCount int      `json:"parameter_count"`
}

// CategoryParameterRow mirrors inventory.v_category_parameters.
type CategoryParameterRow struct {
	CategoryID            string   `json:"category_id"`
	CategorySlug          string   `json:"category_slug"`
	CategoryPath          string   `json:"category_path"`
	ParameterID           string   `json:"parameter_id"`
	DefinedOnCategoryID   string   `json:"defined_on_category_id"`
	DefinedOnCategorySlug string   `json:"defined_on_category_slug"`
	DefinedOnCategoryName string   `json:"defined_on_category_name"`
	DefinedOnCategoryPath string   `json:"defined_on_category_path"`
	IsInherited           bool     `json:"is_inherited"`
	Key                   string   `json:"key"`
	Name                  string   `json:"name"`
	DataType              string   `json:"data_type"`
	Unit                  string   `json:"unit"`
	Choices               []string `json:"choices"`
	DefaultValue          *string  `json:"default_value"`
	IsRequired            bool     `json:"is_required"`
	SortOrder             int      `json:"sort_order"`
	Description           string   `json:"description"`
}

// PartEffectiveParameterRow mirrors inventory.v_part_effective_parameters.
type PartEffectiveParameterRow struct {
	PartID                string   `json:"part_id"`
	PartCode              string   `json:"part_code"`
	ParameterID           string   `json:"parameter_id"`
	DefinedOnCategoryID   string   `json:"defined_on_category_id"`
	DefinedOnCategorySlug string   `json:"defined_on_category_slug"`
	DefinedOnCategoryName string   `json:"defined_on_category_name"`
	DefinedOnCategoryPath string   `json:"defined_on_category_path"`
	IsInherited           bool     `json:"is_inherited"`
	IsOrphaned            bool     `json:"is_orphaned"`
	Key                   string   `json:"key"`
	Name                  string   `json:"name"`
	DataType              string   `json:"data_type"`
	Unit                  string   `json:"unit"`
	Choices               []string `json:"choices"`
	DefaultValue          *string  `json:"default_value"`
	IsRequired            bool     `json:"is_required"`
	SortOrder             int      `json:"sort_order"`
	Description           string   `json:"description"`
	ValueID               *string  `json:"value_id"`
	ValueText             *string  `json:"value_text"`
	ValueNum              *float64 `json:"value_num"`
	ValueBool             *bool    `json:"value_bool"`
	Notes                 *string  `json:"notes"`
}

// LocationTreeRow mirrors inventory.v_locations_tree.
type LocationTreeRow struct {
	ID                  string   `json:"id"`
	Code                string   `json:"code"`
	Name                string   `json:"name"`
	ParentID            *string  `json:"parent_id"`
	LocationType        string   `json:"location_type"`
	Description         string   `json:"description"`
	Depth               int      `json:"depth"`
	FullPath            string   `json:"full_path"`
	CodePath            string   `json:"code_path"`
	AncestorIDs         []string `json:"ancestor_ids"`
	DirectItemCount     int      `json:"direct_item_count"`
	DirectTotalQuantity float64  `json:"direct_total_quantity"`
}

// SupplierRow mirrors inventory.suppliers.
type SupplierRow struct {
	ID           string `json:"id"`
	Code         string `json:"code"`
	Name         string `json:"name"`
	WebsiteURL   string `json:"website_url"`
	ContactEmail string `json:"contact_email"`
	Notes        string `json:"notes"`
}

// IsUUID returns true if s looks like a standard UUID.
func IsUUID(s string) bool {
	return uuidRe.MatchString(strings.TrimSpace(s))
}

// Slugify converts arbitrary text to a lowercase URL-safe slug.
func Slugify(input string) string {
	s := strings.ToLower(strings.TrimSpace(input))
	s = nonSlugRe.ReplaceAllString(s, "-")
	return strings.Trim(s, "-")
}

func (c *Client) do(ctx context.Context, method, path string, params url.Values, body any, prefer string, out any) error {
	fullURL := c.BaseURL + "/" + strings.TrimLeft(path, "/")
	if len(params) > 0 {
		fullURL += "?" + params.Encode()
	}

	var bodyReader io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return &APIError{Message: fmt.Sprintf("failed to marshal request body: %v", err)}
		}
		bodyReader = bytes.NewReader(b)
	}

	req, err := http.NewRequestWithContext(ctx, method, fullURL, bodyReader)
	if err != nil {
		return &APIError{Message: fmt.Sprintf("failed to build request: %v", err)}
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Content-Type", "application/json")

	if c.Token != "" {
		req.Header.Set("Authorization", "Bearer "+c.Token)
	}
	if c.Schema != "" {
		req.Header.Set("Accept-Profile", c.Schema)
		if method != http.MethodGet && method != http.MethodHead {
			req.Header.Set("Content-Profile", c.Schema)
		}
	}
	if prefer != "" {
		req.Header.Set("Prefer", prefer)
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return &APIError{Message: fmt.Sprintf("unable to reach PostgREST API at %s: %v", c.BaseURL, err)}
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		return &APIError{Message: fmt.Sprintf("failed to read response body: %v", err)}
	}

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		var errObj struct {
			Message string `json:"message"`
			Details string `json:"details"`
			Hint    string `json:"hint"`
			Code    string `json:"code"`
		}
		if len(raw) > 0 && json.Unmarshal(raw, &errObj) == nil && errObj.Message != "" {
			parts := []string{errObj.Message}
			if errObj.Details != "" {
				parts = append(parts, "Details: "+errObj.Details)
			}
			if errObj.Hint != "" {
				parts = append(parts, "Hint: "+errObj.Hint)
			}
			var details map[string]any
			_ = json.Unmarshal(raw, &details)
			return &APIError{Message: strings.Join(parts, " | "), Details: details}
		}
		msg := strings.TrimSpace(string(raw))
		if msg == "" {
			msg = resp.Status
		}
		return &APIError{Message: fmt.Sprintf("HTTP %d: %s", resp.StatusCode, msg)}
	}

	if out != nil && len(raw) > 0 {
		if err := json.Unmarshal(raw, out); err != nil {
			return &APIError{Message: fmt.Sprintf("failed to decode JSON response from %s: %v", path, err)}
		}
	}
	return nil
}

// Get sends a GET request to a PostgREST table or view.
func (c *Client) Get(ctx context.Context, path string, params url.Values, out any) error {
	return c.do(ctx, http.MethodGet, path, params, nil, "", out)
}

// Post sends a POST request with Prefer: return=representation.
func (c *Client) Post(ctx context.Context, path string, params url.Values, body any, out any) error {
	return c.do(ctx, http.MethodPost, path, params, body, "return=representation", out)
}

// Patch sends a PATCH request with Prefer: return=representation.
func (c *Client) Patch(ctx context.Context, path string, params url.Values, body any, out any) error {
	return c.do(ctx, http.MethodPatch, path, params, body, "return=representation", out)
}

// Delete sends a DELETE request with Prefer: return=representation.
func (c *Client) Delete(ctx context.Context, path string, params url.Values, out any) error {
	return c.do(ctx, http.MethodDelete, path, params, nil, "return=representation", out)
}

// RPC invokes a PostgreSQL function exposed under /rpc/<fn>.
func (c *Client) RPC(ctx context.Context, fnName string, args map[string]any, out any) error {
	if args == nil {
		args = map[string]any{}
	}
	return c.do(ctx, http.MethodPost, "rpc/"+fnName, nil, args, "", out)
}

// FindPartExact attempts to match a part by UUID, exact code (ilike), or exact name (ilike).
func (c *Client) FindPartExact(ctx context.Context, idOrCodeOrName string) (*PartSummary, error) {
	q := strings.TrimSpace(idOrCodeOrName)
	if q == "" {
		return nil, nil
	}

	var rows []PartSummary
	if IsUUID(q) {
		p := url.Values{"id": {"eq." + q}, "limit": {"1"}}
		if err := c.Get(ctx, "v_part_stock_summary", p, &rows); err != nil {
			return nil, err
		}
		if len(rows) > 0 {
			return &rows[0], nil
		}
	}

	rows = nil
	if err := c.Get(ctx, "v_part_stock_summary", url.Values{"code": {"ilike." + q}, "limit": {"1"}}, &rows); err != nil {
		return nil, err
	}
	if len(rows) > 0 {
		return &rows[0], nil
	}

	rows = nil
	if err := c.Get(ctx, "v_part_stock_summary", url.Values{"name": {"ilike." + q}, "limit": {"1"}}, &rows); err != nil {
		return nil, err
	}
	if len(rows) > 0 {
		return &rows[0], nil
	}

	return nil, nil
}

// SearchPartsRanked invokes inventory.search_parts_ranked for exact + fuzzy trigram search.
func (c *Client) SearchPartsRanked(ctx context.Context, query string, categoryID *string, onlyInStock bool, limit int) ([]PartSummary, error) {
	if limit <= 0 {
		limit = 25
	}
	args := map[string]any{
		"p_query":         query,
		"p_category_id":   categoryID,
		"p_only_in_stock": onlyInStock,
		"p_limit":         limit,
	}
	var out []PartSummary
	if err := c.RPC(ctx, "search_parts_ranked", args, &out); err != nil {
		return nil, err
	}
	if out == nil {
		out = []PartSummary{}
	}
	return out, nil
}

// ResolvePart finds an exact part or returns an APIError containing up to 5 fuzzy matches.
func (c *Client) ResolvePart(ctx context.Context, idOrCodeOrName string) (*PartSummary, error) {
	exact, err := c.FindPartExact(ctx, idOrCodeOrName)
	if err != nil {
		return nil, err
	}
	if exact != nil {
		return exact, nil
	}

	fuzzy, err := c.SearchPartsRanked(ctx, idOrCodeOrName, nil, false, 5)
	if err != nil {
		return nil, err
	}
	similar := make([]map[string]any, 0, len(fuzzy))
	for _, p := range fuzzy {
		similar = append(similar, map[string]any{
			"id":              p.ID,
			"code":            p.Code,
			"name":            p.Name,
			"match_score":     p.MatchScore,
			"direct_stock":    p.DirectStock,
			"effective_stock": p.EffectiveStock,
			"category_path":   p.CategoryPath,
		})
	}
	msg := fmt.Sprintf("Part %q not found.", idOrCodeOrName)
	if len(similar) > 0 {
		msg += " Did you mean one of the similar parts listed in details?"
	}
	return nil, &APIError{
		Message: msg,
		Details: map[string]any{
			"query":         idOrCodeOrName,
			"similar_parts": similar,
		},
	}
}

// ResolveLocation finds a location by UUID, code, name, or path substring.
func (c *Client) ResolveLocation(ctx context.Context, idOrCodeOrName string) (*LocationTreeRow, error) {
	q := strings.TrimSpace(idOrCodeOrName)
	if q == "" {
		return nil, &APIError{Message: "Location identifier cannot be empty"}
	}

	var rows []LocationTreeRow
	if IsUUID(q) {
		if err := c.Get(ctx, "v_locations_tree", url.Values{"id": {"eq." + q}, "limit": {"1"}}, &rows); err != nil {
			return nil, err
		}
		if len(rows) > 0 {
			return &rows[0], nil
		}
	}

	rows = nil
	if err := c.Get(ctx, "v_locations_tree", url.Values{"code": {"ilike." + q}, "limit": {"1"}}, &rows); err != nil {
		return nil, err
	}
	if len(rows) > 0 {
		return &rows[0], nil
	}

	rows = nil
	if err := c.Get(ctx, "v_locations_tree", url.Values{"name": {"ilike." + q}, "limit": {"1"}}, &rows); err != nil {
		return nil, err
	}
	if len(rows) > 0 {
		return &rows[0], nil
	}

	var all []LocationTreeRow
	if err := c.Get(ctx, "v_locations_tree", url.Values{"order": {"full_path.asc"}}, &all); err != nil {
		return nil, err
	}
	lower := strings.ToLower(q)
	for i := range all {
		l := &all[i]
		if strings.ToLower(l.FullPath) == lower ||
			strings.ToLower(l.CodePath) == lower ||
			strings.Contains(strings.ToLower(l.FullPath), lower) ||
			strings.Contains(strings.ToLower(l.Name), lower) {
			return l, nil
		}
	}

	avail := make([]map[string]any, 0, len(all))
	for _, l := range all {
		avail = append(avail, map[string]any{
			"code":      l.Code,
			"name":      l.Name,
			"full_path": l.FullPath,
		})
	}
	return nil, &APIError{
		Message: fmt.Sprintf("Location %q not found.", idOrCodeOrName),
		Details: map[string]any{"available_locations": avail},
	}
}

// ResolveCategory finds a category by UUID, slug, name, or path.
func (c *Client) ResolveCategory(ctx context.Context, idOrSlugOrName string) (*CategoryTreeRow, error) {
	q := strings.TrimSpace(idOrSlugOrName)
	if q == "" {
		return nil, &APIError{Message: "Category identifier cannot be empty"}
	}

	var rows []CategoryTreeRow
	if IsUUID(q) {
		if err := c.Get(ctx, "v_categories_tree", url.Values{"id": {"eq." + q}, "limit": {"1"}}, &rows); err != nil {
			return nil, err
		}
		if len(rows) > 0 {
			return &rows[0], nil
		}
	}

	slug := Slugify(q)
	if slug != "" {
		rows = nil
		if err := c.Get(ctx, "v_categories_tree", url.Values{"slug": {"eq." + slug}, "limit": {"1"}}, &rows); err != nil {
			return nil, err
		}
		if len(rows) > 0 {
			return &rows[0], nil
		}
	}

	rows = nil
	if err := c.Get(ctx, "v_categories_tree", url.Values{"name": {"ilike." + q}, "limit": {"1"}}, &rows); err != nil {
		return nil, err
	}
	if len(rows) > 0 {
		return &rows[0], nil
	}

	var all []CategoryTreeRow
	if err := c.Get(ctx, "v_categories_tree", url.Values{"order": {"full_path.asc"}}, &all); err != nil {
		return nil, err
	}
	lower := strings.ToLower(q)
	for i := range all {
		cat := &all[i]
		if strings.ToLower(cat.FullPath) == lower ||
			strings.ToLower(cat.SlugPath) == lower ||
			strings.Contains(strings.ToLower(cat.FullPath), lower) {
			return cat, nil
		}
	}

	avail := make([]map[string]any, 0, len(all))
	for _, cat := range all {
		avail = append(avail, map[string]any{
			"slug":      cat.Slug,
			"name":      cat.Name,
			"full_path": cat.FullPath,
		})
	}
	return nil, &APIError{
		Message: fmt.Sprintf("Category %q not found.", idOrSlugOrName),
		Details: map[string]any{"available_categories": avail},
	}
}

// EnsureCategoryPath resolves an existing category or creates missing '/'-delimited segments organically.
func (c *Client) EnsureCategoryPath(ctx context.Context, categoryInput, parentInput string) (*CategoryTreeRow, error) {
	trimmed := strings.TrimSpace(categoryInput)
	if trimmed == "" {
		return nil, &APIError{Message: "Category path cannot be empty"}
	}

	if existing, err := c.ResolveCategory(ctx, trimmed); err == nil {
		return existing, nil
	} else {
		var apiErr *APIError
		if !errors.As(err, &apiErr) {
			return nil, err
		}
	}

	rawSegs := strings.Split(trimmed, "/")
	segments := make([]string, 0, len(rawSegs))
	for _, s := range rawSegs {
		if t := strings.TrimSpace(s); t != "" {
			segments = append(segments, t)
		}
	}
	if len(segments) == 0 {
		return nil, &APIError{Message: "Category path cannot be empty"}
	}

	var parentID *string
	if strings.TrimSpace(parentInput) != "" {
		pCat, err := c.EnsureCategoryPath(ctx, parentInput, "")
		if err != nil {
			return nil, err
		}
		pid := pCat.ID
		parentID = &pid
	}

	var current *CategoryTreeRow
	for _, seg := range segments {
		segSlug := Slugify(seg)
		if segSlug == "" {
			return nil, &APIError{Message: fmt.Sprintf("Invalid category segment: %q", seg)}
		}

		var existing []struct {
			ID string `json:"id"`
		}
		if err := c.Get(ctx, "categories", url.Values{"slug": {"eq." + segSlug}, "limit": {"1"}}, &existing); err != nil {
			return nil, err
		}

		var catID string
		if len(existing) > 0 {
			catID = existing[0].ID
		} else {
			payload := map[string]any{
				"slug":      segSlug,
				"name":      seg,
				"parent_id": parentID,
			}
			var created []struct {
				ID string `json:"id"`
			}
			if err := c.Post(ctx, "categories", nil, payload, &created); err != nil {
				return nil, err
			}
			if len(created) == 0 {
				return nil, &APIError{Message: fmt.Sprintf("Failed to create category segment %q", seg)}
			}
			catID = created[0].ID
		}

		var treeRows []CategoryTreeRow
		if err := c.Get(ctx, "v_categories_tree", url.Values{"id": {"eq." + catID}, "limit": {"1"}}, &treeRows); err != nil {
			return nil, err
		}
		if len(treeRows) == 0 {
			return nil, &APIError{Message: fmt.Sprintf("Category %q not found after creation", seg)}
		}
		row := treeRows[0]
		current = &row
		idCopy := catID
		parentID = &idCopy
	}

	if current == nil {
		return nil, &APIError{Message: fmt.Sprintf("Failed to ensure category path %q", categoryInput)}
	}
	return current, nil
}

// ResolveSupplier finds a supplier by UUID, code, or name.
func (c *Client) ResolveSupplier(ctx context.Context, idOrCodeOrName string) (*SupplierRow, error) {
	q := strings.TrimSpace(idOrCodeOrName)
	if q == "" {
		return nil, &APIError{Message: "Supplier identifier cannot be empty"}
	}

	var rows []SupplierRow
	if IsUUID(q) {
		if err := c.Get(ctx, "suppliers", url.Values{"id": {"eq." + q}, "limit": {"1"}}, &rows); err != nil {
			return nil, err
		}
		if len(rows) > 0 {
			return &rows[0], nil
		}
	}

	rows = nil
	if err := c.Get(ctx, "suppliers", url.Values{"code": {"ilike." + q}, "limit": {"1"}}, &rows); err != nil {
		return nil, err
	}
	if len(rows) > 0 {
		return &rows[0], nil
	}

	rows = nil
	if err := c.Get(ctx, "suppliers", url.Values{"name": {"ilike." + q}, "limit": {"1"}}, &rows); err != nil {
		return nil, err
	}
	if len(rows) > 0 {
		return &rows[0], nil
	}

	var all []SupplierRow
	if err := c.Get(ctx, "suppliers", url.Values{"order": {"name.asc"}}, &all); err != nil {
		return nil, err
	}
	avail := make([]map[string]any, 0, len(all))
	for _, s := range all {
		avail = append(avail, map[string]any{"code": s.Code, "name": s.Name})
	}
	return nil, &APIError{
		Message: fmt.Sprintf("Supplier %q not found.", idOrCodeOrName),
		Details: map[string]any{"available_suppliers": avail},
	}
}
