-- Generic Inventory Management System - Read Views for PostgREST & Agents

-- 1. Hierarchical category tree
CREATE OR REPLACE VIEW inventory.v_categories_tree AS
WITH RECURSIVE tree AS (
  SELECT
    c.id,
    c.slug,
    c.name,
    c.parent_id,
    c.description,
    0 AS depth,
    c.name AS full_path,
    c.slug AS slug_path,
    ARRAY[c.id] AS ancestor_ids
  FROM inventory.categories c
  WHERE c.parent_id IS NULL
  UNION ALL
  SELECT
    c.id,
    c.slug,
    c.name,
    c.parent_id,
    c.description,
    t.depth + 1 AS depth,
    t.full_path || ' / ' || c.name AS full_path,
    t.slug_path || '/' || c.slug AS slug_path,
    t.ancestor_ids || c.id AS ancestor_ids
  FROM inventory.categories c
  JOIN tree t ON c.parent_id = t.id
)
SELECT
  t.id,
  t.slug,
  t.name,
  t.parent_id,
  t.description,
  t.depth,
  t.full_path,
  t.slug_path,
  t.ancestor_ids,
  COALESCE(pc.part_count, 0)::integer AS part_count
FROM tree t
LEFT JOIN (
  SELECT category_id, count(*) AS part_count
  FROM inventory.parts
  WHERE category_id IS NOT NULL
  GROUP BY category_id
) pc ON pc.category_id = t.id;

-- 2. Hierarchical location tree
CREATE OR REPLACE VIEW inventory.v_locations_tree AS
WITH RECURSIVE tree AS (
  SELECT
    l.id,
    l.code,
    l.name,
    l.parent_id,
    l.location_type,
    l.description,
    0 AS depth,
    l.name AS full_path,
    l.code AS code_path,
    ARRAY[l.id] AS ancestor_ids
  FROM inventory.locations l
  WHERE l.parent_id IS NULL
  UNION ALL
  SELECT
    l.id,
    l.code,
    l.name,
    l.parent_id,
    l.location_type,
    l.description,
    t.depth + 1 AS depth,
    t.full_path || ' / ' || l.name AS full_path,
    t.code_path || '/' || l.code AS code_path,
    t.ancestor_ids || l.id AS ancestor_ids
  FROM inventory.locations l
  JOIN tree t ON l.parent_id = t.id
)
SELECT
  t.id,
  t.code,
  t.name,
  t.parent_id,
  t.location_type,
  t.description,
  t.depth,
  t.full_path,
  t.code_path,
  t.ancestor_ids,
  COALESCE(ls.item_count, 0)::integer AS direct_item_count,
  COALESCE(ls.total_qty, 0)::numeric(14,4) AS direct_total_quantity
FROM tree t
LEFT JOIN (
  SELECT location_id, count(*) AS item_count, sum(quantity) AS total_qty
  FROM inventory.stock_items
  WHERE quantity > 0
  GROUP BY location_id
) ls ON ls.location_id = t.id;

-- 3. Symmetric/directional replacement expansion with live replacement stock
CREATE OR REPLACE VIEW inventory.v_part_replacements AS
WITH expanded AS (
  SELECT
    r.id AS rule_id,
    r.part_id,
    r.replacement_part_id,
    r.bidirectional,
    r.priority,
    r.notes,
    false AS is_reverse,
    r.created_at
  FROM inventory.part_replacements r
  UNION ALL
  SELECT
    r.id AS rule_id,
    r.replacement_part_id AS part_id,
    r.part_id AS replacement_part_id,
    r.bidirectional,
    r.priority,
    r.notes,
    true AS is_reverse,
    r.created_at
  FROM inventory.part_replacements r
  WHERE r.bidirectional = true
),
dedup AS (
  SELECT DISTINCT ON (e.part_id, e.replacement_part_id)
    e.*
  FROM expanded e
  ORDER BY e.part_id, e.replacement_part_id, e.priority ASC, e.is_reverse ASC, e.created_at ASC
)
SELECT
  d.rule_id,
  d.part_id,
  op.code AS part_code,
  op.name AS part_name,
  d.replacement_part_id,
  rp.code AS replacement_code,
  rp.name AS replacement_name,
  rp.unit AS replacement_unit,
  d.bidirectional,
  d.priority,
  d.notes,
  d.is_reverse,
  COALESCE(st.qty, 0)::numeric(14,4) AS replacement_stock
FROM dedup d
JOIN inventory.parts op ON op.id = d.part_id
JOIN inventory.parts rp ON rp.id = d.replacement_part_id
LEFT JOIN (
  SELECT part_id, sum(quantity) AS qty
  FROM inventory.stock_items
  GROUP BY part_id
) st ON st.part_id = d.replacement_part_id;

-- 4. Per-part stock summary with direct/replacement/effective totals and locations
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
  p.updated_at
FROM inventory.parts p
LEFT JOIN inventory.v_categories_tree ct ON ct.id = p.category_id
LEFT JOIN direct_stock ds ON ds.part_id = p.id
LEFT JOIN repl_stock rs ON rs.part_id = p.id
LEFT JOIN bom_counts bc ON bc.part_id = p.id
LEFT JOIN used_counts uc ON uc.part_id = p.id;

-- 5. Stock by location with ancestor_ids for subtree filtering
CREATE OR REPLACE VIEW inventory.v_stock_by_location AS
SELECT
  si.id AS stock_item_id,
  si.part_id,
  p.code AS part_code,
  p.name AS part_name,
  p.unit,
  p.is_composite,
  p.category_id,
  ct.slug AS category_slug,
  ct.name AS category_name,
  ct.full_path AS category_path,
  si.location_id,
  lt.code AS location_code,
  lt.name AS location_name,
  lt.full_path AS location_path,
  lt.code_path AS location_code_path,
  lt.ancestor_ids,
  si.quantity,
  si.notes,
  si.updated_at
FROM inventory.stock_items si
JOIN inventory.parts p ON p.id = si.part_id
JOIN inventory.v_locations_tree lt ON lt.id = si.location_id
LEFT JOIN inventory.v_categories_tree ct ON ct.id = p.category_id
WHERE si.quantity > 0;

-- 6. BOM items detail view
CREATE OR REPLACE VIEW inventory.v_bom_items_detail AS
SELECT
  b.id,
  b.parent_part_id,
  pp.code AS parent_code,
  pp.name AS parent_name,
  b.component_part_id,
  cp.code AS component_code,
  cp.name AS component_name,
  cp.unit AS component_unit,
  b.quantity,
  b.reference_designators,
  b.allow_replacements,
  b.notes,
  COALESCE(ps.direct_stock, 0)::numeric(14,4) AS direct_stock,
  COALESCE(ps.effective_stock, 0)::numeric(14,4) AS effective_stock,
  COALESCE(ps.replacement_count, 0)::integer AS replacement_count,
  b.created_at
FROM inventory.bom_items b
JOIN inventory.parts pp ON pp.id = b.parent_part_id
JOIN inventory.parts cp ON cp.id = b.component_part_id
LEFT JOIN inventory.v_part_stock_summary ps ON ps.id = b.component_part_id;

-- 7. Stock movements detail view
CREATE OR REPLACE VIEW inventory.v_stock_movements_detail AS
SELECT
  m.id,
  m.part_id,
  p.code AS part_code,
  p.name AS part_name,
  p.unit AS part_unit,
  m.from_location_id,
  fl.code AS from_location_code,
  fl.name AS from_location_name,
  fl.full_path AS from_location_path,
  m.to_location_id,
  tl.code AS to_location_code,
  tl.name AS to_location_name,
  tl.full_path AS to_location_path,
  m.quantity,
  m.movement_type,
  m.reference_type,
  m.reference_id,
  m.reason,
  m.performed_by,
  m.created_at
FROM inventory.stock_movements m
JOIN inventory.parts p ON p.id = m.part_id
LEFT JOIN inventory.v_locations_tree fl ON fl.id = m.from_location_id
LEFT JOIN inventory.v_locations_tree tl ON tl.id = m.to_location_id;
