import { useEffect, useState, FormEvent } from "react";
import { api, LocationTree, PartSummary, formatQty } from "../lib/postgrest";
import { Modal } from "./Modal";

type Mode = "receive" | "consume" | "adjust" | "move";

export function StockActionModal({
  open,
  onClose,
  onSuccess,
  parts,
  locations,
  defaultPartId,
  defaultLocationId,
  defaultMode = "receive",
}: {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  parts: PartSummary[];
  locations: LocationTree[];
  defaultPartId?: string;
  defaultLocationId?: string;
  defaultMode?: Mode;
}) {
  const [mode, setMode] = useState<Mode>(defaultMode);
  const [partId, setPartId] = useState(defaultPartId || "");
  const [locationId, setLocationId] = useState(defaultLocationId || "");
  const [toLocationId, setToLocationId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setMode(defaultMode);
      setPartId(defaultPartId || parts[0]?.id || "");
      setLocationId(defaultLocationId || locations[0]?.id || "");
      setToLocationId(locations.find((l) => l.id !== (defaultLocationId || locations[0]?.id))?.id || "");
      setQuantity("1");
      setReason("");
      setError("");
    }
  }, [open, defaultMode, defaultPartId, defaultLocationId, parts, locations]);

  const selectedPart = parts.find((p) => p.id === partId);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    const num = Number(quantity);
    if (Number.isNaN(num) || (mode !== "adjust" && num <= 0) || (mode === "adjust" && num < 0)) {
      setError(mode === "adjust" ? "Quantity must be >= 0" : "Quantity must be > 0");
      return;
    }
    setBusy(true);
    try {
      if (mode === "receive") {
        await api.adjustStock({
          p_part_id: partId,
          p_location_id: locationId,
          p_delta: num,
          p_movement_type: "receive",
          p_reason: reason || "Manual receive",
        });
      } else if (mode === "consume") {
        await api.adjustStock({
          p_part_id: partId,
          p_location_id: locationId,
          p_delta: -num,
          p_movement_type: "consume",
          p_reason: reason || "Manual consume",
        });
      } else if (mode === "adjust") {
        await api.adjustStock({
          p_part_id: partId,
          p_location_id: locationId,
          p_new_quantity: num,
          p_movement_type: "adjust",
          p_reason: reason || "Recount adjustment",
        });
      } else {
        await api.moveStock({
          p_part_id: partId,
          p_from_location_id: locationId,
          p_to_location_id: toLocationId,
          p_quantity: num,
          p_reason: reason || "Location transfer",
        });
      }
      onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} title="Stock Action" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-4 gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
          {(["receive", "consume", "adjust", "move"] as Mode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`rounded-md py-1.5 text-xs font-medium capitalize transition ${
                mode === m
                  ? "bg-white dark:bg-slate-950 text-teal-700 dark:text-teal-400 shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
            >
              {m}
            </button>
          ))}
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Part</label>
          <select
            value={partId}
            onChange={(e) => setPartId(e.target.value)}
            required
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
          >
            {parts.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} — {p.name} ({formatQty(p.direct_stock)} {p.unit})
              </option>
            ))}
          </select>
        </div>

        <div className={mode === "move" ? "grid grid-cols-1 sm:grid-cols-2 gap-3" : ""}>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              {mode === "move" ? "From Location" : "Location"}
            </label>
            <select
              value={locationId}
              onChange={(e) => setLocationId(e.target.value)}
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

          {mode === "move" && (
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">To Location</label>
              <select
                value={toLocationId}
                onChange={(e) => setToLocationId(e.target.value)}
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
          )}
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            {mode === "adjust" ? "New Exact Quantity" : "Quantity"}{" "}
            {selectedPart ? `(${selectedPart.unit})` : ""}
          </label>
          <input
            type="number"
            step="any"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            required
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Reason / Note</label>
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={mode === "receive" ? "e.g. Bought from DigiKey" : "Optional note"}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
          />
        </div>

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
            disabled={busy}
            className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-600 disabled:opacity-50"
          >
            {busy ? "Saving..." : mode === "move" ? "Transfer Stock" : "Apply Update"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
