import { useEffect, useState, useCallback, FormEvent } from "react";
import { Plus, PackageCheck, ExternalLink } from "lucide-react";
import { api, LocationTree, PartSummary, Supplier, SupplyOrder, SupplyOrderItem, formatQty } from "../lib/postgrest";
import { Modal } from "../components/Modal";

export function SuppliersOrdersPage() {
  const [tab, setTab] = useState<"orders" | "suppliers">("orders");
  const [orders, setOrders] = useState<SupplyOrder[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [parts, setParts] = useState<PartSummary[]>([]);
  const [locations, setLocations] = useState<LocationTree[]>([]);
  const [error, setError] = useState("");
  const [newOrderOpen, setNewOrderOpen] = useState(false);
  const [newSupOpen, setNewSupOpen] = useState(false);
  const [receiveTarget, setReceiveTarget] = useState<SupplyOrderItem | null>(null);

  const load = useCallback(async () => {
    try {
      const [o, s, p, l] = await Promise.all([
        api.getSupplyOrders(),
        api.getSuppliers(),
        api.getParts(),
        api.getLocations(),
      ]);
      setOrders(o);
      setSuppliers(s);
      setParts(p);
      setLocations(l);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const statusBadge: Record<string, string> = {
    draft: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
    ordered: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
    partially_received: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
    received: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
    cancelled: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300",
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Suppliers & Orders</h1>
          <p className="text-sm text-slate-500">Optional purchase tracking with one-click receiving directly into stock.</p>
        </div>
        <button
          onClick={() => (tab === "orders" ? setNewOrderOpen(true) : setNewSupOpen(true))}
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-teal-600"
        >
          <Plus className="h-4 w-4" /> {tab === "orders" ? "New Order" : "New Supplier"}
        </button>
      </div>

      <div className="flex gap-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 p-1 w-fit">
        <button onClick={() => setTab("orders")} className={`px-4 py-1.5 rounded-md text-xs font-medium ${tab === "orders" ? "bg-white dark:bg-slate-950 shadow-xs" : "text-slate-600 dark:text-slate-400"}`}>
          Supply Orders ({orders.length})
        </button>
        <button onClick={() => setTab("suppliers")} className={`px-4 py-1.5 rounded-md text-xs font-medium ${tab === "suppliers" ? "bg-white dark:bg-slate-950 shadow-xs" : "text-slate-600 dark:text-slate-400"}`}>
          Suppliers ({suppliers.length})
        </button>
      </div>

      {error && <div className="rounded-lg bg-red-50 dark:bg-red-950/40 p-3 text-sm text-red-700 dark:text-red-300">{error}</div>}

      {tab === "orders" ? (
        <div className="space-y-4">
          {orders.map((o) => (
            <div key={o.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-sm">{o.order_number}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${statusBadge[o.status]}`}>{o.status}</span>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {o.suppliers?.name || "No supplier"}
                    {o.order_date ? ` · Ordered ${o.order_date}` : ""}
                    {o.expected_date ? ` · ETA ${o.expected_date}` : ""}
                    {o.total_cost !== null ? ` · ${o.currency} ${Number(o.total_cost).toFixed(2)}` : ""}
                  </div>
                </div>
                {o.notes && <span className="text-xs text-slate-500">{o.notes}</span>}
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {(o.supply_order_items || []).map((item) => {
                  const remaining = Math.max(0, Number(item.quantity_ordered) - Number(item.quantity_received));
                  return (
                    <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 text-sm">
                      <div>
                        <span className="font-mono font-semibold text-xs">{item.parts?.code}</span>
                        <span className="text-xs text-slate-500 ml-2">{item.parts?.name}</span>
                        {item.locations && (
                          <span className="text-xs text-slate-400 ml-2">→ {item.locations.code}</span>
                        )}
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-xs">
                          {formatQty(item.quantity_received)} / {formatQty(item.quantity_ordered)} {item.parts?.unit}
                        </span>
                        {remaining > 0 && o.status !== "cancelled" && (
                          <button
                            onClick={() => setReceiveTarget(item)}
                            className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-teal-600"
                          >
                            <PackageCheck className="h-3.5 w-3.5" /> Receive
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {suppliers.map((s) => (
            <div key={s.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-sm">{s.name}</span>
                <span className="font-mono text-[11px] rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5">{s.code}</span>
              </div>
              {s.website_url && (
                <a href={s.website_url} target="_blank" rel="noreferrer" className="text-xs text-teal-700 dark:text-teal-400 hover:underline inline-flex items-center gap-1">
                  {s.website_url} <ExternalLink className="h-3 w-3" />
                </a>
              )}
              {s.contact_email && <div className="text-xs text-slate-500">{s.contact_email}</div>}
              {s.notes && <div className="text-xs text-slate-500 pt-1">{s.notes}</div>}
            </div>
          ))}
        </div>
      )}

      <ReceiveItemModal item={receiveTarget} locations={locations} onClose={() => setReceiveTarget(null)} onDone={load} />
      <NewOrderModal open={newOrderOpen} onClose={() => setNewOrderOpen(false)} suppliers={suppliers} parts={parts} locations={locations} onDone={load} />
      <NewSupplierModal open={newSupOpen} onClose={() => setNewSupOpen(false)} onDone={load} />
    </div>
  );
}

function ReceiveItemModal({
  item,
  locations,
  onClose,
  onDone,
}: {
  item: SupplyOrderItem | null;
  locations: LocationTree[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [qty, setQty] = useState("");
  const [locId, setLocId] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (item) {
      setQty(String(Math.max(0, Number(item.quantity_ordered) - Number(item.quantity_received))));
      setLocId(item.target_location_id || locations[0]?.id || "");
      setError("");
    }
  }, [item, locations]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!item) return;
    try {
      await api.receiveSupplyOrderItem({
        p_order_item_id: item.id,
        p_quantity: Number(qty),
        p_location_id: locId || null,
      });
      onDone();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <Modal open={!!item} title={`Receive ${item?.parts?.code || ""}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Quantity Received</label>
          <input type="number" step="any" min="0.0001" value={qty} onChange={(e) => setQty(e.target.value)} required className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Destination Location</label>
          <select value={locId} onChange={(e) => setLocId(e.target.value)} required className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
            {locations.map((l) => (
              <option key={l.id} value={l.id}>{l.code} — {l.full_path}</option>
            ))}
          </select>
        </div>
        {error && <div className="rounded bg-red-50 dark:bg-red-950/40 p-2 text-xs text-red-700">{error}</div>}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm">Cancel</button>
          <button type="submit" className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white">Receive Into Stock</button>
        </div>
      </form>
    </Modal>
  );
}

function NewOrderModal({
  open,
  onClose,
  suppliers,
  parts,
  locations,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  suppliers: Supplier[];
  parts: PartSummary[];
  locations: LocationTree[];
  onDone: () => void;
}) {
  const [orderNumber, setOrderNumber] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [partId, setPartId] = useState("");
  const [qty, setQty] = useState("10");
  const [locId, setLocId] = useState("");
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    try {
      const [order] = await api.createSupplyOrder({
        order_number: orderNumber.trim(),
        supplier_id: supplierId || null,
        status: "ordered",
        order_date: new Date().toISOString().slice(0, 10),
      });
      await api.createSupplyOrderItems([
        {
          order_id: order.id,
          part_id: partId,
          quantity_ordered: Number(qty),
          target_location_id: locId || null,
        },
      ]);
      setOrderNumber("");
      onDone();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <Modal open={open} title="Create Supply Order" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <input value={orderNumber} onChange={(e) => setOrderNumber(e.target.value)} required placeholder="PO-2026-002" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
        <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
          <option value="">Select supplier (optional)</option>
          {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <div className="grid grid-cols-3 gap-2">
          <select value={partId} onChange={(e) => setPartId(e.target.value)} required className="col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
            <option value="">Part...</option>
            {parts.map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}
          </select>
          <input type="number" min="1" value={qty} onChange={(e) => setQty(e.target.value)} required className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
        </div>
        <select value={locId} onChange={(e) => setLocId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
          <option value="">Default receiving location...</option>
          {locations.map((l) => <option key={l.id} value={l.id}>{l.code} — {l.full_path}</option>)}
        </select>
        {error && <div className="rounded bg-red-50 dark:bg-red-950/40 p-2 text-xs text-red-700">{error}</div>}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm">Cancel</button>
          <button type="submit" className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white">Create Order</button>
        </div>
      </form>
    </Modal>
  );
}

function NewSupplierModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [email, setEmail] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    await api.createSupplier({ code: code.trim().toUpperCase(), name: name.trim(), website_url: url.trim(), contact_email: email.trim() });
    setCode("");
    setName("");
    setUrl("");
    setEmail("");
    onDone();
    onClose();
  }

  return (
    <Modal open={open} title="Add Supplier" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <input value={code} onChange={(e) => setCode(e.target.value)} required placeholder="Code (e.g. FARNELL)" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
        <input value={name} onChange={(e) => setName(e.target.value)} required placeholder="Supplier name" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
        <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://..." className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
        <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="orders@example.com" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm">Cancel</button>
          <button type="submit" className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white">Save Supplier</button>
        </div>
      </form>
    </Modal>
  );
}
