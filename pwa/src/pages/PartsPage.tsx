import { useEffect, useState, useCallback, useMemo, FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Plus,
  Search,
  ArrowDownToLine,
  Layers,
  Repeat,
  ChevronRight,
  ChevronDown,
  FolderTree,
  Folder,
  FolderOpen,
  Image as ImageIcon,
  ImageOff,
  Package,
  MapPin,
} from "lucide-react";
import { api, CategoryTree, LocationTree, PartSummary, formatQty } from "../lib/postgrest";
import { computeRolledUpCounts, getPartImageUrl, getSpecificSpecs } from "../lib/partDisplay";
import { Modal } from "../components/Modal";
import { StockActionModal } from "../components/StockActionModal";

const UNCATEGORIZED = "__uncategorized__";
const SHOW_IMAGES_KEY = "inventory_show_images";

export function PartsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [allParts, setAllParts] = useState<PartSummary[]>([]);
  const [searchResults, setSearchResults] = useState<PartSummary[] | null>(null);
  const [categories, setCategories] = useState<CategoryTree[]>([]);
  const [locations, setLocations] = useState<LocationTree[]>([]);
  const [query, setQuery] = useState("");
  const [selectedCategoryId, setSelectedCategoryId] = useState(searchParams.get("category") || "");
  const [onlyComposite, setOnlyComposite] = useState(searchParams.get("composite") === "1");
  const [onlyLow, setOnlyLow] = useState(searchParams.get("low") === "1");
  const [onlyInStock, setOnlyInStock] = useState(false);
  const [showImages, setShowImages] = useState(() => localStorage.getItem(SHOW_IMAGES_KEY) !== "false");
  const [mobileTreeOpen, setMobileTreeOpen] = useState(false);
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  const [brokenImages, setBrokenImages] = useState<Set<string>>(() => new Set());
  const [lightbox, setLightbox] = useState<{ url: string; title: string } | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [newOpen, setNewOpen] = useState(false);
  const [stockModal, setStockModal] = useState<{ open: boolean; partId?: string }>({ open: false });

  useEffect(() => {
    localStorage.setItem(SHOW_IMAGES_KEY, String(showImages));
  }, [showImages]);

  const loadBase = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [cats, locs, list] = await Promise.all([
        api.getCategories(),
        api.getLocations(),
        api.getParts(),
      ]);
      setCategories(cats);
      setLocations(locs);
      setAllParts(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBase();
  }, [loadBase]);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setSearchResults(null);
      return;
    }
    const catFilter = selectedCategoryId && selectedCategoryId !== UNCATEGORIZED ? selectedCategoryId : null;
    const t = setTimeout(async () => {
      try {
        const res = await api.searchPartsRanked(q, catFilter, onlyInStock, 200);
        setSearchResults(res);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    }, 180);
    return () => clearTimeout(t);
  }, [query, selectedCategoryId, onlyInStock]);

  function selectCategory(id: string) {
    setSelectedCategoryId(id);
    setMobileTreeOpen(false);
    const next = new URLSearchParams(searchParams);
    if (id) next.set("category", id);
    else next.delete("category");
    setSearchParams(next, { replace: true });
  }

  function toggleCollapse(id: string) {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const childrenByParent = useMemo(() => {
    const map = new Map<string | null, CategoryTree[]>();
    for (const c of categories) {
      const key = c.parent_id && catMap.has(c.parent_id) ? c.parent_id : null;
      const arr = map.get(key) ?? [];
      arr.push(c);
      map.set(key, arr);
    }
    return map;
  }, [categories, catMap]);

  const rolledUpCounts = useMemo(
    () => computeRolledUpCounts(allParts, categories),
    [allParts, categories]
  );

  const uncategorizedCount = useMemo(
    () => allParts.filter((p) => !p.category_id).length,
    [allParts]
  );

  const selectedCategory = selectedCategoryId && selectedCategoryId !== UNCATEGORIZED
    ? catMap.get(selectedCategoryId) ?? null
    : null;

  const breadcrumbs = useMemo(() => {
    if (!selectedCategory) return [];
    return selectedCategory.ancestor_ids
      .map((id) => catMap.get(id))
      .filter((c): c is CategoryTree => Boolean(c));
  }, [selectedCategory, catMap]);

  const visibleParts = useMemo(() => {
    const source = query.trim() && searchResults ? searchResults : allParts;
    return source.filter((p) => {
      if (selectedCategoryId === UNCATEGORIZED) {
        if (p.category_id !== null) return false;
      } else if (selectedCategoryId && !query.trim()) {
        if (!p.category_id) return false;
        const pCat = catMap.get(p.category_id);
        if (!pCat?.ancestor_ids.includes(selectedCategoryId)) return false;
      }
      if (onlyComposite && !p.is_composite) return false;
      if (onlyLow && !p.is_low_stock) return false;
      if (onlyInStock && p.effective_stock <= 0) return false;
      return true;
    });
  }, [allParts, searchResults, query, selectedCategoryId, catMap, onlyComposite, onlyLow, onlyInStock]);

  function renderTreeNodes(parentId: string | null, depth: number): React.ReactNode {
    const nodes = childrenByParent.get(parentId) ?? [];
    return nodes.map((node) => {
      const hasKids = (childrenByParent.get(node.id)?.length ?? 0) > 0;
      const collapsed = collapsedIds.has(node.id);
      const active = selectedCategoryId === node.id;
      const total = rolledUpCounts.get(node.id) ?? 0;

      return (
        <div key={node.id}>
          <div
            style={{ paddingLeft: `${8 + depth * 14}px` }}
            className={`group flex items-center gap-1 pr-2 py-1.5 rounded-lg text-sm cursor-pointer transition ${
              active
                ? "bg-teal-50 dark:bg-teal-950/70 text-teal-800 dark:text-teal-300 font-medium"
                : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70"
            }`}
            onClick={() => selectCategory(node.id)}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (hasKids) toggleCollapse(node.id);
              }}
              className={`p-0.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700/70 ${
                hasKids ? "opacity-70" : "opacity-0 pointer-events-none"
              }`}
              aria-label={collapsed ? "Expand category" : "Collapse category"}
            >
              {collapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
            {active || (hasKids && !collapsed) ? (
              <FolderOpen className="h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
            ) : (
              <Folder className="h-4 w-4 shrink-0 opacity-60" />
            )}
            <span className="truncate flex-1">{node.name}</span>
            <span
              className={`text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded-full ${
                active
                  ? "bg-teal-100 dark:bg-teal-900/70 text-teal-800 dark:text-teal-200"
                  : "text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-300"
              }`}
              title={`${node.part_count} direct, ${total} total including subcategories`}
            >
              {total}
            </span>
          </div>
          {hasKids && !collapsed && <div>{renderTreeNodes(node.id, depth + 1)}</div>}
        </div>
      );
    });
  }

  const refreshAfterMutation = () => {
    loadBase();
    if (query.trim()) {
      const catFilter = selectedCategoryId && selectedCategoryId !== UNCATEGORIZED ? selectedCategoryId : null;
      api.searchPartsRanked(query.trim(), catFilter, onlyInStock, 200).then(setSearchResults).catch(() => {});
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Parts Catalog</h1>
          <p className="text-sm text-slate-500">
            Browse categories hierarchically (includes subcategories) and inspect key specifications.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMobileTreeOpen((o) => !o)}
            className="lg:hidden inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-medium"
          >
            <FolderTree className="h-4 w-4 text-teal-700" />
            {selectedCategory ? selectedCategory.name : selectedCategoryId === UNCATEGORIZED ? "Uncategorized" : "Categories"}
          </button>
          <button
            onClick={() => setNewOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-teal-600"
          >
            <Plus className="h-4 w-4" /> New Part
          </button>
        </div>
      </div>

      {/* Main Split Layout: Category Tree + Parts List */}
      <div className="grid grid-cols-1 lg:grid-cols-[270px_minmax(0,1fr)] gap-5 items-start">
        {/* Left Category Tree */}
        <aside
          className={`${
            mobileTreeOpen ? "block" : "hidden"
          } lg:block lg:sticky lg:top-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 max-h-[calc(100vh-5rem)] overflow-y-auto`}
        >
          <div className="px-2 pb-2 mb-1 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
              <FolderTree className="h-3.5 w-3.5" /> Categories
            </span>
            <Link to="/categories" className="text-[11px] text-teal-700 dark:text-teal-400 hover:underline">
              Manage
            </Link>
          </div>

          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => selectCategory("")}
              className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-sm transition ${
                selectedCategoryId === ""
                  ? "bg-teal-50 dark:bg-teal-950/70 text-teal-800 dark:text-teal-300 font-medium"
                  : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70"
              }`}
            >
              <Package className="h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
              <span className="flex-1 text-left">All Parts</span>
              <span className="text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded-full text-slate-500">
                {allParts.length}
              </span>
            </button>

            {renderTreeNodes(null, 0)}

            {uncategorizedCount > 0 && (
              <button
                type="button"
                onClick={() => selectCategory(UNCATEGORIZED)}
                className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-sm transition mt-1 pt-2 border-t border-slate-100 dark:border-slate-800 ${
                  selectedCategoryId === UNCATEGORIZED
                    ? "bg-teal-50 dark:bg-teal-950/70 text-teal-800 dark:text-teal-300 font-medium"
                    : "text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800/70"
                }`}
              >
                <Folder className="h-4 w-4 shrink-0 opacity-60" />
                <span className="flex-1 text-left italic">Uncategorized</span>
                <span className="text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded-full">
                  {uncategorizedCount}
                </span>
              </button>
            )}
          </div>
        </aside>

        {/* Right Workspace: Search, Breadcrumb, Concise Part List */}
        <section className="space-y-3 min-w-0">
          {/* Search & Filter Bar */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-2.5">
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search code, name, spec, or tag (fuzzy matching enabled)..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-9 pr-3 py-2 text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <FilterChip active={onlyInStock} onClick={() => setOnlyInStock((v) => !v)} label="In stock" />
              <FilterChip active={onlyLow} onClick={() => setOnlyLow((v) => !v)} label="Low stock" />
              <FilterChip active={onlyComposite} onClick={() => setOnlyComposite((v) => !v)} label="Composite" />
              <button
                type="button"
                onClick={() => setShowImages((v) => !v)}
                className={`ml-auto inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium transition ${
                  showImages
                    ? "border-teal-600/40 bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300"
                    : "border-slate-300 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
                title="Toggle external link image thumbnails"
              >
                {showImages ? <ImageIcon className="h-3.5 w-3.5" /> : <ImageOff className="h-3.5 w-3.5" />}
                Images
              </button>
            </div>
          </div>

          {/* Breadcrumb + Count */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-500">
            <nav className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => selectCategory("")}
                className={`hover:text-teal-700 dark:hover:text-teal-400 ${!selectedCategoryId ? "font-semibold text-slate-800 dark:text-slate-200" : ""}`}
              >
                All Parts
              </button>
              {selectedCategoryId === UNCATEGORIZED && (
                <>
                  <ChevronRight className="h-3 w-3 opacity-60" />
                  <span className="font-semibold text-slate-800 dark:text-slate-200">Uncategorized</span>
                </>
              )}
              {breadcrumbs.map((bc, idx) => (
                <span key={bc.id} className="inline-flex items-center gap-1">
                  <ChevronRight className="h-3 w-3 opacity-60" />
                  <button
                    type="button"
                    onClick={() => selectCategory(bc.id)}
                    className={`hover:text-teal-700 dark:hover:text-teal-400 ${
                      idx === breadcrumbs.length - 1 ? "font-semibold text-slate-800 dark:text-slate-200" : ""
                    }`}
                  >
                    {bc.name}
                  </button>
                </span>
              ))}
              {selectedCategory && (childrenByParent.get(selectedCategory.id)?.length ?? 0) > 0 && (
                <span className="ml-1.5 text-[11px] text-slate-400">(incl. subcategories)</span>
              )}
            </nav>
            <span className="font-mono tabular-nums">
              {loading ? "Loading..." : `${visibleParts.length} ${visibleParts.length === 1 ? "part" : "parts"}`}
            </span>
          </div>

          {error && (
            <div className="rounded-lg border border-red-300 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {/* Concise Part List */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
            {visibleParts.map((p) => {
              const specs = getSpecificSpecs(p, 5);
              const imgUrl = showImages ? getPartImageUrl(p) : null;
              const imgBroken = imgUrl ? brokenImages.has(imgUrl) : false;

              return (
                <div
                  key={p.id}
                  className="flex items-start sm:items-center gap-3.5 px-4 py-3 hover:bg-slate-50/80 dark:hover:bg-slate-800/35 transition"
                >
                  {/* Optional thumbnail */}
                  {showImages && imgUrl && !imgBroken && (
                    <button
                      type="button"
                      onClick={() => setLightbox({ url: imgUrl, title: `${p.code} — ${p.name}` })}
                      className="shrink-0 h-14 w-14 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 overflow-hidden hover:ring-2 hover:ring-teal-600/50 transition"
                      title="Preview image"
                    >
                      <img
                        src={imgUrl}
                        alt={p.name}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setBrokenImages((prev) => {
                            const next = new Set(prev);
                            next.add(imgUrl);
                            return next;
                          })
                        }
                        className="h-full w-full object-contain p-0.5"
                      />
                    </button>
                  )}

                  {/* Concise Description + Specific Specs */}
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <Link
                        to={`/parts/${p.id}`}
                        className="font-mono text-sm font-semibold text-teal-800 dark:text-teal-300 hover:underline"
                      >
                        {p.code}
                      </Link>
                      <span className="text-sm text-slate-700 dark:text-slate-200 truncate">{p.name}</span>
                      {p.is_composite && (
                        <span className="inline-flex items-center gap-1 rounded bg-indigo-100 dark:bg-indigo-950 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 dark:text-indigo-300">
                          <Layers className="h-3 w-3" /> BOM
                        </span>
                      )}
                      {p.is_low_stock && (
                        <span className="rounded bg-amber-100 dark:bg-amber-950 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                          LOW
                        </span>
                      )}
                    </div>

                    {/* Most specific attributes / parameters */}
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {specs.length > 0 ? (
                        specs.map((spec) => (
                          <span
                            key={spec.key}
                            title={spec.tooltip}
                            className="inline-flex items-center rounded-md bg-slate-100 dark:bg-slate-800/90 px-2 py-0.5 text-[11px] font-mono text-slate-700 dark:text-slate-300"
                          >
                            {spec.value}
                          </span>
                        ))
                      ) : p.description ? (
                        <span className="text-xs text-slate-500 line-clamp-1">{p.description}</span>
                      ) : null}

                      {/* Show leaf subcategory when viewing a parent or All Parts */}
                      {p.category_name && p.category_id !== selectedCategoryId && (
                        <button
                          type="button"
                          onClick={() => p.category_id && selectCategory(p.category_id)}
                          className="rounded-md border border-slate-200 dark:border-slate-700 px-1.5 py-0.5 text-[10px] text-slate-500 hover:border-teal-600/40 hover:text-teal-700 dark:hover:text-teal-400"
                        >
                          {p.category_name}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Right Stock & Action Column */}
                  <div className="shrink-0 flex flex-col sm:flex-row items-end sm:items-center gap-2 sm:gap-4">
                    <div className="text-right">
                      <div className="font-mono text-sm font-semibold tabular-nums">
                        <span className={p.is_low_stock ? "text-amber-600 dark:text-amber-400" : ""}>
                          {formatQty(p.direct_stock)}
                        </span>{" "}
                        <span className="text-xs font-normal text-slate-500">{p.unit}</span>
                      </div>
                      <div className="flex items-center justify-end gap-2 text-[11px] text-slate-500">
                        {p.replacement_stock > 0 && (
                          <span className="inline-flex items-center gap-0.5 text-teal-700 dark:text-teal-400" title="Available from replacements">
                            <Repeat className="h-3 w-3" /> +{formatQty(p.replacement_stock)}
                          </span>
                        )}
                        {p.locations?.length > 0 && (
                          <span className="hidden md:inline-flex items-center gap-0.5 font-mono truncate max-w-[140px]">
                            <MapPin className="h-3 w-3 opacity-60 shrink-0" />
                            {p.locations.map((l) => l.location_code).join(", ")}
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      onClick={() => setStockModal({ open: true, partId: p.id })}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <ArrowDownToLine className="h-3 w-3" /> Stock
                    </button>
                  </div>
                </div>
              );
            })}

            {!loading && visibleParts.length === 0 && (
              <div className="px-5 py-12 text-center text-sm text-slate-500">
                No matching parts in this category.
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Image Lightbox Modal */}
      <Modal
        open={!!lightbox}
        title={lightbox?.title || "Part Image"}
        onClose={() => setLightbox(null)}
        maxWidth="max-w-3xl"
      >
        {lightbox && (
          <div className="flex flex-col items-center gap-3">
            <img
              src={lightbox.url}
              alt={lightbox.title}
              referrerPolicy="no-referrer"
              className="max-h-[70vh] w-auto rounded-lg object-contain bg-slate-50 dark:bg-slate-950"
            />
            <a
              href={lightbox.url}
              target="_blank"
              rel="noreferrer"
              className="text-xs text-teal-700 dark:text-teal-400 hover:underline truncate max-w-full"
            >
              {lightbox.url}
            </a>
          </div>
        )}
      </Modal>

      <NewPartModal
        open={newOpen}
        onClose={() => setNewOpen(false)}
        categories={categories}
        defaultCategoryId={selectedCategory?.id || ""}
        onCreated={refreshAfterMutation}
      />
      <StockActionModal
        open={stockModal.open}
        onClose={() => setStockModal({ open: false })}
        onSuccess={refreshAfterMutation}
        parts={allParts}
        locations={locations}
        defaultPartId={stockModal.partId}
      />
    </div>
  );
}

function FilterChip({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full border px-2.5 py-1 font-medium transition ${
        active
          ? "border-teal-600/50 bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300"
          : "border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
      }`}
    >
      {label}
    </button>
  );
}

function NewPartModal({
  open,
  onClose,
  categories,
  defaultCategoryId,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  categories: CategoryTree[];
  defaultCategoryId: string;
  onCreated: () => void;
}) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState(defaultCategoryId);
  const [unit, setUnit] = useState("pcs");
  const [minStock, setMinStock] = useState("0");
  const [isComposite, setIsComposite] = useState(false);
  const [tags, setTags] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) setCategoryId(defaultCategoryId);
  }, [open, defaultCategoryId]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await api.createPart({
        code: code.trim(),
        name: name.trim(),
        category_id: categoryId || null,
        unit: unit.trim() || "pcs",
        min_stock: Number(minStock) || 0,
        is_composite: isComposite,
        tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
        description: description.trim(),
      });
      setCode("");
      setName("");
      setUnit("pcs");
      setMinStock("0");
      setIsComposite(false);
      setTags("");
      setDescription("");
      onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} title="Create New Part" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Code / SKU *</label>
            <input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
              placeholder="e.g. MCP23027"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Unit</label>
            <input
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Name *</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            placeholder="Human-readable name"
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Category</label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="">Uncategorized</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {"— ".repeat(c.depth)}
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Min Stock</label>
            <input
              type="number"
              min="0"
              step="any"
              value={minStock}
              onChange={(e) => setMinStock(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Tags (comma-separated)</label>
          <input
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="i2c, dip28, 5v"
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Description</label>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
          />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={isComposite} onChange={(e) => setIsComposite(e.target.checked)} className="rounded" />
          Composite part (built from BOM)
        </label>
        {error && <div className="rounded-lg bg-red-50 dark:bg-red-950/40 p-2.5 text-xs text-red-700 dark:text-red-300">{error}</div>}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm hover:bg-slate-100 dark:hover:bg-slate-800">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-600 disabled:opacity-50">
            {busy ? "Creating..." : "Create Part"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
