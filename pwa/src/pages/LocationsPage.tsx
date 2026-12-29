import { useEffect, useState, useCallback, FormEvent } from "react";
import { Link } from "react-router-dom";
import { MapPin, Plus, ArrowLeftRight } from "lucide-react";
import { api, LocationTree, PartSummary, StockByLocation, formatQty } from "../lib/postgrest";
import { Modal } from "../components/Modal";
import { StockActionModal } from "../components/StockActionModal";

export function LocationsPage() {
  const [locations, setLocations] = useState<LocationTree[]>([]);
  const [parts, setParts] = useState<PartSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [includeDesc, setIncludeDesc] = useState(true);
  const [stock, setStock] = useState<StockByLocation[]>([]);
  const [addOpen, setAddOpen] = useState(false);
  const [stockModal, setStockModal] = useState<{ open: boolean; partId?: string; locId?: string }>({ open: false });
  const [error, setError] = useState("");

  const loadLocations = useCallback(async () => {
    try {
      const [locs, p] = await Promise.all([api.getLocations(), api.getParts()]);
      setLocations(locs);
      setParts(p);
      setSelectedId((prev) => prev || locs[0]?.id || "");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const loadStock = useCallback(async () => {
    if (!selectedId) return;
    try {
      const rows = await api.getStockByLocation(selectedId, includeDesc);
      setStock(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [selectedId, includeDesc]);

  useEffect(() => {
    loadLocations();
  }, [loadLocations]);

  useEffect(() => {
    loadStock();
  }, [loadStock]);

  const selected = locations.find((l) => l.id === selectedId);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Storage Locations</h1>
          <p className="text-sm text-slate-500">Hierarchical warehouse, room, shelf, box, and bin tree.</p>
        </div>
        <button
          onClick={() => setAddOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-teal-600"
        >
          <Plus className="h-4 w-4" /> New Location
        </button>
      </div>

      {error && <div className="rounded-lg bg-red-50 dark:bg-red-950/40 p-3 text-sm text-red-700 dark:text-red-300">{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Tree */}
        <aside className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-1">
          {locations.map((l) => (
            <button
              key={l.id}
              onClick={() => setSelectedId(l.id)}
              style={{ paddingLeft: `${12 + l.depth * 18}px` }}
              className={`w-full flex items-center justify-between rounded-lg pr-3 py-2 text-left text-sm transition ${
                selectedId === l.id
                  ? "bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 font-medium"
                  : "hover:bg-slate-100 dark:hover:bg-slate-800"
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <MapPin className="h-3.5 w-3.5 shrink-0 opacity-70" />
                <span className="truncate">{l.name}</span>
                <span className="font-mono text-[10px] text-slate-400">{l.code}</span>
              </span>
              <span className="text-[11px] font-mono text-slate-500 shrink-0">{l.direct_item_count}</span>
            </button>
          ))}
        </aside>

        {/* Stock listing */}
        <section className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="font-semibold text-sm">{selected ? `${selected.name} (${selected.code})` : "Select a location"}</h2>
              {selected && <div className="text-xs text-slate-500">{selected.full_path} · {selected.location_type}</div>}
            </div>
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input type="checkbox" checked={includeDesc} onChange={(e) => setIncludeDesc(e.target.checked)} className="rounded" />
              Include sub-locations
            </label>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {stock.length === 0 ? (
              <div className="px-5 py-10 text-center text-sm text-slate-500">No stock stored here.</div>
            ) : (
              stock.map((s) => (
                <div key={s.stock_item_id} className="flex items-center justify-between px-5 py-3 gap-3">
                  <div className="min-w-0">
                    <Link to={`/parts/${s.part_id}`} className="font-mono text-sm font-semibold text-teal-800 dark:text-teal-300 hover:underline">
                      {s.part_code}
                    </Link>
                    <div className="text-xs text-slate-500 truncate">
                      {s.part_name} · <span className="font-mono">{s.location_code}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono text-sm font-semibold">
                      {formatQty(s.quantity)} {s.unit}
                    </span>
                    <button
                      onClick={() => setStockModal({ open: true, partId: s.part_id, locId: s.location_id })}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <ArrowLeftRight className="h-3 w-3" /> Move
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      <NewLocationModal open={addOpen} onClose={() => setAddOpen(false)} locations={locations} onCreated={loadLocations} />
      <StockActionModal
        open={stockModal.open}
        onClose={() => setStockModal({ open: false })}
        onSuccess={() => {
          loadLocations();
          loadStock();
        }}
        parts={parts}
        locations={locations}
        defaultPartId={stockModal.partId}
        defaultLocationId={stockModal.locId}
        defaultMode="move"
      />
    </div>
  );
}

function NewLocationModal({
  open,
  onClose,
  locations,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  locations: LocationTree[];
  onCreated: () => void;
}) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState("");
  const [locType, setLocType] = useState("box");
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await api.createLocation({
        code: code.trim(),
        name: name.trim(),
        parent_id: parentId || null,
        location_type: locType,
      });
      setCode("");
      setName("");
      onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <Modal open={open} title="Create Location" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Code *</label>
            <input value={code} onChange={(e) => setCode(e.target.value)} required placeholder="e.g. A3" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Type</label>
            <select value={locType} onChange={(e) => setLocType(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              <option value="room">room</option>
              <option value="shelf">shelf</option>
              <option value="cabinet">cabinet</option>
              <option value="box">box</option>
              <option value="organizer">organizer</option>
              <option value="bin">bin</option>
            </select>
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Name *</label>
          <input value={name} onChange={(e) => setName(e.target.value)} required placeholder="Box A3" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Parent Location</label>
          <select value={parentId} onChange={(e) => setParentId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
            <option value="">(Top level)</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {"— ".repeat(l.depth)}{l.name} ({l.code})
              </option>
            ))}
          </select>
        </div>
        {error && <div className="rounded bg-red-50 dark:bg-red-950/40 p-2 text-xs text-red-700">{error}</div>}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm">Cancel</button>
          <button type="submit" className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white">Create</button>
        </div>
      </form>
    </Modal>
  );
}
