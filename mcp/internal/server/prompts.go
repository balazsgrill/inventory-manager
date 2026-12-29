package server

import (
	"context"
	"fmt"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func registerPrompts(s *mcp.Server) {
	s.AddPrompt(&mcp.Prompt{
		Name:        "intake-stock",
		Description: "Process a natural-language stock purchase/intake instruction (checks for typos/fuzzy matches, creates or updates categories organically, resolves or creates locations, and receives stock).",
		Arguments: []*mcp.PromptArgument{
			{
				Name:        "instruction",
				Description: "Human instruction, e.g. 'I bought 10pcs of MCP23027, and put them in the box A1'",
				Required:    true,
			},
		},
	}, func(_ context.Context, req *mcp.GetPromptRequest) (*mcp.GetPromptResult, error) {
		instruction := req.Params.Arguments["instruction"]
		text := fmt.Sprintf(`Process this inventory intake request carefully:

"%s"

Follow these steps:
1. Parse the part code/name, quantity, unit, and storage location.
2. Run search_parts to check exact AND fuzzy matches (watch for typos like MCP23027 vs MCP23017-E/SP!). If a close fuzzy match exists, pause and flag it clearly before silently creating a duplicate — unless the user explicitly confirms it is a distinct part.
3. Check list_locations to resolve the storage location (or create it cleanly with upsert_location if missing).
4. Check list_categories so you reuse existing categories when appropriate. For a confirmed new part, create it with upsert_part and assign or create a clean hierarchical category path (e.g. 'Electronics / ICs / GPIO Expanders' — create_category_if_missing defaults to true) plus tags and attributes.
5. Call receive_stock with a clear human-readable reason and summarize the updated balance, category path, and location path.`, instruction)
		return &mcp.GetPromptResult{
			Messages: []*mcp.PromptMessage{
				{Role: "user", Content: &mcp.TextContent{Text: text}},
			},
		}, nil
	})

	s.AddPrompt(&mcp.Prompt{
		Name:        "record-build",
		Description: "Record building one or more composite assemblies using BOM deduction and replacement checking.",
		Arguments: []*mcp.PromptArgument{
			{
				Name:        "instruction",
				Description: "Human instruction, e.g. 'I built one V4 relay board'",
				Required:    true,
			},
		},
	}, func(_ context.Context, req *mcp.GetPromptRequest) (*mcp.GetPromptResult, error) {
		instruction := req.Params.Arguments["instruction"]
		text := fmt.Sprintf(`Process this composite build request:

"%s"

Follow these steps:
1. Search for the composite assembly with search_parts and inspect its BOM via get_part.
2. Run check_build_readiness and build_composite_part with dry_run=true to verify direct stock, eligible replacements, and target location.
3. If replacements will be used or any ambiguity exists, report the exact dry-run plan before committing.
4. Commit with build_composite_part (dry_run=false) and report consumed components, any replacements used, new finished stock, and low-stock warnings.`, instruction)
		return &mcp.GetPromptResult{
			Messages: []*mcp.PromptMessage{
				{Role: "user", Content: &mcp.TextContent{Text: text}},
			},
		}, nil
	})

	s.AddPrompt(&mcp.Prompt{
		Name:        "design-availability-check",
		Description: "Check what parts and valid replacements are currently on hand before finalizing a design BOM or recommending purchases.",
		Arguments: []*mcp.PromptArgument{
			{
				Name:        "requirements",
				Description: "List of needed parts/functions and quantities, e.g. '4x 5V SPDT relay, 4x NPN transistor, 10x 10k resistor'",
				Required:    true,
			},
		},
	}, func(_ context.Context, req *mcp.GetPromptRequest) (*mcp.GetPromptResult, error) {
		requirements := req.Params.Arguments["requirements"]
		text := fmt.Sprintf(`Before selecting new parts to order for this design, check current inventory:

%s

Call check_availability for all required items (with allow_replacements=true). Present a table showing:
- Requirement & Qty
- Best In-Stock Match / Replacement
- Direct vs Effective Stock & Location(s)
- Status (In Stock / Covered by Replacement / Shortage / Missing)

Recommend reusing available stock or valid replacements first, and list only true shortages as items to purchase.`, requirements)
		return &mcp.GetPromptResult{
			Messages: []*mcp.PromptMessage{
				{Role: "user", Content: &mcp.TextContent{Text: text}},
			},
		}, nil
	})

	s.AddPrompt(&mcp.Prompt{
		Name:        "categorize-uncategorized",
		Description: "Find uncategorized parts, propose or refine hierarchical categories/tags/attributes organically, and apply updates.",
	}, func(_ context.Context, _ *mcp.GetPromptRequest) (*mcp.GetPromptResult, error) {
		return &mcp.GetPromptResult{
			Messages: []*mcp.PromptMessage{
				{
					Role: "user",
					Content: &mcp.TextContent{
						Text: "Inspect inventory with search_parts (empty query) and list_categories. Identify any uncategorized parts, overly broad categories, missing tags, or missing structured attributes. Propose and apply a clean hierarchical category taxonomy — reusing existing categories where they fit and creating/refining new ones organically using upsert_category and categorize_part.",
					},
				},
			},
		}, nil
	})
}
