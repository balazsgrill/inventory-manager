import { useEffect, useState, useCallback } from "react";
import { Link } from "react-router-dom";
import {
  Package,
  AlertTriangle,
  Layers,
  Truck,
  ArrowDownToLine,
  Hammer,
  ArrowRight,
  RefreshCw,
} from "lucide-react";
import { api, LocationTree, PartSummary, StockMovementDetail, SupplyOrder, formatQty } from "../lib/postgrest";
import { StockActionModal } from "../components/StockActionModal";
import { BuildModal } from "../components/BuildModal";

export function DashboardPage() {
  const [parts, setParts] = useState<PartSummary[]>([]);
  const [locations, setLocations] = useState<LocationTree[]>([]);
  const [movements, setMovements] = useState<StockMovementDetail[]>([]);
  const [orders, setOrders] = useState<SupplyOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [stockModal, setStockModal] = useState<{ open: boolean; partId?: string }>({ open: false });
  const [buildModal, setBuildModal] = useState<{ open: boolean; partId?: string }>({ open: false });

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [p, l, m, o] = await Promise.all([
        api.getParts(),
        api.getLocations(),
        api.getMovements({ limit: "8" }),
        api.getSupplyOrders(),
      ]);
      setParts(p);
      setLocations(l);
      setMovements(m);
      setOrders(o);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const lowStock = parts.filter((p) => p.is_low_stock);
  const composites = parts.filter((p) => p.is_composite);
  const openOrders = orders.filter((o) => ["draft", "ordered", "partially_received"].includes(o.status));
  const totalUnits = parts.reduce((sum, p) => sum + Number(p.direct_stock || 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Dashboard</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Overview of parts, composite assemblies, low-stock alerts, and recent activity.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setStockModal({ open: true })}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-teal-600"
          >
            <ArrowDownToLine className="h-4 w-4" /> Receive Stock
          </button>
          <button
            onClick={() => setBuildModal({ open: true })}
            disabled={composites.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <Hammer className="h-4 w-4" /> Build Assembly
          </button>
          <button
            onClick={load}
            className="rounded-lg border border-slate-300 dark:border-slate-700 p-2 hover:bg-slate-100 dark:hover:bg-slate-800"
            title="Refresh"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-300 bg-red-50 dark:bg-red-950/40 dark:border-red-900 p-4 text-sm text-red-700 dark:text-red-300">
          Could not load data from PostgREST: {error}. Check <Link to="/settings" className="underline">Settings</Link>.
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard icon={Package} label="Total Parts" value={parts.length} sub={`${formatQty(totalUnits)} units on hand`} color="teal" />
        <KpiCard icon={AlertTriangle} label="Low Stock" value={lowStock.length} sub="Below minimum threshold" color={lowStock.length ? "amber" : "emerald"} />
        <KpiCard icon={Layers} label="Composite Parts" value={composites.length} sub="BOM-controlled assemblies" color="indigo" />
        <KpiCard icon={Truck} label="Open Orders" value={openOrders.length} sub="Awaiting delivery/receipt" color="sky" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Low Stock Alerts */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h2 className="font-semibold text-sm flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600" /> Low-Stock Alerts
            </h2>
            <Link to="/parts?low=1" className="text-xs text-teal-700 dark:text-teal-400 hover:underline flex items-center gap-1">
              View all <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {lowStock.length === 0 ? (
              <div className="px-5 py-8 text-center text-sm text-slate-500">All parts are above minimum stock.</div>
            ) : (
              lowStock.slice(0, 6).map((p) => (
                <div key={p.id} className="flex items-center justify-between px-5 py-3 gap-3">
                  <div className="min-w-0">
                    <Link to={`/parts/${p.id}`} className="font-mono text-sm font-semibold hover:text-teal-700 dark:hover:text-teal-400">
                      {p.code}
                    </Link>
                    <div className="text-xs text-slate-500 truncate">{p.name}</div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right">
                      <div className="font-mono text-sm font-semibold text-amber-600 dark:text-amber-400">
                        {formatQty(p.direct_stock)} / {formatQty(p.min_stock)} {p.unit}
                      </div>
                      {p.replacement_stock > 0 && (
                        <div className="text-[11px] text-slate-500">+{formatQty(p.replacement_stock)} repl.</div>
                      )}
                    </div>
                    <button
                      onClick={() => setStockModal({ open: true, partId: p.id })}
                      className="rounded-md border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      Receive
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Composite Assemblies */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h2 className="font-semibold text-sm flex items-center gap-2">
              <Layers className="h-4 w-4 text-indigo-600" /> Composite Assemblies
            </h2>
            <Link to="/parts?composite=1" className="text-xs text-teal-700 dark:text-teal-400 hover:underline flex items-center gap-1">
              View all <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {composites.length === 0 ? (
              <div className="px-5 py-8 text-center text-sm text-slate-500">No composite parts yet.</div>
            ) : (
              composites.map((p) => (
                <div key={p.id} className="flex items-center justify-between px-5 py-3 gap-3">
                  <div className="min-w-0">
                    <Link to={`/parts/${p.id}`} className="font-mono text-sm font-semibold hover:text-teal-700 dark:hover:text-teal-400">
                      {p.code}
                    </Link>
                    <div className="text-xs text-slate-500 truncate">
                      {p.name} · {p.bom_item_count} BOM items
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono text-sm font-semibold">
                      {formatQty(p.direct_stock)} {p.unit}
                    </span>
                    <button
                      onClick={() => setBuildModal({ open: true, partId: p.id })}
                      className="rounded-md bg-teal-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-teal-600"
                    >
                      Build
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Recent Movements */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="font-semibold text-sm">Recent Stock Activity</h2>
          <Link to="/activity" className="text-xs text-teal-700 dark:text-teal-400 hover:underline flex items-center gap-1">
            Full log <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500">
              <tr>
                <th className="text-left px-5 py-2.5 font-medium">Type</th>
                <th className="text-left px-4 py-2.5 font-medium">Part</th>
                <th className="text-left px-4 py-2.5 font-medium">Location</th>
                <th className="text-right px-4 py-2.5 font-medium">Qty</th>
                <th className="text-left px-4 py-2.5 font-medium">Reason</th>
                <th className="text-right px-5 py-2.5 font-medium">Actor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {movements.map((m) => (
                <tr key={m.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-5 py-2.5">
                    <span className="inline-flex rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-medium">
                      {m.movement_type}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs">{m.part_code}</td>
                  <td className="px-4 py-2.5 text-xs text-slate-600 dark:text-slate-400">
                    {m.from_location_code && m.to_location_code
                      ? `${m.from_location_code} → ${m.to_location_code}`
                      : m.to_location_code || m.from_location_code || "—"}
                  </td>
                  <td
                    className={`px-4 py-2.5 text-right font-mono text-xs font-semibold ${
                      Number(m.quantity) >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                    }`}
                  >
                    {Number(m.quantity) > 0 && m.movement_type !== "move" ? `+${formatQty(m.quantity)}` : formatQty(m.quantity)}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-500 max-w-xs truncate">{m.reason || "—"}</td>
                  <td className="px-5 py-2.5 text-right text-xs text-slate-500">{m.performed_by}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <StockActionModal
        open={stockModal.open}
        onClose={() => setStockModal({ open: false })}
        onSuccess={load}
        parts={parts}
        locations={locations}
        defaultPartId={stockModal.partId}
        defaultMode="receive"
      />
      <BuildModal
        open={buildModal.open}
        onClose={() => setBuildModal({ open: false })}
        onSuccess={load}
        composites={composites}
        locations={locations}
        defaultPartId={buildModal.partId}
      />
    </div>
  );
}

function KpiCard({
  icon: Icon,
  label,
  value,
  sub,
  color,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: number;
  sub: string;
  color: "teal" | "amber" | "emerald" | "indigo" | "sky";
}) {
  const badge: Record<string, string> = {
    teal: "bg-teal-100 text-teal-700 dark:bg-teal-950 dark:text-teal-300",
    amber: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
    emerald: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
    indigo: "bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300",
    sky: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
  };
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-medium text-slate-500">{label}</span>
        <span className={`rounded-lg p-1.5 ${badge[color]}`}>
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <div className="text-2xl font-bold font-mono">{value}</div>
      <div className="text-xs text-slate-500 mt-0.5">{sub}</div>
    </div>
  );
}
