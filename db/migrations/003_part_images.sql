-- Idempotent, zero-data-loss migration: Part image links & parameter specificity metadata
-- Safe to run repeatedly on existing v1/v2 `inventory` schemas; preserves all existing rows.
--
-- Usage:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/003_part_images.sql
--
-- Optional:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -v pgrst_role=your_pgrst_role -f db/migrations/003_part_images.sql

\set ON_ERROR_STOP on
BEGIN;

-- 1. Widen part_links.link_type CHECK constraint to include 'image'
DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'inventory'
      AND t.relname = 'part_links'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%link_type%'
  LOOP
    EXECUTE format('ALTER TABLE inventory.part_links DROP CONSTRAINT %I', v_con.conname);
  END LOOP;

  ALTER TABLE inventory.part_links
    ADD CONSTRAINT part_links_link_type_check CHECK (link_type IN (
      'supplier', 'datasheet', 'product_page', 'schematic', 'cad', 'documentation', 'image', 'external'
    ));
END $$;

-- 2. Recreate v_part_stock_summary with defined_depth/sort_order in parameters and appended image_url
CREATE OR REPLACE VIEW inventory.v_part_stock_summary AS
WITH direct_stock AS (
  SELECT
    si.part_id,
    sum(si.quantity)::numeric(14,4) AS total_qty,
    COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'location_id', lt.id,
          'location_code', lt.code,
          'location_name', lt.name,
          'full_path', lt.full_path,
          'quantity', si.quantity
        ) ORDER BY si.quantity DESC, lt.full_path ASC
      ) FILTER (WHERE si.quantity > 0),
      '[]'::jsonb
    ) AS locations
  FROM inventory.stock_items si
  JOIN inventory.v_locations_tree lt ON lt.id = si.location_id
  GROUP BY si.part_id
),
repl_stock AS (
  SELECT
    part_id,
    count(*)::integer AS replacement_count,
    COALESCE(sum(replacement_stock), 0)::numeric(14,4) AS replacement_qty
  FROM inventory.v_part_replacements
  GROUP BY part_id
),
bom_counts AS (
  SELECT parent_part_id AS part_id, count(*)::integer AS bom_item_count
  FROM inventory.bom_items
  GROUP BY parent_part_id
),
used_counts AS (
  SELECT component_part_id AS part_id, count(*)::integer AS used_in_count
  FROM inventory.bom_items
  GROUP BY component_part_id
)
SELECT
  p.id,
  p.code,
  p.name,
  p.description,
  p.category_id,
  ct.slug AS category_slug,
  ct.name AS category_name,
  ct.full_path AS category_path,
  p.unit,
  p.is_composite,
  p.min_stock,
  p.tags,
  p.attributes,
  COALESCE(ds.total_qty, 0)::numeric(14,4) AS direct_stock,
  COALESCE(rs.replacement_qty, 0)::numeric(14,4) AS replacement_stock,
  (COALESCE(ds.total_qty, 0) + COALESCE(rs.replacement_qty, 0))::numeric(14,4) AS effective_stock,
  (p.min_stock > 0 AND COALESCE(ds.total_qty, 0) < p.min_stock) AS is_low_stock,
  COALESCE(bc.bom_item_count, 0)::integer AS bom_item_count,
  COALESCE(uc.used_in_count, 0)::integer AS used_in_count,
  COALESCE(rs.replacement_count, 0)::integer AS replacement_count,
  COALESCE(ds.locations, '[]'::jsonb) AS locations,
  p.created_at,
  p.updated_at,
  COALESCE(pm.parameters, '{}'::jsonb) AS parameters,
  img.image_url
FROM inventory.parts p
LEFT JOIN inventory.v_categories_tree ct ON ct.id = p.category_id
LEFT JOIN direct_stock ds ON ds.part_id = p.id
LEFT JOIN repl_stock rs ON rs.part_id = p.id
LEFT JOIN bom_counts bc ON bc.part_id = p.id
LEFT JOIN used_counts uc ON uc.part_id = p.id
LEFT JOIN (
  SELECT
    pp.part_id,
    jsonb_object_agg(
      cp.key,
      jsonb_build_object(
        'value', pp.value_text,
        'value_num', pp.value_num,
        'value_bool', pp.value_bool,
        'unit', cp.unit,
        'name', cp.name,
        'data_type', cp.data_type,
        'defined_depth', defc.depth,
        'sort_order', cp.sort_order
      ) ORDER BY defc.depth DESC, cp.sort_order ASC, cp.key ASC
    ) AS parameters
  FROM inventory.part_parameters pp
  JOIN inventory.category_parameters cp ON cp.id = pp.parameter_id
  JOIN inventory.v_categories_tree defc ON defc.id = cp.category_id
  GROUP BY pp.part_id
) pm ON pm.part_id = p.id
LEFT JOIN (
  SELECT DISTINCT ON (pl.part_id)
    pl.part_id,
    pl.url AS image_url
  FROM inventory.part_links pl
  WHERE pl.link_type = 'image'
     OR pl.url ~* '\.(png|jpe?g|webp|gif|svg|avif)(\?.*)?$'
  ORDER BY
    pl.part_id,
    (pl.link_type = 'image') DESC,
    pl.created_at ASC
) img ON img.part_id = p.id;

\if :{?pgrst_role}
  GRANT SELECT ON inventory.v_part_stock_summary TO :"pgrst_role";
  GRANT SELECT, INSERT, UPDATE, DELETE ON inventory.part_links TO :"pgrst_role";
\endif

COMMIT;

NOTIFY pgrst, 'reload schema';
