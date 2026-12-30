import { useEffect, useState, useCallback, FormEvent } from "react";
import { FolderTree, Plus, SlidersHorizontal, Trash2 } from "lucide-react";
import { api, CategoryParameterRow, CategoryTree } from "../lib/postgrest";
import { Modal } from "../components/Modal";

export function CategoriesPage() {
  const [categories, setCategories] = useState<CategoryTree[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [params, setParams] = useState<CategoryParameterRow[]>([]);
  const [open, setOpen] = useState(false);
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");

  // Add parameter form
  const [pName, setPName] = useState("");
  const [pKey, setPKey] = useState("");
  const [pType, setPType] = useState<"text" | "number" | "boolean" | "enum">("text");
  const [pUnit, setPUnit] = useState("");
  const [pChoices, setPChoices] = useState("");
  const [pDefault, setPDefault] = useState("");
  const [pRequired, setPRequired] = useState(false);

  const load = useCallback(async () => {
    try {
      const list = await api.getCategories();
      setCategories(list);
      setSelectedId((prev) => (prev && list.some((c) => c.id === prev) ? prev : list[0]?.id || ""));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const loadParams = useCallback(async () => {
    if (!selectedId) {
      setParams([]);
      return;
    }
    try {
      setParams(await api.getCategoryParameters(selectedId));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [selectedId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    loadParams();
  }, [loadParams]);

  async function submitCategory(e: FormEvent) {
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

  async function submitParameter(e: FormEvent) {
    e.preventDefault();
    if (!selectedId || !pName.trim()) return;
    setError("");
    const key = (pKey || pName)
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9_]+/g, "_")
      .replace(/^_+|_+$/g, "");
    try {
      await api.createCategoryParameter({
        category_id: selectedId,
        key,
        name: pName.trim(),
        data_type: pType,
        unit: pUnit.trim(),
        choices:
          pType === "enum"
            ? pChoices
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean)
            : [],
        default_value: pDefault.trim() || null,
        is_required: pRequired,
      });
      setPName("");
      setPKey("");
      setPType("text");
      setPUnit("");
      setPChoices("");
      setPDefault("");
      setPRequired(false);
      load();
      loadParams();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  const selected = categories.find((c) => c.id === selectedId);
  const directParams = params.filter((p) => !p.is_inherited);
  const inheritedParams = params.filter((p) => p.is_inherited);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Categories & Parameters</h1>
          <p className="text-sm text-slate-500">
            Organize parts hierarchically and define typed parameters inherited by sub-categories.
          </p>
        </div>
        <button
          onClick={() => setOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-teal-600"
        >
          <Plus className="h-4 w-4" /> New Category
        </button>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/40 p-3 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Category Tree */}
        <aside className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2 divide-y divide-slate-100 dark:divide-slate-800">
          {categories.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">No categories yet.</div>
          ) : (
            categories.map((c) => (
              <div
                key={c.id}
                onClick={() => setSelectedId(c.id)}
                style={{ paddingLeft: `${12 + c.depth * 18}px` }}
                className={`flex items-center justify-between pr-2.5 py-2.5 gap-2 rounded-lg cursor-pointer transition ${
                  selectedId === c.id
                    ? "bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300"
                    : "hover:bg-slate-50 dark:hover:bg-slate-800/60"
                }`}
              >
                <div className="min-w-0 flex items-center gap-2">
                  <FolderTree className="h-4 w-4 shrink-0 opacity-75" />
                  <div className="min-w-0">
                    <div className="font-medium text-sm truncate">{c.name}</div>
                    <div className="font-mono text-[10px] text-slate-400 truncate">{c.slug}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-mono">
                    {c.part_count}p / {c.parameter_count ?? 0}⚙
                  </span>
                  <button
                    onClick={async (e) => {
                      e.stopPropagation();
                      if (!confirm(`Delete category "${c.name}"?`)) return;
                      try {
                        await api.deleteCategory(c.id);
                        load();
                      } catch (err) {
                        setError(err instanceof Error ? err.message : String(err));
                      }
                    }}
                    className="text-slate-400 hover:text-red-600 p-1"
                    title="Delete category"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </aside>

        {/* Parameters Panel */}
        <section className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold text-sm flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-teal-700" />
                {selected ? `Parameters for ${selected.name}` : "Select a category"}
              </h2>
              {selected && <div className="text-xs text-slate-500 mt-0.5">{selected.full_path}</div>}
            </div>
          </div>

          {selected ? (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {/* Direct parameters */}
              <div className="p-5 space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Direct Parameters ({directParams.length})
                </h3>
                {directParams.length === 0 ? (
                  <p className="text-xs text-slate-500">No parameters defined directly on this category yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
                    {directParams.map((p) => (
                      <div key={p.parameter_id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">{p.name}</span>
                            <span className="font-mono text-xs text-slate-400">{p.key}</span>
                            <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-mono">
                              {p.data_type}
                              {p.unit ? ` (${p.unit})` : ""}
                            </span>
                            {p.is_required && (
                              <span className="rounded bg-amber-100 dark:bg-amber-950 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                                required
                              </span>
                            )}
                          </div>
                          {p.data_type === "enum" && p.choices.length > 0 && (
                            <div className="text-xs text-slate-500 mt-0.5">Choices: {p.choices.join(", ")}</div>
                          )}
                        </div>
                        <button
                          onClick={async () => {
                            if (!confirm(`Delete parameter "${p.name}"? Stored values for this parameter will also be removed.`))
                              return;
                            try {
                              await api.deleteCategoryParameter(p.parameter_id);
                              load();
                              loadParams();
                            } catch (err) {
                              setError(err instanceof Error ? err.message : String(err));
                            }
                          }}
                          className="text-slate-400 hover:text-red-600 shrink-0"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Add parameter form */}
                <form
                  onSubmit={submitParameter}
                  className="rounded-lg bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5"
                >
                  <div className="text-xs font-medium text-slate-600 dark:text-slate-400">Add Parameter</div>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <input
                      value={pName}
                      onChange={(e) => setPName(e.target.value)}
                      required
                      placeholder="Display name (e.g. Resistance)"
                      className="sm:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                    />
                    <input
                      value={pKey}
                      onChange={(e) => setPKey(e.target.value)}
                      placeholder="Key (auto)"
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono"
                    />
                    <select
                      value={pType}
                      onChange={(e) => setPType(e.target.value as "text" | "number" | "boolean" | "enum")}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                    >
                      <option value="text">text</option>
                      <option value="number">number</option>
                      <option value="boolean">boolean</option>
                      <option value="enum">enum</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      value={pUnit}
                      onChange={(e) => setPUnit(e.target.value)}
                      placeholder="Unit (e.g. ohm, V, %)"
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                    />
                    <input
                      value={pDefault}
                      onChange={(e) => setPDefault(e.target.value)}
                      placeholder="Default hint (optional)"
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                    />
                    <label className="flex items-center gap-2 text-xs px-1">
                      <input type="checkbox" checked={pRequired} onChange={(e) => setPRequired(e.target.checked)} />
                      Required
                    </label>
                  </div>
                  {pType === "enum" && (
                    <input
                      value={pChoices}
                      onChange={(e) => setPChoices(e.target.value)}
                      placeholder="Allowed choices, comma-separated (e.g. SMD, THT, Module)"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                    />
                  )}
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-600"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add Parameter
                    </button>
                  </div>
                </form>
              </div>

              {/* Inherited parameters */}
              {inheritedParams.length > 0 && (
                <div className="p-5 space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Inherited Parameters ({inheritedParams.length})
                  </h3>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
                    {inheritedParams.map((p) => (
                      <div key={p.parameter_id} className="flex items-center justify-between gap-2 px-4 py-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{p.name}</span>
                          <span className="font-mono text-slate-400">{p.key}</span>
                          <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-[10px]">
                            {p.data_type}
                            {p.unit ? ` (${p.unit})` : ""}
                          </span>
                        </div>
                        <span className="text-slate-400">from {p.defined_on_category_name}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="p-8 text-center text-sm text-slate-500">
              Create or select a category to define its parameters.
            </div>
          )}
        </section>
      </div>

      <Modal open={open} title="Create Category" onClose={() => setOpen(false)}>
        <form onSubmit={submitCategory} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Name *</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              placeholder="e.g. Sensors"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Slug (optional)</label>
            <input
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="auto-generated"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Parent Category</label>
            <select
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="">(Top level)</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {"— ".repeat(c.depth)}
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Description</label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setOpen(false)} className="rounded-lg px-4 py-2 text-sm">
              Cancel
            </button>
            <button type="submit" className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white">
              Create
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
