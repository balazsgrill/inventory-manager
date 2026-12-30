import { PartLink, PartSummary } from "./postgrest";

export interface DisplaySpec {
  key: string;
  label: string;
  value: string;
  tooltip: string;
}

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|svg|avif)(\?.*)?$/i;

/**
 * Returns the most specific attribute/parameter values for a concise part card.
 * Category-defined parameters are prioritized deepest-category-first
 * (`defined_depth DESC, sort_order ASC, key ASC`). Falls back to free-form
 * `attributes` JSONB when no category parameters are set.
 */
export function getSpecificSpecs(part: PartSummary, maxItems = 5): DisplaySpec[] {
  const paramEntries = Object.entries(part.parameters ?? {});
  if (paramEntries.length > 0) {
    paramEntries.sort(([ak, av], [bk, bv]) => {
      const depthDiff = (bv.defined_depth ?? 0) - (av.defined_depth ?? 0);
      if (depthDiff !== 0) return depthDiff;
      const sortDiff = (av.sort_order ?? 100) - (bv.sort_order ?? 100);
      if (sortDiff !== 0) return sortDiff;
      return ak.localeCompare(bk);
    });

    const out: DisplaySpec[] = [];
    for (const [key, entry] of paramEntries) {
      if (out.length >= maxItems) break;
      const raw = (entry.value ?? "").trim();
      if (!raw) continue;
      let displayValue = raw;
      if (entry.data_type === "boolean") {
        displayValue = entry.value_bool || raw.toLowerCase() === "true" ? entry.name : `No ${entry.name}`;
        out.push({
          key,
          label: entry.name,
          value: displayValue,
          tooltip: `${entry.name}: ${entry.value_bool || raw.toLowerCase() === "true" ? "Yes" : "No"}`,
        });
        continue;
      }
      if (entry.unit) {
        displayValue = `${raw} ${entry.unit}`;
      }
      out.push({
        key,
        label: entry.name,
        value: displayValue,
        tooltip: `${entry.name}: ${displayValue}`,
      });
    }
    return out;
  }

  const attrEntries = Object.entries(part.attributes ?? {});
  const fallback: DisplaySpec[] = [];
  for (const [key, rawVal] of attrEntries) {
    if (fallback.length >= maxItems) break;
    if (rawVal === null || rawVal === undefined) continue;
    const str = typeof rawVal === "object" ? JSON.stringify(rawVal) : String(rawVal).trim();
    if (!str) continue;
    const label = key.replace(/_/g, " ");
    fallback.push({
      key,
      label,
      value: str,
      tooltip: `${label}: ${str}`,
    });
  }
  return fallback;
}

/**
 * Resolves the preferred visualization image URL for a part.
 * Prefers `part.image_url` from `v_part_stock_summary`, falling back to explicit
 * `link_type === 'image'` or image-extension URLs in `links`.
 */
export function getPartImageUrl(part: PartSummary, links?: PartLink[]): string | null {
  if (part.image_url) return part.image_url;
  if (!links || links.length === 0) return null;
  const explicit = links.find((l) => l.link_type === "image" && l.url.trim());
  if (explicit) return explicit.url.trim();
  const byExt = links.find((l) => IMAGE_EXT_RE.test(l.url.trim()));
  return byExt ? byExt.url.trim() : null;
}

/**
 * Computes rolled-up part counts for every category (direct parts + all descendants).
 */
export function computeRolledUpCounts(
  parts: PartSummary[],
  categories: Array<{ id: string; ancestor_ids: string[] }>
): Map<string, number> {
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const counts = new Map<string, number>();
  for (const p of parts) {
    if (!p.category_id) continue;
    const cat = catMap.get(p.category_id);
    if (!cat) continue;
    for (const ancId of cat.ancestor_ids) {
      counts.set(ancId, (counts.get(ancId) ?? 0) + 1);
    }
  }
  return counts;
}
