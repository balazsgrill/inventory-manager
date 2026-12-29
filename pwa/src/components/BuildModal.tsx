import { useEffect, useState, FormEvent } from "react";
import { AlertTriangle, CheckCircle2, RefreshCw } from "lucide-react";
import { api, BuildResult, LocationTree, PartSummary, formatQty } from "../lib/postgrest";
import { Modal } from "./Modal";

export function BuildModal({
  open,
  onClose,
  onSuccess,
  composites,
  locations,
  defaultPartId,
}: {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  composites: PartSummary[];
  locations: LocationTree[];
  defaultPartId?: string;
}) {
  const [partId, setPartId] = useState(defaultPartId || "");
  const [quantity, setQuantity] = useState("1");
  const [targetLocationId, setTargetLocationId] = useState("");
  const [allowReplacements, setAllowReplacements] = useState(true);
  const [notes, setNotes] = useState("");
  const [preview, setPreview] = useState<BuildResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      const pId = defaultPartId || composites[0]?.id || "";
      setPartId(pId);
      setQuantity("1");
      const chosen = composites.find((c) => c.id === pId);
      setTargetLocationId(chosen?.locations?.[0]?.location_id || locations[0]?.id || "");
      setAllowReplacements(true);
      setNotes("");
      setPreview(null);
      setError("");
    }
  }, [open, defaultPartId, composites, locations]);

  async function runPreview() {
    if (!partId || !targetLocationId) return;
    setError("");
    setBusy(true);
    try {
      const res = await api.buildCompositePart({
        p_composite_part_id: partId,
        p_quantity: Number(quantity) || 1,
        p_target_location_id: targetLocationId,
        p_allow_replacements: allowReplacements,
        p_dry_run: true,
      });
      setPreview(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setPreview(null);
    } finally {
      setBusy(false);
    }
  }

  async function handleCommit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await api.buildCompositePart({
        p_composite_part_id: partId,
        p_quantity: Number(quantity) || 1,
        p_target_location_id: targetLocationId,
        p_allow_replacements: allowReplacements,
        p_notes: notes,
        p_dry_run: false,
      });
      onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} title="Build Composite Part" onClose={onClose} maxWidth="max-w-2xl">
      <form onSubmit={handleCommit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Assembly</label>
            <select
              value={partId}
              onChange={(e) => {
                setPartId(e.target.value);
                setPreview(null);
              }}
              required
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              {composites.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Quantity</label>
            <input
              type="number"
              min="1"
              step="1"
              value={quantity}
              onChange={(e) => {
                setQuantity(e.target.value);
                setPreview(null);
              }}
              required
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Target Location</label>
            <select
              value={targetLocationId}
              onChange={(e) => setTargetLocationId(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.code} — {l.full_path}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end pb-2">
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={allowReplacements}
                onChange={(e) => {
                  setAllowReplacements(e.target.checked);
                  setPreview(null);
                }}
                className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              Allow registered replacements
            </label>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Build Notes</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. Bench build #3"
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <button
            type="button"
            onClick={runPreview}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-teal-700/40 bg-teal-50 dark:bg-teal-950/40 px-3 py-1.5 text-xs font-medium text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-950"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
            Preview Consumption Plan (Dry Run)
          </button>
        </div>

        {preview && (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 space-y-2">
            <div className="flex items-center gap-2 text-sm font-medium">
              {preview.can_build ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  <span className="text-emerald-700 dark:text-emerald-400">
                    Ready to build {formatQty(preview.quantity)} × {preview.composite_code}
                  </span>
                </>
              ) : (
                <>
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                  <span className="text-amber-700 dark:text-amber-400">Insufficient stock for build</span>
                </>
              )}
            </div>

            {preview.used_replacements.length > 0 && (
              <div className="rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                <strong>Replacements will be used:</strong>{" "}
                {preview.used_replacements
                  .map((r) => `${formatQty(r.quantity)}× ${r.replacement_code} (for ${r.original_code})`)
                  .join(", ")}
              </div>
            )}

            {preview.shortages && preview.shortages.length > 0 && (
              <div className="rounded-md bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                <strong>Shortages:</strong>{" "}
                {preview.shortages.map((s) => `${s.component_code} (short ${formatQty(s.shortage_qty)} ${s.unit})`).join(", ")}
              </div>
            )}

            <div className="max-h-40 overflow-y-auto text-xs divide-y divide-slate-200 dark:divide-slate-800">
              {preview.consumption_plan.map((item, idx) => (
                <div key={idx} className="flex justify-between py-1.5 gap-2">
                  <span>
                    <span className="font-mono font-medium">{item.consumed_part_code}</span>{" "}
                    {item.is_replacement && (
                      <span className="ml-1 rounded bg-amber-100 dark:bg-amber-900/60 px-1 py-0.5 text-[10px] text-amber-800 dark:text-amber-200">
                        repl for {item.bom_component_code}
                      </span>
                    )}
                    <span className="text-slate-500 ml-1">from {item.location_code}</span>
                  </span>
                  <span className="font-mono font-medium">
                    -{formatQty(item.quantity)} {item.unit}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-red-300 bg-red-50 dark:bg-red-950/40 dark:border-red-900 px-3 py-2 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || (preview !== null && !preview.can_build)}
            className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-600 disabled:opacity-50"
          >
            {busy ? "Building..." : "Commit Build"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
