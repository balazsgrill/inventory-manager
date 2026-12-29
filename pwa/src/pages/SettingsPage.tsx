import { useState, FormEvent } from "react";
import { CheckCircle2, AlertCircle, Wifi, WifiOff } from "lucide-react";
import { api, getApiConfig, setApiConfig } from "../lib/postgrest";
import { useTheme } from "../lib/theme";

export function SettingsPage() {
  const initial = getApiConfig();
  const [url, setUrl] = useState(initial.url);
  const [schema, setSchema] = useState(initial.schema);
  const [token, setToken] = useState(initial.token);
  const [status, setStatus] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);
  const { theme, toggleTheme } = useTheme();
  const online = typeof navigator !== "undefined" ? navigator.onLine : true;

  async function saveAndTest(e: FormEvent) {
    e.preventDefault();
    setApiConfig(url, token, schema);
    try {
      await api.testConnection(url, token, schema);
      setStatus({
        kind: "ok",
        msg: `Connected to PostgREST at ${url}${schema.trim() ? ` (profile: ${schema.trim()})` : ""}`,
      });
    } catch (err) {
      setStatus({ kind: "err", msg: err instanceof Error ? err.message : String(err) });
    }
  }

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
        <p className="text-sm text-slate-500">Configure your PostgREST endpoint, optional JWT auth, and PWA preferences.</p>
      </div>

      <form onSubmit={saveAndTest} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">PostgREST Base URL</label>
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="/api or http://localhost:3000"
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
          />
          <p className="text-xs text-slate-500 mt-1">Default <code>/api</code> uses the built-in nginx / Vite proxy to PostgREST.</p>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">PostgREST Schema / Profile (optional)</label>
          <input
            value={schema}
            onChange={(e) => setSchema(e.target.value)}
            placeholder="inventory (leave empty if single-schema)"
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
          />
          <p className="text-xs text-slate-500 mt-1">
            Required when sharing a multi-schema PostgREST instance (sends <code>Accept-Profile</code> / <code>Content-Profile</code> headers).
          </p>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Bearer JWT Token (optional)</label>
          <input
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="Leave empty for anonymous local mode"
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
          />
        </div>

        {status && (
          <div
            className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs ${
              status.kind === "ok"
                ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300"
                : "bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300"
            }`}
          >
            {status.kind === "ok" ? <CheckCircle2 className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
            {status.msg}
          </div>
        )}

        <button type="submit" className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-600">
          Save & Test Connection
        </button>
      </form>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 text-sm">
        <div className="flex items-center justify-between">
          <span>Network status</span>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium">
            {online ? <Wifi className="h-4 w-4 text-emerald-600" /> : <WifiOff className="h-4 w-4 text-amber-600" />}
            {online ? "Online" : "Offline (cached reads active)"}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span>Service Worker</span>
          <span className="text-xs text-slate-500">
            {"serviceWorker" in navigator ? "Supported (autoUpdate)" : "Unavailable"}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span>Theme</span>
          <button
            onClick={toggleTheme}
            className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1 text-xs font-medium capitalize"
          >
            {theme} (switch)
          </button>
        </div>
      </div>
    </div>
  );
}
