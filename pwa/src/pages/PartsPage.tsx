import { useEffect, useState, useCallback, FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Plus, Search, ArrowDownToLine, Layers, Repeat } from "lucide-react";
import { api, CategoryTree, LocationTree, PartSummary, formatQty } from "../lib/postgrest";
import { Modal } from "../components/Modal";
import { StockActionModal } from "../components/StockActionModal";

export function PartsPage() {
  const [searchParams] = useSearchParams();
  const [parts, setParts] = useState<PartSummary[]>([]);
  const [categories, setCategories] = useState<CategoryTree[]>([]);
  const [locations, setLocations] = useState<LocationTree[]>([]);
  const [query, setQuery] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [onlyComposite, setOnlyComposite] = useState(searchParams.get("composite") === "1");
  const [onlyLow, setOnlyLow] = useState(searchParams.get("low") === "1");
  const [onlyInStock, setOnlyInStock] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [newOpen, setNewOpen] = useState(false);
  const [stockModal, setStockModal] = useState<{ open: boolean; partId?: string }>({ open: false });

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [cats, locs, list] = await Promise.all([
        api.getCategories(),
        api.getLocations(),
        query.trim()
          ? api.searchPartsRanked(query.trim(), categoryId || null, onlyInStock, 200)
          : api.getParts(),
      ]);
      setCategories(cats);
      setLocations(locs);
      setParts(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [query, categoryId, onlyInStock]);

  useEffect(() => {
    const t = setTimeout(load, query ? 200 : 0);
    return () => clearTimeout(t);
  }, [load, query]);

  const filtered = parts.filter((p) => {
    if (!query.trim() && categoryId) {
      const cat = categories.find((c) => c.id === categoryId);
      if (cat && p.category_id) {
        const pCat = categories.find((c) => c.id === p.category_id);
        if (!pCat?.ancestor_ids.includes(cat.id)) return false;
      } else if (p.category_id !== categoryId) {
        return false;
      }
    }
    if (onlyComposite && !p.is_composite) return false;
    if (onlyLow && !p.is_low_stock) return false;
    if (!query.trim() && onlyInStock && p.effective_stock <= 0) return false;
    return true;
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Parts Catalog</h1>
          <p className="text-sm text-slate-500">Search by code, name, tag, or attribute (fuzzy trigram ranking enabled).</p>
        </div>
        <button
          onClick={() => setNewOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-teal-600"
        >
          <Plus className="h-4 w-4" /> New Part
        </button>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search parts (e.g. MCP23027, 5V relay, 10k, diode)..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-9 pr-3 py-2 text-sm"
            />
          </div>
          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="sm:w-60 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
          >
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {"— ".repeat(c.depth)}{c.name} ({c.part_count})
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap gap-4 text-xs">
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={onlyComposite} onChange={(e) => setOnlyComposite(e.target.checked)} className="rounded" />
            Composite only
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={onlyLow} onChange={(e) => setOnlyLow(e.target.checked)} className="rounded" />
            Low stock only
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={onlyInStock} onChange={(e) => setOnlyInStock(e.target.checked)} className="rounded" />
            In stock only
          </label>
          <span className="ml-auto text-slate-500">{loading ? "Loading..." : `${filtered.length} parts`}</span>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-300 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
            <tr>
              <th className="text-left px-5 py-3 font-medium">Code / Name</th>
              <th className="text-left px-4 py-3 font-medium hidden md:table-cell">Category</th>
              <th className="text-right px-4 py-3 font-medium">Direct Stock</th>
              <th className="text-right px-4 py-3 font-medium hidden sm:table-cell">Effective</th>
              <th className="text-left px-4 py-3 font-medium hidden lg:table-cell">Locations</th>
              <th className="text-right px-5 py-3 font-medium">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map((p) => (
              <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <td className="px-5 py-3">
                  <div className="flex items-center gap-2">
                    <Link
                      to={`/parts/${p.id}`}
                      className="font-mono font-semibold text-teal-800 dark:text-teal-300 hover:underline"
                    >
                      {p.code}
                    </Link>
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
                  <div className="text-xs text-slate-500 mt-0.5">{p.name}</div>
                </td>
                <td className="px-4 py-3 hidden md:table-cell text-xs text-slate-600 dark:text-slate-400">
                  {p.category_name ? (
                    <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5">{p.category_name}</span>
                  ) : (
                    <span className="text-slate-400 italic">Uncategorized</span>
                  )}
                </td>
                <td className="px-4 py-3 text-right font-mono font-semibold">
                  <span className={p.is_low_stock ? "text-amber-600 dark:text-amber-400" : ""}>
                    {formatQty(p.direct_stock)}
                  </span>{" "}
                  <span className="text-xs font-normal text-slate-500">{p.unit}</span>
                </td>
                <td className="px-4 py-3 text-right hidden sm:table-cell font-mono text-xs">
                  {formatQty(p.effective_stock)}{" "}
                  {p.replacement_stock > 0 && (
                    <span className="inline-flex items-center gap-0.5 text-teal-700 dark:text-teal-400 ml-1" title="Includes replacements">
                      <Repeat className="h-3 w-3" /> +{formatQty(p.replacement_stock)}
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 hidden lg:table-cell text-xs text-slate-500">
                  {p.locations?.length
                    ? p.locations.map((l) => `${l.location_code} (${formatQty(l.quantity)})`).join(", ")
                    : "—"}
                </td>
                <td className="px-5 py-3 text-right">
                  <button
                    onClick={() => setStockModal({ open: true, partId: p.id })}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <ArrowDownToLine className="h-3 w-3" /> Stock
                  </button>
                </td>
              </tr>
            ))}
            {!loading && filtered.length === 0 && (
              <tr>
                <td colSpan={6} className="px-5 py-10 text-center text-sm text-slate-500">
                  No matching parts found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <NewPartModal
        open={newOpen}
        onClose={() => setNewOpen(false)}
        categories={categories}
        onCreated={load}
      />
      <StockActionModal
        open={stockModal.open}
        onClose={() => setStockModal({ open: false })}
        onSuccess={load}
        parts={parts}
        locations={locations}
        defaultPartId={stockModal.partId}
      />
    </div>
  );
}

function NewPartModal({
  open,
  onClose,
  categories,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  categories: CategoryTree[];
  onCreated: () => void;
}) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [unit, setUnit] = useState("pcs");
  const [minStock, setMinStock] = useState("0");
  const [isComposite, setIsComposite] = useState(false);
  const [tags, setTags] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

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
      setCategoryId("");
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
                  {"— ".repeat(c.depth)}{c.name}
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
