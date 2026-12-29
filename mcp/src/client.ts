export class InventoryError extends Error {
  public readonly details?: unknown;

  constructor(message: string, details?: unknown) {
    super(message);
    this.name = "InventoryError";
    this.details = details;
  }
}

export interface PartSummary {
  id: string;
  code: string;
  name: string;
  description: string;
  category_id: string | null;
  category_slug: string | null;
  category_name: string | null;
  category_path: string | null;
  unit: string;
  is_composite: boolean;
  min_stock: number;
  tags: string[];
  attributes: Record<string, unknown>;
  direct_stock: number;
  replacement_stock: number;
  effective_stock: number;
  is_low_stock: boolean;
  bom_item_count: number;
  used_in_count: number;
  replacement_count: number;
  locations: Array<{
    location_id: string;
    location_code: string;
    location_name: string;
    full_path: string;
    quantity: number;
  }>;
  match_score?: number;
}

export interface CategoryTreeRow {
  id: string;
  slug: string;
  name: string;
  parent_id: string | null;
  description: string;
  depth: number;
  full_path: string;
  slug_path: string;
  ancestor_ids: string[];
  part_count: number;
}

export interface LocationTreeRow {
  id: string;
  code: string;
  name: string;
  parent_id: string | null;
  location_type: string;
  description: string;
  depth: number;
  full_path: string;
  code_path: string;
  ancestor_ids: string[];
  direct_item_count: number;
  direct_total_quantity: number;
}

export interface SupplierRow {
  id: string;
  code: string;
  name: string;
  website_url: string;
  contact_email: string;
  notes: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value.trim());
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function escapePostgrestValue(val: string): string {
  // PostgREST uses double quotes inside logical expressions only if needed;
  // for simple eq/ilike query values, URLSearchParams handles encoding.
  return val;
}

export class InventoryClient {
  public readonly baseUrl: string;
  public readonly token?: string;
  public readonly schema?: string;
  public readonly defaultActor: string;

  constructor(options?: { baseUrl?: string; token?: string; schema?: string; actor?: string }) {
    this.baseUrl = (options?.baseUrl ?? process.env.INVENTORY_API_URL ?? "http://localhost:3000").replace(/\/+$/, "");
    this.token = options?.token ?? process.env.INVENTORY_API_TOKEN ?? undefined;
    const rawSchema = options?.schema ?? process.env.INVENTORY_API_SCHEMA;
    this.schema = rawSchema && rawSchema.trim() ? rawSchema.trim() : undefined;
    this.defaultActor = options?.actor ?? process.env.INVENTORY_ACTOR ?? "agent";
  }

  private headers(extra?: Record<string, string>): Record<string, string> {
    const h: Record<string, string> = {
      Accept: "application/json",
      "Content-Type": "application/json",
      ...extra,
    };
    if (this.token) {
      h.Authorization = `Bearer ${this.token}`;
    }
    return h;
  }

  private async request<T>(
    path: string,
    init: RequestInit & { params?: Record<string, string | undefined>; prefer?: string } = {}
  ): Promise<T> {
    const url = new URL(`${this.baseUrl}/${path.replace(/^\/+/, "")}`);
    if (init.params) {
      for (const [k, v] of Object.entries(init.params)) {
        if (v !== undefined) {
          url.searchParams.append(k, escapePostgrestValue(v));
        }
      }
    }

    const extraHeaders: Record<string, string> = {};
    if (this.schema) {
      const method = (init.method ?? "GET").toUpperCase();
      extraHeaders["Accept-Profile"] = this.schema;
      if (method !== "GET" && method !== "HEAD") {
        extraHeaders["Content-Profile"] = this.schema;
      }
    }
    if (init.prefer) {
      extraHeaders.Prefer = init.prefer;
    }

    let res: Response;
    try {
      res = await fetch(url.toString(), {
        ...init,
        headers: this.headers({ ...extraHeaders, ...(init.headers as Record<string, string> | undefined) }),
      });
    } catch (err) {
      throw new InventoryError(
        `Unable to reach PostgREST API at ${this.baseUrl}: ${err instanceof Error ? err.message : String(err)}`
      );
    }

    const text = await res.text();
    let payload: unknown = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = text;
      }
    }

    if (!res.ok) {
      if (payload && typeof payload === "object") {
        const errObj = payload as { message?: string; details?: string; hint?: string; code?: string };
        const parts = [errObj.message ?? `HTTP ${res.status}`];
        if (errObj.details) parts.push(`Details: ${errObj.details}`);
        if (errObj.hint) parts.push(`Hint: ${errObj.hint}`);
        throw new InventoryError(parts.join(" | "), payload);
      }
      throw new InventoryError(`HTTP ${res.status}: ${text || res.statusText}`);
    }

    return payload as T;
  }

  async get<T>(tableOrView: string, params?: Record<string, string | undefined>): Promise<T> {
    return this.request<T>(tableOrView, { method: "GET", params });
  }

  async post<T>(
    table: string,
    body: unknown,
    options?: { params?: Record<string, string | undefined>; prefer?: string }
  ): Promise<T> {
    return this.request<T>(table, {
      method: "POST",
      body: JSON.stringify(body),
      params: options?.params,
      prefer: options?.prefer ?? "return=representation",
    });
  }

  async patch<T>(
    table: string,
    params: Record<string, string | undefined>,
    body: unknown,
    prefer = "return=representation"
  ): Promise<T> {
    return this.request<T>(table, {
      method: "PATCH",
      body: JSON.stringify(body),
      params,
      prefer,
    });
  }

  async delete<T>(table: string, params: Record<string, string | undefined>): Promise<T> {
    return this.request<T>(table, {
      method: "DELETE",
      params,
      prefer: "return=representation",
    });
  }

  async rpc<T>(fnName: string, args: Record<string, unknown>): Promise<T> {
    return this.request<T>(`rpc/${fnName}`, {
      method: "POST",
      body: JSON.stringify(args),
    });
  }

  async findPartExact(idOrCodeOrName: string): Promise<PartSummary | null> {
    const q = idOrCodeOrName.trim();
    if (!q) return null;

    if (isUuid(q)) {
      const rows = await this.get<PartSummary[]>("v_part_stock_summary", { id: `eq.${q}`, limit: "1" });
      return rows[0] ?? null;
    }

    const byCode = await this.get<PartSummary[]>("v_part_stock_summary", { code: `ilike.${q}`, limit: "1" });
    if (byCode[0]) return byCode[0];

    const byName = await this.get<PartSummary[]>("v_part_stock_summary", { name: `ilike.${q}`, limit: "1" });
    if (byName[0]) return byName[0];

    return null;
  }

  async searchPartsRanked(
    query: string,
    options?: { categoryId?: string | null; onlyInStock?: boolean; limit?: number }
  ): Promise<PartSummary[]> {
    const res = await this.rpc<PartSummary[]>("search_parts_ranked", {
      p_query: query,
      p_category_id: options?.categoryId ?? null,
      p_only_in_stock: options?.onlyInStock ?? false,
      p_limit: options?.limit ?? 25,
    });
    return Array.isArray(res) ? res : [];
  }

  async resolvePart(idOrCodeOrName: string): Promise<PartSummary> {
    const exact = await this.findPartExact(idOrCodeOrName);
    if (exact) return exact;

    const fuzzy = await this.searchPartsRanked(idOrCodeOrName, { limit: 5 });
    throw new InventoryError(
      `Part "${idOrCodeOrName}" not found.${fuzzy.length ? " Did you mean one of the similar parts listed in details?" : ""}`,
      {
        query: idOrCodeOrName,
        similar_parts: fuzzy.map((p) => ({
          id: p.id,
          code: p.code,
          name: p.name,
          match_score: p.match_score,
          direct_stock: p.direct_stock,
          effective_stock: p.effective_stock,
          category_path: p.category_path,
        })),
      }
    );
  }

  async resolveLocation(idOrCodeOrName: string): Promise<LocationTreeRow> {
    const q = idOrCodeOrName.trim();
    if (!q) throw new InventoryError("Location identifier cannot be empty");

    if (isUuid(q)) {
      const rows = await this.get<LocationTreeRow[]>("v_locations_tree", { id: `eq.${q}`, limit: "1" });
      if (rows[0]) return rows[0];
    }

    const byCode = await this.get<LocationTreeRow[]>("v_locations_tree", { code: `ilike.${q}`, limit: "1" });
    if (byCode[0]) return byCode[0];

    const byName = await this.get<LocationTreeRow[]>("v_locations_tree", { name: `ilike.${q}`, limit: "1" });
    if (byName[0]) return byName[0];

    const all = await this.get<LocationTreeRow[]>("v_locations_tree", { order: "full_path.asc" });
    const lower = q.toLowerCase();
    const byPath = all.find(
      (l) =>
        l.full_path.toLowerCase() === lower ||
        l.code_path.toLowerCase() === lower ||
        l.full_path.toLowerCase().includes(lower) ||
        l.name.toLowerCase().includes(lower)
    );
    if (byPath) return byPath;

    throw new InventoryError(`Location "${idOrCodeOrName}" not found.`, {
      available_locations: all.map((l) => ({ code: l.code, name: l.name, full_path: l.full_path })),
    });
  }

  async resolveCategory(idOrSlugOrName: string): Promise<CategoryTreeRow> {
    const q = idOrSlugOrName.trim();
    if (!q) throw new InventoryError("Category identifier cannot be empty");

    if (isUuid(q)) {
      const rows = await this.get<CategoryTreeRow[]>("v_categories_tree", { id: `eq.${q}`, limit: "1" });
      if (rows[0]) return rows[0];
    }

    const slug = slugify(q);
    const bySlug = await this.get<CategoryTreeRow[]>("v_categories_tree", { slug: `eq.${slug}`, limit: "1" });
    if (bySlug[0]) return bySlug[0];

    const byName = await this.get<CategoryTreeRow[]>("v_categories_tree", { name: `ilike.${q}`, limit: "1" });
    if (byName[0]) return byName[0];

    const all = await this.get<CategoryTreeRow[]>("v_categories_tree", { order: "full_path.asc" });
    const lower = q.toLowerCase();
    const byPath = all.find(
      (c) =>
        c.full_path.toLowerCase() === lower ||
        c.slug_path.toLowerCase() === lower ||
        c.full_path.toLowerCase().includes(lower)
    );
    if (byPath) return byPath;

    throw new InventoryError(`Category "${idOrSlugOrName}" not found.`, {
      available_categories: all.map((c) => ({ slug: c.slug, name: c.name, full_path: c.full_path })),
    });
  }

  async ensureCategoryPath(categoryInput: string, parentInput?: string): Promise<CategoryTreeRow> {
    const trimmed = categoryInput.trim();
    if (!trimmed) throw new InventoryError("Category path cannot be empty");

    try {
      return await this.resolveCategory(trimmed);
    } catch {
      // Create missing segment(s) along the path
    }

    const segments = trimmed
      .split("/")
      .map((s) => s.trim())
      .filter(Boolean);
    if (segments.length === 0) throw new InventoryError("Category path cannot be empty");

    let parentId: string | null = null;
    if (parentInput && parentInput.trim()) {
      const parentCat = await this.ensureCategoryPath(parentInput.trim());
      parentId = parentCat.id;
    }

    let current: CategoryTreeRow | null = null;
    for (const seg of segments) {
      const segSlug = slugify(seg);
      if (!segSlug) throw new InventoryError(`Invalid category segment: "${seg}"`);

      const existing = await this.get<Array<{ id: string }>>("categories", {
        slug: `eq.${segSlug}`,
        limit: "1",
      });

      if (existing[0]) {
        const treeRows = await this.get<CategoryTreeRow[]>("v_categories_tree", {
          id: `eq.${existing[0].id}`,
          limit: "1",
        });
        current = treeRows[0];
        parentId = existing[0].id;
      } else {
        const created = await this.post<Array<{ id: string }>>("categories", {
          slug: segSlug,
          name: seg,
          parent_id: parentId,
        });
        const treeRows = await this.get<CategoryTreeRow[]>("v_categories_tree", {
          id: `eq.${created[0].id}`,
          limit: "1",
        });
        current = treeRows[0];
        parentId = created[0].id;
      }
    }

    if (!current) throw new InventoryError(`Failed to ensure category path "${categoryInput}"`);
    return current;
  }

  async resolveSupplier(idOrCodeOrName: string): Promise<SupplierRow> {
    const q = idOrCodeOrName.trim();
    if (!q) throw new InventoryError("Supplier identifier cannot be empty");

    if (isUuid(q)) {
      const rows = await this.get<SupplierRow[]>("suppliers", { id: `eq.${q}`, limit: "1" });
      if (rows[0]) return rows[0];
    }

    const byCode = await this.get<SupplierRow[]>("suppliers", { code: `ilike.${q}`, limit: "1" });
    if (byCode[0]) return byCode[0];

    const byName = await this.get<SupplierRow[]>("suppliers", { name: `ilike.${q}`, limit: "1" });
    if (byName[0]) return byName[0];

    const all = await this.get<SupplierRow[]>("suppliers", { order: "name.asc" });
    throw new InventoryError(`Supplier "${idOrCodeOrName}" not found.`, {
      available_suppliers: all.map((s) => ({ code: s.code, name: s.name })),
    });
  }
}

export function ok(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

export function fail(err: unknown) {
  const payload =
    err instanceof InventoryError
      ? { error: err.message, ...(err.details ? { details: err.details } : {}) }
      : { error: err instanceof Error ? err.message : String(err) };
  return {
    isError: true,
    content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }],
  };
}

export async function runTool(fn: () => Promise<unknown>) {
  try {
    return ok(await fn());
  } catch (err) {
    return fail(err);
  }
}
