import { useEffect, useState, useCallback, FormEvent } from "react";
import { FolderTree, Plus, Trash2 } from "lucide-react";
import { api, CategoryTree } from "../lib/postgrest";
import { Modal } from "../components/Modal";

export function CategoriesPage() {
  const [categories, setCategories] = useState<CategoryTree[]>([]);
  const [open, setOpen] = useState(false);
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setCategories(await api.getCategories());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await api.createCategory({
        slug: (slug || name).toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""),
        name: name.trim(),
        parent_id: parentId || null,
        description: description.trim(),
      });
      setSlug("");
      setName("");
      setParentId("");
      setDescription("");
      setOpen(false);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Categories</h1>
          <p className="text-sm text-slate-500">Organize parts in a clean hierarchical taxonomy.</p>
        </div>
        <button onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-teal-600">
          <Plus className="h-4 w-4" /> New Category
        </button>
      </div>

      {error && <div className="rounded-lg bg-red-50 dark:bg-red-950/40 p-3 text-sm text-red-700 dark:text-red-300">{error}</div>}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
        {categories.map((c) => (
          <div
            key={c.id}
            style={{ paddingLeft: `${20 + c.depth * 24}px` }}
            className="flex items-center justify-between pr-5 py-3 gap-3"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <FolderTree className="h-4 w-4 text-teal-700 shrink-0" />
                <span className="font-medium text-sm">{c.name}</span>
                <span className="font-mono text-xs text-slate-400">{c.slug}</span>
              </div>
              {c.description && <div className="text-xs text-slate-500 mt-0.5">{c.description}</div>}
            </div>
            <div className="flex items-center gap-4 shrink-0">
              <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 text-xs font-mono">
                {c.part_count} parts
              </span>
              <button
                onClick={async () => {
                  if (!confirm(`Delete category "${c.name}"?`)) return;
                  try {
                    await api.deleteCategory(c.id);
                    load();
                  } catch (err) {
                    setError(err instanceof Error ? err.message : String(err));
                  }
                }}
                className="text-slate-400 hover:text-red-600"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        ))}
      </div>

      <Modal open={open} title="Create Category" onClose={() => setOpen(false)}>
        <form onSubmit={submit} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Name *</label>
            <input value={name} onChange={(e) => setName(e.target.value)} required placeholder="e.g. Sensors" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Slug (optional)</label>
            <input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="auto-generated" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Parent Category</label>
            <select value={parentId} onChange={(e) => setParentId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              <option value="">(Top level)</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{"— ".repeat(c.depth)}{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Description</label>
            <input value={description} onChange={(e) => setDescription(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setOpen(false)} className="rounded-lg px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white">Create</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
