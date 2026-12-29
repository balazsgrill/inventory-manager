import { useEffect, useState } from "react";
import { api, StockMovementDetail, formatQty } from "../lib/postgrest";

const TYPES = ["", "receive", "consume", "adjust", "move", "build_consume", "build_produce", "order_receive"];

export function ActivityPage() {
  const [rows, setRows] = useState<StockMovementDetail[]>([]);
  const [typeFilter, setTypeFilter] = useState("");
  const [search, setSearch] = useState("");

  useEffect(() => {
    const params: Record<string, string | undefined> = { limit: "150" };
    if (typeFilter) params.movement_type = `eq.${typeFilter}`;
    api.getMovements(params).then(setRows).catch(console.error);
  }, [typeFilter]);

  const filtered = rows.filter((m) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      m.part_code.toLowerCase().includes(q) ||
      m.part_name.toLowerCase().includes(q) ||
      m.reason.toLowerCase().includes(q) ||
      m.performed_by.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Activity Log</h1>
        <p className="text-sm text-slate-500">Append-only audit trail of every stock change across humans and agents.</p>
      </div>

      <div className="flex flex-wrap gap-3">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter by part, reason, actor..."
          className="flex-1 min-w-[220px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
        />
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
        >
          {TYPES.map((t) => (
            <option key={t} value={t}>{t || "All types"}</option>
          ))}
        </select>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
            <tr>
              <th className="text-left px-4 py-2.5 font-medium">Time</th>
              <th className="text-left px-4 py-2.5 font-medium">Type</th>
              <th className="text-left px-4 py-2.5 font-medium">Part</th>
              <th className="text-left px-4 py-2.5 font-medium">Route</th>
              <th className="text-right px-4 py-2.5 font-medium">Qty</th>
              <th className="text-left px-4 py-2.5 font-medium">Reason</th>
              <th className="text-right px-4 py-2.5 font-medium">Actor</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {filtered.map((m) => (
              <tr key={m.id}>
                <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">{new Date(m.created_at).toLocaleString()}</td>
                <td className="px-4 py-2.5">
                  <span className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 font-medium">{m.movement_type}</span>
                </td>
                <td className="px-4 py-2.5 font-mono font-semibold">{m.part_code}</td>
                <td className="px-4 py-2.5 text-slate-500">
                  {m.from_location_code && m.to_location_code
                    ? `${m.from_location_code} → ${m.to_location_code}`
                    : m.to_location_code || m.from_location_code || "—"}
                </td>
                <td className={`px-4 py-2.5 text-right font-mono font-semibold ${Number(m.quantity) >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
                  {Number(m.quantity) > 0 && m.movement_type !== "move" ? `+${formatQty(m.quantity)}` : formatQty(m.quantity)}
                </td>
                <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">{m.reason || "—"}</td>
                <td className="px-4 py-2.5 text-right text-slate-500">{m.performed_by}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
