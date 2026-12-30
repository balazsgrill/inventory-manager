export interface CategoryTree {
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
  parameter_count?: number;
}

export interface CategoryParameterRow {
  category_id: string;
  category_slug: string;
  category_path: string;
  parameter_id: string;
  defined_on_category_id: string;
  defined_on_category_slug: string;
  defined_on_category_name: string;
  defined_on_category_path: string;
  is_inherited: boolean;
  key: string;
  name: string;
  data_type: "text" | "number" | "boolean" | "enum";
  unit: string;
  choices: string[];
  default_value: string | null;
  is_required: boolean;
  sort_order: number;
  description: string;
}

export interface PartEffectiveParameter {
  part_id: string;
  part_code: string;
  parameter_id: string;
  defined_on_category_id: string;
  defined_on_category_slug: string;
  defined_on_category_name: string;
  defined_on_category_path: string;
  is_inherited: boolean;
  is_orphaned: boolean;
  key: string;
  name: string;
  data_type: "text" | "number" | "boolean" | "enum";
  unit: string;
  choices: string[];
  default_value: string | null;
  is_required: boolean;
  sort_order: number;
  description: string;
  value_id: string | null;
  value_text: string | null;
  value_num: number | null;
  value_bool: boolean | null;
  notes: string | null;
  updated_at: string | null;
}

export interface LocationTree {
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

export interface PartLocationQty {
  location_id: string;
  location_code: string;
  location_name: string;
  full_path: string;
  quantity: number;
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
  locations: PartLocationQty[];
  parameters?: Record<
    string,
    {
      value: string;
      value_num: number | null;
      value_bool: boolean | null;
      unit: string;
      name: string;
      data_type: string;
      defined_depth?: number;
      sort_order?: number;
    }
  >;
  image_url?: string | null;
  created_at: string;
  updated_at: string;
  match_score?: number;
}

export interface StockByLocation {
  stock_item_id: string;
  part_id: string;
  part_code: string;
  part_name: string;
  unit: string;
  is_composite: boolean;
  category_id: string | null;
  category_name: string | null;
  category_path: string | null;
  location_id: string;
  location_code: string;
  location_name: string;
  location_path: string;
  ancestor_ids: string[];
  quantity: number;
  notes: string;
  updated_at: string;
}

export interface PartReplacement {
  rule_id: string;
  part_id: string;
  part_code: string;
  part_name: string;
  replacement_part_id: string;
  replacement_code: string;
  replacement_name: string;
  replacement_unit: string;
  bidirectional: boolean;
  priority: number;
  notes: string;
  is_reverse: boolean;
  replacement_stock: number;
}

export interface BomItemDetail {
  id: string;
  parent_part_id: string;
  parent_code: string;
  parent_name: string;
  component_part_id: string;
  component_code: string;
  component_name: string;
  component_unit: string;
  quantity: number;
  reference_designators: string;
  allow_replacements: boolean;
  notes: string;
  direct_stock: number;
  effective_stock: number;
  replacement_count: number;
}

export interface StockMovementDetail {
  id: string;
  part_id: string;
  part_code: string;
  part_name: string;
  part_unit: string;
  from_location_id: string | null;
  from_location_code: string | null;
  from_location_path: string | null;
  to_location_id: string | null;
  to_location_code: string | null;
  to_location_path: string | null;
  quantity: number;
  movement_type: string;
  reference_type: string;
  reference_id: string | null;
  reason: string;
  performed_by: string;
  created_at: string;
}

export interface Supplier {
  id: string;
  code: string;
  name: string;
  website_url: string;
  contact_email: string;
  notes: string;
}

export interface PartLink {
  id: string;
  part_id: string;
  supplier_id: string | null;
  link_type: string;
  title: string;
  url: string;
  supplier_sku: string;
  unit_price: number | null;
  currency: string;
  moq: number | null;
  lead_time_days: number | null;
  notes: string;
  suppliers?: { id: string; code: string; name: string; website_url: string } | null;
}

export interface SupplyOrderItem {
  id: string;
  order_id: string;
  part_id: string;
  supplier_sku: string;
  quantity_ordered: number;
  quantity_received: number;
  unit_price: number | null;
  target_location_id: string | null;
  notes: string;
  parts?: { id: string; code: string; name: string; unit: string };
  locations?: { id: string; code: string; name: string } | null;
}

export interface SupplyOrder {
  id: string;
  order_number: string;
  supplier_id: string | null;
  status: "draft" | "ordered" | "partially_received" | "received" | "cancelled";
  order_date: string | null;
  expected_date: string | null;
  received_date: string | null;
  external_url: string;
  currency: string;
  total_cost: number | null;
  notes: string;
  created_at: string;
  suppliers?: { id: string; code: string; name: string } | null;
  supply_order_items?: SupplyOrderItem[];
}

export interface BuildAvailabilityResult {
  composite_part_id: string;
  composite_code: string;
  composite_name: string;
  unit: string;
  requested_quantity: number;
  allow_replacements: boolean;
  can_build_direct: boolean;
  can_build: boolean;
  max_buildable_direct: number;
  max_buildable_with_replacements: number;
  components: Array<{
    bom_item_id: string;
    component_part_id: string;
    component_code: string;
    component_name: string;
    unit: string;
    qty_per_unit: number;
    required_qty: number;
    reference_designators: string;
    allow_replacements: boolean;
    direct_available: number;
    replacement_available: number;
    effective_available: number;
    shortage: number;
    uses_replacements: boolean;
    locations: PartLocationQty[];
    replacements: Array<{
      part_id: string;
      code: string;
      name: string;
      unit: string;
      priority: number;
      available: number;
      bidirectional: boolean;
      notes: string;
    }>;
  }>;
}

export interface BuildResult {
  dry_run: boolean;
  can_build: boolean;
  build_id?: string;
  composite_code: string;
  composite_name: string;
  quantity?: number;
  quantity_built?: number;
  target_location_code: string;
  target_location_path: string;
  consumption_plan: Array<{
    bom_component_code: string;
    consumed_part_code: string;
    consumed_part_name: string;
    unit: string;
    location_code: string;
    quantity: number;
    is_replacement: boolean;
  }>;
  used_replacements: Array<{
    original_code: string;
    replacement_code: string;
    location_code: string;
    quantity: number;
  }>;
  shortages?: Array<{
    component_code: string;
    component_name: string;
    unit: string;
    required_qty: number;
    shortage_qty: number;
  }>;
  low_stock_warnings?: Array<{
    code: string;
    name: string;
    direct_stock: number;
    min_stock: number;
    unit: string;
  }>;
}

const STORAGE_URL_KEY = "inventory_api_url";
const STORAGE_TOKEN_KEY = "inventory_api_token";
const STORAGE_SCHEMA_KEY = "inventory_api_schema";

export function getApiConfig() {
  const defaultUrl = (import.meta.env.VITE_POSTGREST_URL as string | undefined) || "/api";
  const defaultSchema = (import.meta.env.VITE_POSTGREST_SCHEMA as string | undefined) || "";
  const url = (localStorage.getItem(STORAGE_URL_KEY) || defaultUrl).replace(/\/+$/, "");
  const token = localStorage.getItem(STORAGE_TOKEN_KEY) || "";
  const schema = (localStorage.getItem(STORAGE_SCHEMA_KEY) ?? defaultSchema).trim();
  return { url, token, schema };
}

export function setApiConfig(url: string, token: string, schema = "") {
  if (url.trim()) {
    localStorage.setItem(STORAGE_URL_KEY, url.trim().replace(/\/+$/, ""));
  } else {
    localStorage.removeItem(STORAGE_URL_KEY);
  }
  if (token.trim()) {
    localStorage.setItem(STORAGE_TOKEN_KEY, token.trim());
  } else {
    localStorage.removeItem(STORAGE_TOKEN_KEY);
  }
  if (schema.trim()) {
    localStorage.setItem(STORAGE_SCHEMA_KEY, schema.trim());
  } else {
    localStorage.removeItem(STORAGE_SCHEMA_KEY);
  }
}

export function formatQty(n: number | string | null | undefined): string {
  const num = Number(n ?? 0);
  if (Number.isNaN(num)) return "0";
  return Number.isInteger(num) ? String(num) : num.toFixed(2).replace(/\.?0+$/, "");
}

async function req<T>(
  path: string,
  options: {
    method?: string;
    params?: Record<string, string | undefined>;
    body?: unknown;
    prefer?: string;
    overrideUrl?: string;
    overrideToken?: string;
    overrideSchema?: string;
  } = {}
): Promise<T> {
  const cfg = getApiConfig();
  const baseUrl = (options.overrideUrl ?? cfg.url).replace(/\/+$/, "");
  const token = options.overrideToken ?? cfg.token;
  const schema = (options.overrideSchema ?? cfg.schema).trim();
  const method = (options.method ?? "GET").toUpperCase();

  const qs = new URLSearchParams();
  if (options.params) {
    for (const [k, v] of Object.entries(options.params)) {
      if (v !== undefined) qs.append(k, v);
    }
  }
  const queryStr = qs.toString();
  const fullUrl = `${baseUrl}/${path.replace(/^\/+/, "")}${queryStr ? `?${queryStr}` : ""}`;

  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
  };
  if (schema) {
    headers["Accept-Profile"] = schema;
    if (method !== "GET" && method !== "HEAD") {
      headers["Content-Profile"] = schema;
    }
  }
  if (token) headers.Authorization = `Bearer ${token}`;
  if (options.prefer) headers.Prefer = options.prefer;

  const res = await fetch(fullUrl, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!res.ok) {
    if (data && typeof data === "object" && "message" in data) {
      const e = data as { message: string; details?: string; hint?: string };
      throw new Error([e.message, e.details, e.hint].filter(Boolean).join(" — "));
    }
    throw new Error(`HTTP ${res.status}: ${text || res.statusText}`);
  }
  return data as T;
}

export const api = {
  // Connection test
  async testConnection(url?: string, token?: string, schema?: string) {
    await req("", { overrideUrl: url, overrideToken: token, overrideSchema: schema });
    const parts = await req<PartSummary[]>("v_part_stock_summary", {
      params: { limit: "1" },
      overrideUrl: url,
      overrideToken: token,
      overrideSchema: schema,
    });
    return { ok: true, sampleCount: parts.length };
  },

  // Read views
  getParts: (params?: Record<string, string | undefined>) =>
    req<PartSummary[]>("v_part_stock_summary", { params: { order: "code.asc", ...params } }),
  getPart: async (id: string) => {
    const rows = await req<PartSummary[]>("v_part_stock_summary", { params: { id: `eq.${id}`, limit: "1" } });
    return rows[0] ?? null;
  },
  searchPartsRanked: (query: string, categoryId?: string | null, onlyInStock = false, limit = 100) =>
    req<PartSummary[]>("rpc/search_parts_ranked", {
      method: "POST",
      body: {
        p_query: query,
        p_category_id: categoryId || null,
        p_only_in_stock: onlyInStock,
        p_limit: limit,
      },
    }),
  getCategories: () => req<CategoryTree[]>("v_categories_tree", { params: { order: "full_path.asc" } }),
  getLocations: () => req<LocationTree[]>("v_locations_tree", { params: { order: "full_path.asc" } }),
  getStockByLocation: (locationId: string, includeDescendants: boolean) =>
    req<StockByLocation[]>("v_stock_by_location", {
      params: includeDescendants
        ? { ancestor_ids: `cs.{${locationId}}`, order: "location_path.asc,part_code.asc" }
        : { location_id: `eq.${locationId}`, order: "part_code.asc" },
    }),
  getPartBom: (partId: string) =>
    req<BomItemDetail[]>("v_bom_items_detail", { params: { parent_part_id: `eq.${partId}`, order: "component_code.asc" } }),
  getPartUsedIn: (partId: string) =>
    req<BomItemDetail[]>("v_bom_items_detail", { params: { component_part_id: `eq.${partId}`, order: "parent_code.asc" } }),
  getPartReplacements: (partId: string) =>
    req<PartReplacement[]>("v_part_replacements", { params: { part_id: `eq.${partId}`, order: "priority.asc,replacement_code.asc" } }),
  getPartLinks: (partId: string) =>
    req<PartLink[]>("part_links", {
      params: { part_id: `eq.${partId}`, select: "*,suppliers(id,code,name,website_url)", order: "link_type.asc,title.asc" },
    }),
  getMovements: (params?: Record<string, string | undefined>) =>
    req<StockMovementDetail[]>("v_stock_movements_detail", {
      params: { order: "created_at.desc", limit: "50", ...params },
    }),
  getSuppliers: () => req<Supplier[]>("suppliers", { params: { order: "name.asc" } }),
  getSupplyOrders: () =>
    req<SupplyOrder[]>("supply_orders", {
      params: {
        select: "*,suppliers(id,code,name),supply_order_items(*,parts(id,code,name,unit),locations(id,code,name))",
        order: "created_at.desc",
      },
    }),

  // CRUD
  createPart: (body: Record<string, unknown>) =>
    req<PartSummary[]>("parts", { method: "POST", body, prefer: "return=representation" }),
  updatePart: (id: string, body: Record<string, unknown>) =>
    req<PartSummary[]>("parts", { method: "PATCH", params: { id: `eq.${id}` }, body, prefer: "return=representation" }),
  deletePart: (id: string) => req("parts", { method: "DELETE", params: { id: `eq.${id}` } }),

  createCategory: (body: Record<string, unknown>) =>
    req("categories", { method: "POST", body, prefer: "return=representation" }),
  updateCategory: (id: string, body: Record<string, unknown>) =>
    req("categories", { method: "PATCH", params: { id: `eq.${id}` }, body, prefer: "return=representation" }),
  deleteCategory: (id: string) => req("categories", { method: "DELETE", params: { id: `eq.${id}` } }),

  createLocation: (body: Record<string, unknown>) =>
    req("locations", { method: "POST", body, prefer: "return=representation" }),
  updateLocation: (id: string, body: Record<string, unknown>) =>
    req("locations", { method: "PATCH", params: { id: `eq.${id}` }, body, prefer: "return=representation" }),
  deleteLocation: (id: string) => req("locations", { method: "DELETE", params: { id: `eq.${id}` } }),

  addBomItem: (body: Record<string, unknown>) =>
    req("bom_items", { method: "POST", body, prefer: "return=representation" }),
  deleteBomItem: (id: string) => req("bom_items", { method: "DELETE", params: { id: `eq.${id}` } }),

  addReplacement: (body: Record<string, unknown>) =>
    req("part_replacements", { method: "POST", body, prefer: "return=representation" }),
  deleteReplacement: (ruleId: string) =>
    req("part_replacements", { method: "DELETE", params: { id: `eq.${ruleId}` } }),

  addPartLink: (body: Record<string, unknown>) =>
    req("part_links", { method: "POST", body, prefer: "return=representation" }),
  deletePartLink: (id: string) => req("part_links", { method: "DELETE", params: { id: `eq.${id}` } }),

  createSupplier: (body: Record<string, unknown>) =>
    req("suppliers", { method: "POST", body, prefer: "return=representation" }),
  updateSupplier: (id: string, body: Record<string, unknown>) =>
    req("suppliers", { method: "PATCH", params: { id: `eq.${id}` }, body, prefer: "return=representation" }),
  deleteSupplier: (id: string) => req("suppliers", { method: "DELETE", params: { id: `eq.${id}` } }),

  createSupplyOrder: (body: Record<string, unknown>) =>
    req<SupplyOrder[]>("supply_orders", { method: "POST", body, prefer: "return=representation" }),
  createSupplyOrderItems: (items: Record<string, unknown>[]) =>
    req("supply_order_items", { method: "POST", body: items, prefer: "return=representation" }),
  updateSupplyOrder: (id: string, body: Record<string, unknown>) =>
    req("supply_orders", { method: "PATCH", params: { id: `eq.${id}` }, body, prefer: "return=representation" }),

  // Transactional RPCs
  adjustStock: (args: {
    p_part_id: string;
    p_location_id: string;
    p_delta?: number | null;
    p_new_quantity?: number | null;
    p_movement_type?: string;
    p_reason?: string;
    p_performed_by?: string;
  }) => req("rpc/adjust_stock", { method: "POST", body: { p_performed_by: "human", ...args } }),

  moveStock: (args: {
    p_part_id: string;
    p_from_location_id: string;
    p_to_location_id: string;
    p_quantity: number;
    p_reason?: string;
    p_performed_by?: string;
  }) => req("rpc/move_stock", { method: "POST", body: { p_performed_by: "human", ...args } }),

  checkBuildAvailability: (partId: string, quantity = 1, allowReplacements = true) =>
    req<BuildAvailabilityResult>("rpc/check_build_availability", {
      method: "POST",
      body: {
        p_composite_part_id: partId,
        p_quantity: quantity,
        p_allow_replacements: allowReplacements,
      },
    }),

  buildCompositePart: (args: {
    p_composite_part_id: string;
    p_quantity: number;
    p_target_location_id?: string | null;
    p_allow_replacements?: boolean;
    p_source_location_id?: string | null;
    p_notes?: string;
    p_performed_by?: string;
    p_dry_run?: boolean;
  }) => req<BuildResult>("rpc/build_composite_part", { method: "POST", body: { p_performed_by: "human", ...args } }),

  receiveSupplyOrderItem: (args: {
    p_order_item_id: string;
    p_quantity: number;
    p_location_id?: string | null;
    p_notes?: string;
    p_performed_by?: string;
  }) => req("rpc/receive_supply_order_item", { method: "POST", body: { p_performed_by: "human", ...args } }),

  // Parameters
  getCategoryParameters: (categoryId: string) =>
    req<CategoryParameterRow[]>("v_category_parameters", {
      params: { category_id: `eq.${categoryId}`, order: "is_inherited.asc,sort_order.asc,key.asc" },
    }),
  createCategoryParameter: (body: Record<string, unknown>) =>
    req("category_parameters", { method: "POST", body, prefer: "return=representation" }),
  deleteCategoryParameter: (id: string) =>
    req("category_parameters", { method: "DELETE", params: { id: `eq.${id}` } }),
  getPartEffectiveParameters: (partId: string) =>
    req<PartEffectiveParameter[]>("v_part_effective_parameters", {
      params: { part_id: `eq.${partId}`, order: "is_orphaned.asc,sort_order.asc,key.asc" },
    }),
  setPartParameters: (partId: string, values: Record<string, unknown>, replace = false) =>
    req("rpc/set_part_parameters", {
      method: "POST",
      body: { p_part_id: partId, p_values: values, p_replace: replace },
    }),
};
