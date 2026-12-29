import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { InventoryClient, InventoryError, runTool, slugify } from "../client.js";

export function registerCatalogTools(server: McpServer, client: InventoryClient) {
  server.tool(
    "upsert_part",
    "Create a new part or update an existing part matched by code. Automatically creates missing hierarchical category paths (e.g. 'Electronics / ICs / GPIO Expanders') by default.",
    {
      code: z.string().min(1).describe("Unique part code / SKU / MPN (e.g. 'MCP23017-E/SP')."),
      name: z.string().min(1).describe("Human-readable part name."),
      description: z.string().optional().default(""),
      category: z
        .string()
        .optional()
        .describe("Category UUID, slug, name, or '/'-delimited path (e.g. 'Electronics / ICs / GPIO Expanders')."),
      create_category_if_missing: z
        .boolean()
        .default(true)
        .describe("Automatically create any missing categories along the provided category path."),
      unit: z.string().optional().default("pcs"),
      is_composite: z.boolean().optional(),
      min_stock: z.number().min(0).optional(),
      tags: z.array(z.string()).optional(),
      attributes: z.record(z.unknown()).optional(),
    },
    async ({ code, name, description, category, create_category_if_missing, unit, is_composite, min_stock, tags, attributes }) =>
      runTool(async () => {
        let categoryId: string | null | undefined = undefined;
        if (category !== undefined) {
          const cat = create_category_if_missing
            ? await client.ensureCategoryPath(category)
            : await client.resolveCategory(category);
          categoryId = cat.id;
        }

        const existing = await client.get<Array<{ id: string }>>("parts", {
          code: `ilike.${code.trim()}`,
          select: "id,code",
          limit: "1",
        });

        const body: Record<string, unknown> = {
          code: code.trim(),
          name: name.trim(),
          description: description ?? "",
          unit: unit ?? "pcs",
        };
        if (categoryId !== undefined) body.category_id = categoryId;
        if (is_composite !== undefined) body.is_composite = is_composite;
        if (min_stock !== undefined) body.min_stock = min_stock;
        if (tags !== undefined) body.tags = tags;
        if (attributes !== undefined) body.attributes = attributes;

        if (existing[0]) {
          const updated = await client.patch<unknown[]>("parts", { id: `eq.${existing[0].id}` }, body);
          return { action: "updated", part: updated[0] };
        }

        const created = await client.post<unknown[]>("parts", body);
        return { action: "created", part: created[0] };
      })
  );

  server.tool(
    "categorize_part",
    "Assign or update a part's category (creating missing hierarchical category paths automatically by default), tags, and structured attributes.",
    {
      part: z.string().describe("Part UUID, code, or name."),
      category: z
        .string()
        .optional()
        .describe("Category UUID, slug, name, or '/'-delimited path (e.g. 'Electronics / ICs / GPIO Expanders')."),
      create_category_if_missing: z.boolean().default(true),
      parent_category: z.string().optional().describe("Optional parent category name/slug/path if creating new category(ies)."),
      tags: z.array(z.string()).optional(),
      merge_tags: z.boolean().default(true).describe("If true, union with existing tags; if false, replace."),
      attributes: z.record(z.unknown()).optional(),
      merge_attributes: z.boolean().default(true).describe("If true, shallow-merge into existing attributes; if false, replace."),
    },
    async ({
      part,
      category,
      create_category_if_missing,
      parent_category,
      tags,
      merge_tags,
      attributes,
      merge_attributes,
    }) =>
      runTool(async () => {
        const existingPart = await client.resolvePart(part);
        const patch: Record<string, unknown> = {};
        let resolvedCategory: unknown = null;

        if (category !== undefined) {
          const cat = create_category_if_missing
            ? await client.ensureCategoryPath(category, parent_category)
            : await client.resolveCategory(category);
          patch.category_id = cat.id;
          resolvedCategory = cat;
        }

        if (tags !== undefined) {
          if (merge_tags) {
            const set = new Set([...(existingPart.tags ?? []), ...tags.map((t) => t.trim()).filter(Boolean)]);
            patch.tags = Array.from(set);
          } else {
            patch.tags = tags.map((t) => t.trim()).filter(Boolean);
          }
        }

        if (attributes !== undefined) {
          patch.attributes = merge_attributes
            ? { ...(existingPart.attributes ?? {}), ...attributes }
            : attributes;
        }

        if (Object.keys(patch).length === 0) {
          throw new InventoryError("Nothing to update: provide at least one of category, tags, or attributes.");
        }

        const updated = await client.patch<unknown[]>("parts", { id: `eq.${existingPart.id}` }, patch);
        return {
          part: updated[0],
          category: resolvedCategory,
        };
      })
  );

  server.tool(
    "upsert_category",
    "Create or update a category in the hierarchical category tree.",
    {
      slug: z.string().min(1).describe("URL-safe unique identifier (e.g. 'gpio-expanders')."),
      name: z.string().min(1).describe("Display name (e.g. 'GPIO Expanders')."),
      parent: z.string().optional().describe("Parent category UUID, slug, or name."),
      description: z.string().optional().default(""),
    },
    async ({ slug, name, parent, description }) =>
      runTool(async () => {
        const cleanSlug = slugify(slug);
        if (!cleanSlug) throw new InventoryError("Category slug cannot be empty");

        let parentId: string | null | undefined = undefined;
        if (parent !== undefined) {
          if (parent === "") {
            parentId = null;
          } else {
            const p = await client.resolveCategory(parent);
            parentId = p.id;
          }
        }

        const existing = await client.get<Array<{ id: string }>>("categories", {
          slug: `eq.${cleanSlug}`,
          limit: "1",
        });

        const body: Record<string, unknown> = {
          slug: cleanSlug,
          name: name.trim(),
          description: description ?? "",
        };
        if (parentId !== undefined) body.parent_id = parentId;

        if (existing[0]) {
          const updated = await client.patch<unknown[]>("categories", { id: `eq.${existing[0].id}` }, body);
          return { action: "updated", category: updated[0] };
        }
        const created = await client.post<unknown[]>("categories", body);
        return { action: "created", category: created[0] };
      })
  );

  server.tool(
    "upsert_location",
    "Create or update a storage location in the hierarchical location tree.",
    {
      code: z.string().min(1).describe("Unique short code (e.g. 'A1', 'SHELF-A')."),
      name: z.string().min(1).describe("Display name (e.g. 'Box A1')."),
      parent: z.string().optional().describe("Parent location UUID, code, or name."),
      location_type: z.string().default("bin").describe("Type label (e.g. room, shelf, rack, cabinet, box, organizer, bin)."),
      description: z.string().optional().default(""),
    },
    async ({ code, name, parent, location_type, description }) =>
      runTool(async () => {
        const cleanCode = code.trim();
        let parentId: string | null | undefined = undefined;
        if (parent !== undefined) {
          if (parent === "") {
            parentId = null;
          } else {
            const p = await client.resolveLocation(parent);
            parentId = p.id;
          }
        }

        const existing = await client.get<Array<{ id: string }>>("locations", {
          code: `ilike.${cleanCode}`,
          limit: "1",
        });

        const body: Record<string, unknown> = {
          code: cleanCode,
          name: name.trim(),
          location_type: location_type.trim(),
          description: description ?? "",
        };
        if (parentId !== undefined) body.parent_id = parentId;

        if (existing[0]) {
          const updated = await client.patch<unknown[]>("locations", { id: `eq.${existing[0].id}` }, body);
          return { action: "updated", location: updated[0] };
        }
        const created = await client.post<unknown[]>("locations", body);
        return { action: "created", location: created[0] };
      })
  );

  server.tool(
    "manage_replacement",
    "Add or remove a replacement/substitute relationship between two parts.",
    {
      action: z.enum(["add", "remove"]),
      part: z.string().describe("Primary part UUID, code, or name."),
      replacement_part: z.string().describe("Substitute part UUID, code, or name."),
      bidirectional: z.boolean().default(true).describe("If true, either part can substitute for the other."),
      priority: z.number().int().default(100).describe("Lower number = higher priority when auto-substituting."),
      notes: z.string().optional().default(""),
    },
    async ({ action, part, replacement_part, bidirectional, priority, notes }) =>
      runTool(async () => {
        const p1 = await client.resolvePart(part);
        const p2 = await client.resolvePart(replacement_part);

        if (action === "remove") {
          const deleted = await client.delete<unknown[]>("part_replacements", {
            or: `(and(part_id.eq.${p1.id},replacement_part_id.eq.${p2.id}),and(part_id.eq.${p2.id},replacement_part_id.eq.${p1.id}))`,
          });
          return { action: "removed", deleted_count: deleted.length, deleted };
        }

        const existing = await client.get<Array<{ id: string }>>("part_replacements", {
          part_id: `eq.${p1.id}`,
          replacement_part_id: `eq.${p2.id}`,
          limit: "1",
        });

        const body = {
          part_id: p1.id,
          replacement_part_id: p2.id,
          bidirectional,
          priority,
          notes: notes ?? "",
        };

        if (existing[0]) {
          const updated = await client.patch<unknown[]>("part_replacements", { id: `eq.${existing[0].id}` }, body);
          return { action: "updated", replacement: updated[0] };
        }
        const created = await client.post<unknown[]>("part_replacements", body);
        return { action: "created", replacement: created[0] };
      })
  );

  server.tool(
    "manage_part_link",
    "Add or remove an external/datasheet/supplier link attached to a part.",
    {
      action: z.enum(["add", "remove"]),
      part: z.string().optional().describe("Part UUID, code, or name (required for 'add')."),
      link_id: z.string().optional().describe("Link UUID (required for 'remove')."),
      link_type: z
        .enum(["supplier", "datasheet", "product_page", "schematic", "cad", "documentation", "external"])
        .default("external"),
      url: z.string().optional(),
      title: z.string().optional().default(""),
      supplier: z.string().optional().describe("Supplier UUID, code, or name."),
      supplier_sku: z.string().optional().default(""),
      unit_price: z.number().min(0).optional(),
      currency: z.string().default("USD"),
      moq: z.number().int().positive().optional(),
      lead_time_days: z.number().int().min(0).optional(),
      notes: z.string().optional().default(""),
    },
    async (args) =>
      runTool(async () => {
        if (args.action === "remove") {
          if (!args.link_id) throw new InventoryError("link_id is required when action is 'remove'");
          const deleted = await client.delete<unknown[]>("part_links", { id: `eq.${args.link_id}` });
          return { action: "removed", deleted };
        }

        if (!args.part) throw new InventoryError("part is required when action is 'add'");
        if (!args.url) throw new InventoryError("url is required when action is 'add'");
        const part = await client.resolvePart(args.part);
        let supplierId: string | null = null;
        if (args.supplier) {
          const sup = await client.resolveSupplier(args.supplier);
          supplierId = sup.id;
        }

        const created = await client.post<unknown[]>("part_links", {
          part_id: part.id,
          supplier_id: supplierId,
          link_type: args.link_type,
          title: args.title ?? "",
          url: args.url,
          supplier_sku: args.supplier_sku ?? "",
          unit_price: args.unit_price ?? null,
          currency: args.currency ?? "USD",
          moq: args.moq ?? null,
          lead_time_days: args.lead_time_days ?? null,
          notes: args.notes ?? "",
        });
        return { action: "created", link: created[0] };
      })
  );
}
