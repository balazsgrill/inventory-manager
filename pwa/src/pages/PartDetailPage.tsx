import { useEffect, useState, useCallback, FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowDownToLine,
  Hammer,
  Trash2,
  Plus,
  ExternalLink,
  Layers,
  Repeat,
  CheckCircle2,
  AlertTriangle,
  SlidersHorizontal,
  Save,
} from "lucide-react";
import {
  api,
  BomItemDetail,
  BuildAvailabilityResult,
  LocationTree,
  PartEffectiveParameter,
  PartLink,
  PartReplacement,
  PartSummary,
  StockMovementDetail,
  Supplier,
  formatQty,
} from "../lib/postgrest";
import { StockActionModal } from "../components/StockActionModal";
import { BuildModal } from "../components/BuildModal";
import { Modal } from "../components/Modal";
import { getPartImageUrl } from "../lib/partDisplay";

export function PartDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [part, setPart] = useState<PartSummary | null>(null);
  const [allParts, setAllParts] = useState<PartSummary[]>([]);
  const [locations, setLocations] = useState<LocationTree[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [bom, setBom] = useState<BomItemDetail[]>([]);
  const [usedIn, setUsedIn] = useState<BomItemDetail[]>([]);
  const [replacements, setReplacements] = useState<PartReplacement[]>([]);
  const [links, setLinks] = useState<PartLink[]>([]);
  const [movements, setMovements] = useState<StockMovementDetail[]>([]);
  const [partParams, setPartParams] = useState<PartEffectiveParameter[]>([]);
  const [paramDraft, setParamDraft] = useState<Record<string, string>>({});
  const [savingParams, setSavingParams] = useState(false);
  const [buildReady, setBuildReady] = useState<BuildAvailabilityResult | null>(null);
  const [error, setError] = useState("");
  const [stockModal, setStockModal] = useState<{ open: boolean; locId?: string; mode?: "receive" | "consume" | "adjust" | "move" }>({ open: false });
  const [buildOpen, setBuildOpen] = useState(false);
  const [imgBroken, setImgBroken] = useState(false);
  const [imgOpen, setImgOpen] = useState(false);

  // Quick-add forms
  const [newBomPart, setNewBomPart] = useState("");
  const [newBomQty, setNewBomQty] = useState("1");
  const [newReplPart, setNewReplPart] = useState("");
  const [newReplBidi, setNewReplBidi] = useState(true);
  const [newReplNotes, setNewReplNotes] = useState("");
  const [newLinkUrl, setNewLinkUrl] = useState("");
  const [newLinkTitle, setNewLinkTitle] = useState("");
  const [newLinkType, setNewLinkType] = useState("supplier");
  const [newLinkSupplier, setNewLinkSupplier] = useState("");
  const [newLinkPrice, setNewLinkPrice] = useState("");

  const load = useCallback(async () => {
    if (!id) return;
    setError("");
    try {
      const [p, ap, locs, sups, b, ui, repl, lnk, mov, eparams] = await Promise.all([
        api.getPart(id),
        api.getParts(),
        api.getLocations(),
        api.getSuppliers(),
        api.getPartBom(id),
        api.getPartUsedIn(id),
        api.getPartReplacements(id),
        api.getPartLinks(id),
        api.getMovements({ part_id: `eq.${id}`, limit: "25" }),
        api.getPartEffectiveParameters(id),
      ]);
      setPart(p);
      setAllParts(ap);
      setLocations(locs);
      setSuppliers(sups);
      setBom(b);
      setUsedIn(ui);
      setReplacements(repl);
      setLinks(lnk);
      setMovements(mov);
      setPartParams(eparams);
      const draft: Record<string, string> = {};
      for (const ep of eparams) {
        draft[ep.key] = ep.value_text ?? "";
      }
      setParamDraft(draft);
      setImgBroken(false);

      if (b.length > 0) {
        const ready = await api.checkBuildAvailability(id, 1, true);
        setBuildReady(ready);
      } else {
        setBuildReady(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleDelete() {
    if (!part || !confirm(`Delete part ${part.code}? This cannot be undone.`)) return;
    try {
      await api.deletePart(part.id);
      navigate("/parts");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function addBomLine(e: FormEvent) {
    e.preventDefault();
    if (!part || !newBomPart) return;
    try {
      await api.addBomItem({
        parent_part_id: part.id,
        component_part_id: newBomPart,
        quantity: Number(newBomQty) || 1,
      });
      setNewBomPart("");
      setNewBomQty("1");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function addReplacement(e: FormEvent) {
    e.preventDefault();
    if (!part || !newReplPart) return;
    try {
      await api.addReplacement({
        part_id: part.id,
        replacement_part_id: newReplPart,
        bidirectional: newReplBidi,
        notes: newReplNotes,
      });
      setNewReplPart("");
      setNewReplNotes("");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function addLink(e: FormEvent) {
    e.preventDefault();
    if (!part || !newLinkUrl.trim()) return;
    try {
      await api.addPartLink({
        part_id: part.id,
        link_type: newLinkType,
        title: newLinkTitle.trim() || newLinkUrl.trim(),
        url: newLinkUrl.trim(),
        supplier_id: newLinkSupplier || null,
        unit_price: newLinkPrice ? Number(newLinkPrice) : null,
      });
      setNewLinkUrl("");
      setNewLinkTitle("");
      setNewLinkPrice("");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  if (!part) {
    return (
      <div className="space-y-4">
        <Link to="/parts" className="inline-flex items-center gap-1 text-sm text-teal-700 hover:underline">
          <ArrowLeft className="h-4 w-4" /> Back to Parts
        </Link>
        <div className="text-sm text-slate-500">{error || "Loading part..."}</div>
      </div>
    );
  }

  const heroImg = getPartImageUrl(part, links);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-4 min-w-0">
          {heroImg && !imgBroken && (
            <button
              type="button"
              onClick={() => setImgOpen(true)}
              className="shrink-0 h-20 w-20 sm:h-24 sm:w-24 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden hover:ring-2 hover:ring-teal-600/50 transition"
              title="Enlarge image"
            >
              <img
                src={heroImg}
                alt={part.name}
                referrerPolicy="no-referrer"
                onError={() => setImgBroken(true)}
                className="h-full w-full object-contain p-1"
              />
            </button>
          )}
          <div className="min-w-0">
            <Link to="/parts" className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-teal-700 mb-2">
              <ArrowLeft className="h-3.5 w-3.5" /> Parts Catalog
            </Link>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold font-mono">{part.code}</h1>
              {part.is_composite && (
                <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 dark:bg-indigo-950 px-2.5 py-0.5 text-xs font-medium text-indigo-700 dark:text-indigo-300">
                  <Layers className="h-3 w-3" /> Composite
                </span>
              )}
              {part.is_low_stock && (
                <span className="rounded-full bg-amber-100 dark:bg-amber-950 px-2.5 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300">
                  Low Stock
                </span>
              )}
            </div>
            <p className="text-base text-slate-700 dark:text-slate-300 mt-0.5">{part.name}</p>
            <div className="flex flex-wrap items-center gap-2 mt-2 text-xs text-slate-500">
              <span>{part.category_path || "Uncategorized"}</span>
              {part.tags?.map((t) => (
                <span key={t} className="rounded bg-slate-200 dark:bg-slate-800 px-1.5 py-0.5 font-mono">
                  #{t}
                </span>
              ))}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setStockModal({ open: true, mode: "receive" })}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-teal-600"
          >
            <ArrowDownToLine className="h-4 w-4" /> Stock Action
          </button>
          {bom.length > 0 && (
            <button
              onClick={() => setBuildOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-teal-700 text-teal-800 dark:text-teal-300 px-3.5 py-2 text-sm font-medium hover:bg-teal-50 dark:hover:bg-teal-950"
            >
              <Hammer className="h-4 w-4" /> Build
            </button>
          )}
          <button
            onClick={handleDelete}
            className="rounded-lg border border-red-300 dark:border-red-900 p-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
            title="Delete part"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-300 bg-red-50 dark:bg-red-950/40 px-4 py-2.5 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Summary metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Metric label="Direct Stock" value={`${formatQty(part.direct_stock)} ${part.unit}`} />
        <Metric label="Replacement Stock" value={`${formatQty(part.replacement_stock)} ${part.unit}`} />
        <Metric label="Effective Available" value={`${formatQty(part.effective_stock)} ${part.unit}`} />
        <Metric label="Minimum Threshold" value={`${formatQty(part.min_stock)} ${part.unit}`} />
      </div>

      {/* Category Parameters */}
      {partParams.length > 0 && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-b border-slate-200 dark:border-slate-800">
            <h2 className="font-semibold text-sm flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-teal-700" /> Parameters
            </h2>
            <button
              type="button"
              disabled={savingParams}
              onClick={async () => {
                if (!part) return;
                setSavingParams(true);
                setError("");
                try {
                  const payload: Record<string, unknown> = {};
                  for (const ep of partParams) {
                    if (ep.is_orphaned) continue;
                    const raw = (paramDraft[ep.key] ?? "").trim();
                    if (raw === "") {
                      if (ep.value_id) payload[ep.key] = null;
                    } else if (ep.data_type === "number") {
                      payload[ep.key] = Number(raw);
                    } else if (ep.data_type === "boolean") {
                      payload[ep.key] = raw === "true";
                    } else {
                      payload[ep.key] = raw;
                    }
                  }
                  await api.setPartParameters(part.id, payload, false);
                  load();
                } catch (err) {
                  setError(err instanceof Error ? err.message : String(err));
                } finally {
                  setSavingParams(false);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-600 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" /> {savingParams ? "Saving..." : "Save Parameters"}
            </button>
          </div>
          <div className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {partParams.map((ep) => (
              <div key={ep.parameter_id} className="space-y-1">
                <label className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">
                  <span>{ep.name}</span>
                  {ep.unit && <span className="font-mono text-[10px] text-slate-400">({ep.unit})</span>}
                  {ep.is_required && <span className="text-amber-600">*</span>}
                  {ep.is_inherited && (
                    <span className="rounded bg-slate-100 dark:bg-slate-800 px-1 py-0.5 text-[10px] font-normal">
                      inherited
                    </span>
                  )}
                  {ep.is_orphaned && (
                    <span className="rounded bg-amber-100 dark:bg-amber-950 px-1 py-0.5 text-[10px] font-normal text-amber-700 dark:text-amber-300">
                      preserved from {ep.defined_on_category_name}
                    </span>
                  )}
                </label>
                {ep.is_orphaned ? (
                  <div className="rounded-lg border border-dashed border-amber-300 dark:border-amber-800 px-3 py-2 text-sm font-mono text-slate-600 dark:text-slate-400">
                    {ep.value_text ?? "—"}
                  </div>
                ) : ep.data_type === "enum" ? (
                  <select
                    value={paramDraft[ep.key] ?? ""}
                    onChange={(e) => setParamDraft((d) => ({ ...d, [ep.key]: e.target.value }))}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-sm"
                  >
                    <option value="">(unset)</option>
                    {ep.choices.map((ch) => (
                      <option key={ch} value={ch}>
                        {ch}
                      </option>
                    ))}
                  </select>
                ) : ep.data_type === "boolean" ? (
                  <select
                    value={paramDraft[ep.key] ?? ""}
                    onChange={(e) => setParamDraft((d) => ({ ...d, [ep.key]: e.target.value }))}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-sm"
                  >
                    <option value="">(unset)</option>
                    <option value="true">true</option>
                    <option value="false">false</option>
                  </select>
                ) : (
                  <input
                    type={ep.data_type === "number" ? "number" : "text"}
                    step="any"
                    value={paramDraft[ep.key] ?? ""}
                    onChange={(e) => setParamDraft((d) => ({ ...d, [ep.key]: e.target.value }))}
                    placeholder={ep.default_value ? `e.g. ${ep.default_value}` : ""}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-sm font-mono"
                  />
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Stock by location */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 font-semibold text-sm">
            Stock by Location
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {part.locations.length === 0 ? (
              <div className="px-5 py-6 text-sm text-slate-500">Not currently in stock at any location.</div>
            ) : (
              part.locations.map((l) => (
                <div key={l.location_id} className="flex items-center justify-between px-5 py-3">
                  <div>
                    <div className="font-mono text-sm font-semibold">{l.location_code}</div>
                    <div className="text-xs text-slate-500">{l.full_path}</div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono font-semibold text-sm">
                      {formatQty(l.quantity)} {part.unit}
                    </span>
                    <button
                      onClick={() => setStockModal({ open: true, locId: l.location_id, mode: "move" })}
                      className="text-xs text-teal-700 dark:text-teal-400 hover:underline"
                    >
                      Move
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Replacements */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 font-semibold text-sm flex items-center gap-2">
            <Repeat className="h-4 w-4 text-teal-700" /> Replacements & Substitutes
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {replacements.length === 0 ? (
              <div className="px-5 py-4 text-sm text-slate-500">No replacement rules defined.</div>
            ) : (
              replacements.map((r) => (
                <div key={`${r.rule_id}-${r.replacement_part_id}`} className="flex items-center justify-between px-5 py-3 gap-2">
                  <div className="min-w-0">
                    <Link to={`/parts/${r.replacement_part_id}`} className="font-mono text-sm font-semibold text-teal-800 dark:text-teal-300 hover:underline">
                      {r.replacement_code}
                    </Link>
                    <span className="ml-2 text-[10px] rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5">
                      {r.bidirectional ? "bidirectional" : "one-way"}
                    </span>
                    <div className="text-xs text-slate-500 truncate">{r.notes || r.replacement_name}</div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono text-xs font-semibold">
                      {formatQty(r.replacement_stock)} {r.replacement_unit}
                    </span>
                    <button
                      onClick={async () => {
                        await api.deleteReplacement(r.rule_id);
                        load();
                      }}
                      className="text-slate-400 hover:text-red-600"
                      title="Remove rule"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
          <form onSubmit={addReplacement} className="border-t border-slate-200 dark:border-slate-800 p-4 space-y-2 bg-slate-50/50 dark:bg-slate-950/30">
            <div className="flex gap-2">
              <select
                value={newReplPart}
                onChange={(e) => setNewReplPart(e.target.value)}
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
              >
                <option value="">Add substitute part...</option>
                {allParts
                  .filter((p) => p.id !== part.id)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.name}
                    </option>
                  ))}
              </select>
              <button type="submit" disabled={!newReplPart} className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50">
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={newReplBidi} onChange={(e) => setNewReplBidi(e.target.checked)} />
                Bidirectional
              </label>
              <input
                value={newReplNotes}
                onChange={(e) => setNewReplNotes(e.target.value)}
                placeholder="Notes (optional)"
                className="flex-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
              />
            </div>
          </form>
        </section>
      </div>

      {/* BOM & Buildability */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-b border-slate-200 dark:border-slate-800">
          <h2 className="font-semibold text-sm flex items-center gap-2">
            <Layers className="h-4 w-4 text-indigo-600" /> Bill of Materials (BOM)
          </h2>
          {buildReady && (
            <div className="flex items-center gap-3 text-xs">
              {buildReady.can_build ? (
                <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Max buildable: {formatQty(buildReady.max_buildable_direct)} direct / {formatQty(buildReady.max_buildable_with_replacements)} w/ replacements
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium">
                  <AlertTriangle className="h-3.5 w-3.5" /> Insufficient stock to build 1
                </span>
              )}
            </div>
          )}
        </div>
        {bom.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500">
                <tr>
                  <th className="text-left px-5 py-2 font-medium">Component</th>
                  <th className="text-left px-4 py-2 font-medium">Refs</th>
                  <th className="text-right px-4 py-2 font-medium">Qty / Unit</th>
                  <th className="text-right px-4 py-2 font-medium">On Hand (Eff.)</th>
                  <th className="text-right px-5 py-2 font-medium"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {bom.map((item) => (
                  <tr key={item.id}>
                    <td className="px-5 py-2.5">
                      <Link to={`/parts/${item.component_part_id}`} className="font-mono text-xs font-semibold hover:underline">
                        {item.component_code}
                      </Link>
                      <div className="text-xs text-slate-500">{item.component_name}</div>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-500">{item.reference_designators || "—"}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold">
                      {formatQty(item.quantity)} {item.component_unit}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-xs">
                      {formatQty(item.direct_stock)}
                      {item.effective_stock > item.direct_stock && (
                        <span className="text-teal-700 dark:text-teal-400"> ({formatQty(item.effective_stock)})</span>
                      )}
                    </td>
                    <td className="px-5 py-2.5 text-right">
                      <button
                        onClick={async () => {
                          await api.deleteBomItem(item.id);
                          load();
                        }}
                        className="text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <form onSubmit={addBomLine} className="border-t border-slate-200 dark:border-slate-800 p-4 flex flex-wrap gap-2 bg-slate-50/50 dark:bg-slate-950/30">
          <select
            value={newBomPart}
            onChange={(e) => setNewBomPart(e.target.value)}
            className="flex-1 min-w-[200px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
          >
            <option value="">Add component to BOM...</option>
            {allParts
              .filter((p) => p.id !== part.id)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.name}
                </option>
              ))}
          </select>
          <input
            type="number"
            min="0.0001"
            step="any"
            value={newBomQty}
            onChange={(e) => setNewBomQty(e.target.value)}
            className="w-24 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono"
            placeholder="Qty"
          />
          <button type="submit" disabled={!newBomPart} className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50">
            <Plus className="h-3.5 w-3.5" /> Add BOM Item
          </button>
        </form>
      </section>

      {usedIn.length > 0 && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h2 className="font-semibold text-sm mb-3">Used In Assemblies</h2>
          <div className="flex flex-wrap gap-2">
            {usedIn.map((u) => (
              <Link
                key={u.id}
                to={`/parts/${u.parent_part_id}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <span className="font-mono font-semibold">{u.parent_code}</span>
                <span className="text-slate-500">({formatQty(u.quantity)}×)</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Supplier & External Links */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 font-semibold text-sm">
          Suppliers & External Links
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {links.length === 0 ? (
            <div className="px-5 py-4 text-sm text-slate-500">No links attached yet.</div>
          ) : (
            links.map((lnk) => (
              <div key={lnk.id} className="flex items-center justify-between px-5 py-3 gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase font-medium">
                      {lnk.link_type}
                    </span>
                    <a
                      href={lnk.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-sm font-medium text-teal-700 dark:text-teal-400 hover:underline inline-flex items-center gap-1 truncate"
                    >
                      {lnk.title || lnk.url} <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {lnk.suppliers?.name ? `${lnk.suppliers.name} · ` : ""}
                    {lnk.supplier_sku ? `SKU: ${lnk.supplier_sku} · ` : ""}
                    {lnk.unit_price !== null ? `${lnk.currency} ${Number(lnk.unit_price).toFixed(2)}` : ""}
                  </div>
                </div>
                <button
                  onClick={async () => {
                    await api.deletePartLink(lnk.id);
                    load();
                  }}
                  className="text-slate-400 hover:text-red-600 shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
        <form onSubmit={addLink} className="border-t border-slate-200 dark:border-slate-800 p-4 grid grid-cols-1 sm:grid-cols-6 gap-2 bg-slate-50/50 dark:bg-slate-950/30">
          <select value={newLinkType} onChange={(e) => setNewLinkType(e.target.value)} className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs">
            <option value="supplier">Supplier</option>
            <option value="image">Image</option>
            <option value="datasheet">Datasheet</option>
            <option value="product_page">Product Page</option>
            <option value="documentation">Docs</option>
            <option value="external">External</option>
          </select>
          <input value={newLinkTitle} onChange={(e) => setNewLinkTitle(e.target.value)} placeholder="Title" className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs" />
          <input value={newLinkUrl} onChange={(e) => setNewLinkUrl(e.target.value)} placeholder="https://..." required className="sm:col-span-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs" />
          <select value={newLinkSupplier} onChange={(e) => setNewLinkSupplier(e.target.value)} className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs">
            <option value="">No supplier</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
          <div className="flex gap-1">
            <input value={newLinkPrice} onChange={(e) => setNewLinkPrice(e.target.value)} placeholder="Price" type="number" step="0.01" className="w-20 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs font-mono" />
            <button type="submit" className="rounded bg-teal-700 px-3 py-1.5 text-xs font-medium text-white">Add</button>
          </div>
        </form>
      </section>

      {/* History */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 font-semibold text-sm">
          Movement History
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {movements.map((m) => (
            <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5">
              <div className="flex items-center gap-2">
                <span className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 font-medium">{m.movement_type}</span>
                <span className="text-slate-600 dark:text-slate-400">
                  {m.from_location_code && m.to_location_code
                    ? `${m.from_location_code} → ${m.to_location_code}`
                    : m.to_location_code || m.from_location_code || "—"}
                </span>
                <span className="text-slate-500">{m.reason}</span>
              </div>
              <div className="flex items-center gap-3 font-mono">
                <span className={Number(m.quantity) >= 0 ? "text-emerald-600 dark:text-emerald-400 font-semibold" : "text-rose-600 dark:text-rose-400 font-semibold"}>
                  {Number(m.quantity) > 0 && m.movement_type !== "move" ? `+${formatQty(m.quantity)}` : formatQty(m.quantity)}
                </span>
                <span className="text-slate-400">{new Date(m.created_at).toLocaleString()}</span>
              </div>
            </div>
          ))}
        </div>
      </section>

      <StockActionModal
        open={stockModal.open}
        onClose={() => setStockModal({ open: false })}
        onSuccess={load}
        parts={allParts}
        locations={locations}
        defaultPartId={part.id}
        defaultLocationId={stockModal.locId}
        defaultMode={stockModal.mode || "receive"}
      />
      <BuildModal
        open={buildOpen}
        onClose={() => setBuildOpen(false)}
        onSuccess={load}
        composites={[part]}
        locations={locations}
        defaultPartId={part.id}
      />
      <Modal
        open={imgOpen && !!heroImg}
        title={`${part.code} — ${part.name}`}
        onClose={() => setImgOpen(false)}
        maxWidth="max-w-3xl"
      >
        {heroImg && (
          <div className="flex flex-col items-center gap-3">
            <img
              src={heroImg}
              alt={part.name}
              referrerPolicy="no-referrer"
              className="max-h-[70vh] w-auto rounded-lg object-contain bg-slate-50 dark:bg-slate-950"
            />
            <a href={heroImg} target="_blank" rel="noreferrer" className="text-xs text-teal-700 dark:text-teal-400 hover:underline truncate max-w-full">
              {heroImg}
            </a>
          </div>
        )}
      </Modal>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
      <div className="text-[11px] font-medium text-slate-500">{label}</div>
      <div className="text-lg font-bold font-mono mt-0.5">{value}</div>
    </div>
  );
}
