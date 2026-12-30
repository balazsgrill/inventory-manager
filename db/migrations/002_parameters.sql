-- Idempotent, zero-data-loss migration: Category Parameters & Part Parameter Values
-- Safe to run repeatedly on existing v1 `inventory` schemas; preserves all existing rows
-- (including categories, parts, parts.attributes, stock, BOMs, replacements, and orders).
--
-- Usage:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/002_parameters.sql
--
-- Optional (also grant privileges on the new tables/views/function to your PostgREST role):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -v pgrst_role=your_pgrst_role -f db/migrations/002_parameters.sql

\set ON_ERROR_STOP on
BEGIN;

-- 1. New tables (non-destructive)
CREATE TABLE IF NOT EXISTS inventory.category_parameters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid NOT NULL REFERENCES inventory.categories(id) ON DELETE CASCADE,
  key text NOT NULL CHECK (btrim(key) <> ''),
  name text NOT NULL CHECK (btrim(name) <> ''),
  data_type text NOT NULL DEFAULT 'text' CHECK (data_type IN ('text', 'number', 'boolean', 'enum')),
  unit text NOT NULL DEFAULT '',
  choices text[] NOT NULL DEFAULT '{}'::text[],
  default_value text,
  is_required boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 100,
  description text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT category_parameters_unique_cat_key UNIQUE (category_id, key)
);

CREATE INDEX IF NOT EXISTS idx_category_parameters_cat
  ON inventory.category_parameters(category_id, sort_order, key);

DROP TRIGGER IF EXISTS trg_category_parameters_updated_at ON inventory.category_parameters;
CREATE TRIGGER trg_category_parameters_updated_at
  BEFORE UPDATE ON inventory.category_parameters
  FOR EACH ROW EXECUTE FUNCTION inventory.set_updated_at();

CREATE TABLE IF NOT EXISTS inventory.part_parameters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  part_id uuid NOT NULL REFERENCES inventory.parts(id) ON DELETE CASCADE,
  parameter_id uuid NOT NULL REFERENCES inventory.category_parameters(id) ON DELETE CASCADE,
  value_text text NOT NULL DEFAULT '',
  value_num numeric(20,6),
  value_bool boolean,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT part_parameters_unique_pair UNIQUE (part_id, parameter_id)
);

CREATE INDEX IF NOT EXISTS idx_part_parameters_part ON inventory.part_parameters(part_id);
CREATE INDEX IF NOT EXISTS idx_part_parameters_param ON inventory.part_parameters(parameter_id);
CREATE INDEX IF NOT EXISTS idx_part_parameters_num ON inventory.part_parameters(parameter_id, value_num) WHERE value_num IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_part_parameters_text ON inventory.part_parameters(parameter_id, value_text);

DROP TRIGGER IF EXISTS trg_part_parameters_updated_at ON inventory.part_parameters;
CREATE TRIGGER trg_part_parameters_updated_at
  BEFORE UPDATE ON inventory.part_parameters
  FOR EACH ROW EXECUTE FUNCTION inventory.set_updated_at();

-- 2. Validation & type-coercion trigger
CREATE OR REPLACE FUNCTION inventory.validate_part_parameter()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = inventory, public, extensions
AS $$
DECLARE
  v_param record;
  v_part_cat_id uuid;
  v_part_code text;
  v_in_hierarchy boolean;
  v_lower text;
BEGIN
  SELECT id, category_id, key, name, data_type, choices
  INTO v_param
  FROM inventory.category_parameters
  WHERE id = NEW.parameter_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Category parameter not found: %', NEW.parameter_id;
  END IF;

  IF TG_OP = 'INSERT' OR NEW.parameter_id IS DISTINCT FROM OLD.parameter_id OR NEW.part_id IS DISTINCT FROM OLD.part_id THEN
    SELECT code, category_id INTO v_part_code, v_part_cat_id
    FROM inventory.parts
    WHERE id = NEW.part_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Part not found: %', NEW.part_id;
    END IF;

    IF v_part_cat_id IS NULL THEN
      RAISE EXCEPTION 'Part % has no category; cannot assign category parameter "%"', v_part_code, v_param.key;
    END IF;

    WITH RECURSIVE ancestors AS (
      SELECT id, parent_id FROM inventory.categories WHERE id = v_part_cat_id
      UNION ALL
      SELECT c.id, c.parent_id FROM inventory.categories c JOIN ancestors a ON c.id = a.parent_id
    )
    SELECT EXISTS (SELECT 1 FROM ancestors WHERE id = v_param.category_id) INTO v_in_hierarchy;

    IF NOT v_in_hierarchy THEN
      RAISE EXCEPTION 'Parameter "%" does not belong to part % category hierarchy', v_param.key, v_part_code;
    END IF;
  END IF;

  IF v_param.data_type = 'number' THEN
    IF NEW.value_num IS NULL THEN
      BEGIN
        NEW.value_num := btrim(NEW.value_text)::numeric(20,6);
      EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'Parameter "%" expects a numeric value, got %', v_param.key, quote_literal(NEW.value_text);
      END;
    END IF;
    NEW.value_text := trim_scale(NEW.value_num)::text;
    NEW.value_bool := NULL;
  ELSIF v_param.data_type = 'boolean' THEN
    IF NEW.value_bool IS NULL THEN
      v_lower := lower(btrim(NEW.value_text));
      IF v_lower IN ('true', 't', '1', 'yes', 'y') THEN
        NEW.value_bool := true;
      ELSIF v_lower IN ('false', 'f', '0', 'no', 'n') THEN
        NEW.value_bool := false;
      ELSE
        RAISE EXCEPTION 'Parameter "%" expects a boolean value, got %', v_param.key, quote_literal(NEW.value_text);
      END IF;
    END IF;
    NEW.value_text := CASE WHEN NEW.value_bool THEN 'true' ELSE 'false' END;
    NEW.value_num := NULL;
  ELSIF v_param.data_type = 'enum' THEN
    IF COALESCE(array_length(v_param.choices, 1), 0) > 0 AND NOT (NEW.value_text = ANY(v_param.choices)) THEN
      RAISE EXCEPTION 'Parameter "%" expects one of [%], got %',
        v_param.key, array_to_string(v_param.choices, ', '), quote_literal(NEW.value_text);
    END IF;
    NEW.value_num := NULL;
    NEW.value_bool := NULL;
  ELSE
    NEW.value_num := NULL;
    NEW.value_bool := NULL;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_part_parameters_validate ON inventory.part_parameters;
CREATE TRIGGER trg_part_parameters_validate
  BEFORE INSERT OR UPDATE ON inventory.part_parameters
  FOR EACH ROW EXECUTE FUNCTION inventory.validate_part_parameter();

-- 3. Append new columns to existing views (preserves all existing column names/positions)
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
  COALESCE(pc.part_count, 0)::integer AS part_count,
  COALESCE(pmc.parameter_count, 0)::integer AS parameter_count
FROM tree t
LEFT JOIN (
  SELECT category_id, count(*) AS part_count
  FROM inventory.parts
  WHERE category_id IS NOT NULL
  GROUP BY category_id
) pc ON pc.category_id = t.id
LEFT JOIN (
  SELECT category_id, count(*) AS parameter_count
  FROM inventory.category_parameters
  GROUP BY category_id
) pmc ON pmc.category_id = t.id;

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
  COALESCE(pm.parameters, '{}'::jsonb) AS parameters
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
        'data_type', cp.data_type
      ) ORDER BY cp.sort_order ASC, cp.key ASC
    ) AS parameters
  FROM inventory.part_parameters pp
  JOIN inventory.category_parameters cp ON cp.id = pp.parameter_id
  GROUP BY pp.part_id
) pm ON pm.part_id = p.id;

-- 4. New parameter views
CREATE OR REPLACE VIEW inventory.v_category_parameters AS
SELECT DISTINCT ON (c.id, cp.key)
  c.id AS category_id,
  c.slug AS category_slug,
  c.full_path AS category_path,
  cp.id AS parameter_id,
  defc.id AS defined_on_category_id,
  defc.slug AS defined_on_category_slug,
  defc.name AS defined_on_category_name,
  defc.full_path AS defined_on_category_path,
  (cp.category_id <> c.id) AS is_inherited,
  cp.key,
  cp.name,
  cp.data_type,
  cp.unit,
  cp.choices,
  cp.default_value,
  cp.is_required,
  cp.sort_order,
  cp.description
FROM inventory.v_categories_tree c
JOIN inventory.category_parameters cp ON cp.category_id = ANY(c.ancestor_ids)
JOIN inventory.v_categories_tree defc ON defc.id = cp.category_id
ORDER BY c.id, cp.key, defc.depth DESC, cp.sort_order ASC;

CREATE OR REPLACE VIEW inventory.v_part_parameters AS
SELECT
  pp.id,
  pp.part_id,
  p.code AS part_code,
  p.name AS part_name,
  pp.parameter_id,
  cp.category_id AS defined_on_category_id,
  cp.key,
  cp.name AS parameter_name,
  cp.data_type,
  cp.unit,
  cp.choices,
  cp.default_value,
  cp.is_required,
  cp.sort_order,
  pp.value_text,
  pp.value_num,
  pp.value_bool,
  pp.notes,
  pp.updated_at
FROM inventory.part_parameters pp
JOIN inventory.parts p ON p.id = pp.part_id
JOIN inventory.category_parameters cp ON cp.id = pp.parameter_id;

CREATE OR REPLACE VIEW inventory.v_part_effective_parameters AS
SELECT
  p.id AS part_id,
  p.code AS part_code,
  vcp.parameter_id,
  vcp.defined_on_category_id,
  vcp.defined_on_category_slug,
  vcp.defined_on_category_name,
  vcp.defined_on_category_path,
  vcp.is_inherited,
  false AS is_orphaned,
  vcp.key,
  vcp.name,
  vcp.data_type,
  vcp.unit,
  vcp.choices,
  vcp.default_value,
  vcp.is_required,
  vcp.sort_order,
  vcp.description,
  pp.id AS value_id,
  pp.value_text,
  pp.value_num,
  pp.value_bool,
  pp.notes,
  pp.updated_at
FROM inventory.parts p
JOIN inventory.v_category_parameters vcp ON vcp.category_id = p.category_id
LEFT JOIN inventory.part_parameters pp ON pp.part_id = p.id AND pp.parameter_id = vcp.parameter_id
UNION ALL
SELECT
  p.id AS part_id,
  p.code AS part_code,
  cp.id AS parameter_id,
  defc.id AS defined_on_category_id,
  defc.slug AS defined_on_category_slug,
  defc.name AS defined_on_category_name,
  defc.full_path AS defined_on_category_path,
  false AS is_inherited,
  true AS is_orphaned,
  cp.key,
  cp.name,
  cp.data_type,
  cp.unit,
  cp.choices,
  cp.default_value,
  cp.is_required,
  cp.sort_order,
  cp.description,
  pp.id AS value_id,
  pp.value_text,
  pp.value_num,
  pp.value_bool,
  pp.notes,
  pp.updated_at
FROM inventory.part_parameters pp
JOIN inventory.parts p ON p.id = pp.part_id
JOIN inventory.category_parameters cp ON cp.id = pp.parameter_id
JOIN inventory.v_categories_tree defc ON defc.id = cp.category_id
WHERE NOT EXISTS (
  SELECT 1 FROM inventory.v_category_parameters vcp
  WHERE vcp.category_id = p.category_id AND vcp.parameter_id = pp.parameter_id
);

-- 5. Update search_parts_ranked to also match parameter values
CREATE OR REPLACE FUNCTION inventory.search_parts_ranked(
  p_query text,
  p_category_id uuid DEFAULT NULL,
  p_only_in_stock boolean DEFAULT false,
  p_limit integer DEFAULT 25
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = inventory, public, extensions
AS $$
DECLARE
  v_q text := btrim(COALESCE(p_query, ''));
  v_results jsonb;
BEGIN
  IF v_q = '' THEN
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb)
    INTO v_results
    FROM (
      SELECT
        ps.*,
        1.0::numeric(5,3) AS match_score
      FROM inventory.v_part_stock_summary ps
      WHERE (p_category_id IS NULL OR ps.category_id = p_category_id OR EXISTS (
        SELECT 1 FROM inventory.v_categories_tree ct
        WHERE ct.id = ps.category_id AND p_category_id = ANY(ct.ancestor_ids)
      ))
      AND (NOT p_only_in_stock OR ps.effective_stock > 0)
      ORDER BY ps.code ASC
      LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 25), 200))
    ) t;
    RETURN v_results;
  END IF;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb)
  INTO v_results
  FROM (
    WITH scored AS (
      SELECT
        ps.*,
        GREATEST(
          CASE WHEN lower(ps.code) = lower(v_q) THEN 1.0 ELSE 0.0 END,
          CASE WHEN lower(ps.name) = lower(v_q) THEN 0.95 ELSE 0.0 END,
          CASE WHEN ps.code ILIKE v_q || '%' THEN 0.90 ELSE 0.0 END,
          CASE WHEN ps.code ILIKE '%' || v_q || '%' THEN 0.80 ELSE 0.0 END,
          CASE WHEN ps.name ILIKE '%' || v_q || '%' THEN 0.75 ELSE 0.0 END,
          CASE WHEN EXISTS (
            SELECT 1 FROM unnest(ps.tags) tg WHERE lower(tg) = lower(v_q) OR tg ILIKE '%' || v_q || '%'
          ) THEN 0.72 ELSE 0.0 END,
          CASE WHEN ps.description ILIKE '%' || v_q || '%' THEN 0.60 ELSE 0.0 END,
          CASE WHEN ps.parameters::text ILIKE '%' || v_q || '%' THEN 0.58 ELSE 0.0 END,
          CASE WHEN ps.attributes::text ILIKE '%' || v_q || '%' THEN 0.55 ELSE 0.0 END,
          similarity(ps.code, v_q)::numeric,
          similarity(ps.name, v_q)::numeric
        )::numeric(5,3) AS match_score
      FROM inventory.v_part_stock_summary ps
      WHERE (p_category_id IS NULL OR ps.category_id = p_category_id OR EXISTS (
        SELECT 1 FROM inventory.v_categories_tree ct
        WHERE ct.id = ps.category_id AND p_category_id = ANY(ct.ancestor_ids)
      ))
      AND (NOT p_only_in_stock OR ps.effective_stock > 0)
    )
    SELECT *
    FROM scored
    WHERE match_score >= 0.18
    ORDER BY match_score DESC, effective_stock DESC, code ASC
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 25), 200))
  ) t;

  RETURN v_results;
END;
$$;

-- 6. RPC: set_part_parameters
CREATE OR REPLACE FUNCTION inventory.set_part_parameters(
  p_part_id uuid,
  p_values jsonb,
  p_replace boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = inventory, public, extensions
AS $$
DECLARE
  v_part_code text;
  v_part_cat_id uuid;
  v_kv record;
  v_param_id uuid;
  v_data_type text;
  v_avail_keys text;
  v_kept_ids uuid[] := '{}'::uuid[];
  v_val_text text;
  v_val_num numeric(20,6);
  v_val_bool boolean;
  v_jtype text;
  v_result jsonb;
BEGIN
  IF p_values IS NULL OR jsonb_typeof(p_values) <> 'object' THEN
    RAISE EXCEPTION 'p_values must be a JSON object mapping parameter keys to values';
  END IF;

  SELECT code, category_id INTO v_part_code, v_part_cat_id
  FROM inventory.parts
  WHERE id = p_part_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Part not found: %', p_part_id;
  END IF;

  IF v_part_cat_id IS NULL THEN
    RAISE EXCEPTION 'Part % has no category assigned; assign a category with parameters first', v_part_code;
  END IF;

  FOR v_kv IN SELECT key, value FROM jsonb_each(p_values)
  LOOP
    SELECT parameter_id, data_type INTO v_param_id, v_data_type
    FROM inventory.v_category_parameters
    WHERE category_id = v_part_cat_id
      AND (lower(key) = lower(v_kv.key) OR parameter_id::text = v_kv.key)
    LIMIT 1;

    IF NOT FOUND THEN
      SELECT string_agg(key, ', ' ORDER BY sort_order, key)
      INTO v_avail_keys
      FROM inventory.v_category_parameters
      WHERE category_id = v_part_cat_id;

      RAISE EXCEPTION 'Unknown parameter "%" for part % (available parameters: %)',
        v_kv.key, v_part_code, COALESCE(v_avail_keys, 'none');
    END IF;

    v_jtype := jsonb_typeof(v_kv.value);
    IF v_jtype = 'null' THEN
      DELETE FROM inventory.part_parameters
      WHERE part_id = p_part_id AND parameter_id = v_param_id;
      CONTINUE;
    END IF;

    v_val_text := '';
    v_val_num := NULL;
    v_val_bool := NULL;

    IF v_jtype = 'number' THEN
      v_val_num := (v_kv.value #>> '{}')::numeric(20,6);
      v_val_text := trim_scale(v_val_num)::text;
    ELSIF v_jtype = 'boolean' THEN
      v_val_bool := (v_kv.value #>> '{}')::boolean;
      v_val_text := CASE WHEN v_val_bool THEN 'true' ELSE 'false' END;
    ELSE
      v_val_text := v_kv.value #>> '{}';
    END IF;

    INSERT INTO inventory.part_parameters (part_id, parameter_id, value_text, value_num, value_bool)
    VALUES (p_part_id, v_param_id, v_val_text, v_val_num, v_val_bool)
    ON CONFLICT (part_id, parameter_id) DO UPDATE SET
      value_text = EXCLUDED.value_text,
      value_num = EXCLUDED.value_num,
      value_bool = EXCLUDED.value_bool,
      updated_at = now();

    v_kept_ids := array_append(v_kept_ids, v_param_id);
  END LOOP;

  IF p_replace THEN
    DELETE FROM inventory.part_parameters
    WHERE part_id = p_part_id
      AND NOT (parameter_id = ANY(v_kept_ids));
  END IF;

  SELECT COALESCE(
    jsonb_agg(row_to_json(t) ORDER BY t.is_orphaned ASC, t.sort_order ASC, t.key ASC),
    '[]'::jsonb
  )
  INTO v_result
  FROM inventory.v_part_effective_parameters t
  WHERE t.part_id = p_part_id;

  RETURN jsonb_build_object(
    'part_id', p_part_id,
    'part_code', v_part_code,
    'parameters', v_result
  );
END;
$$;

-- 7. Optional grants if -v pgrst_role=<role> was supplied
\if :{?pgrst_role}
  GRANT SELECT, INSERT, UPDATE, DELETE ON inventory.category_parameters TO :"pgrst_role";
  GRANT SELECT, INSERT, UPDATE, DELETE ON inventory.part_parameters TO :"pgrst_role";
  GRANT SELECT ON inventory.v_category_parameters TO :"pgrst_role";
  GRANT SELECT ON inventory.v_part_parameters TO :"pgrst_role";
  GRANT SELECT ON inventory.v_part_effective_parameters TO :"pgrst_role";
  GRANT EXECUTE ON FUNCTION inventory.set_part_parameters(uuid, jsonb, boolean) TO :"pgrst_role";
\endif

COMMIT;

-- Ask PostgREST to reload its schema cache without downtime
NOTIFY pgrst, 'reload schema';
