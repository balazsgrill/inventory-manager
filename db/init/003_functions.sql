-- Generic Inventory Management System - Transactional RPC Functions & Grants

-- 1. adjust_stock: atomic receive / consume / exact adjust with audit log
CREATE OR REPLACE FUNCTION inventory.adjust_stock(
  p_part_id uuid,
  p_location_id uuid,
  p_delta numeric DEFAULT NULL,
  p_new_quantity numeric DEFAULT NULL,
  p_movement_type text DEFAULT 'adjust',
  p_reason text DEFAULT '',
  p_performed_by text DEFAULT 'human',
  p_reference_type text DEFAULT 'manual',
  p_reference_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = inventory, public, extensions
AS $$
DECLARE
  v_part_code text;
  v_part_name text;
  v_unit text;
  v_loc_code text;
  v_loc_path text;
  v_current_qty numeric(14,4) := 0;
  v_new_qty numeric(14,4);
  v_delta numeric(14,4);
  v_stock_id uuid;
  v_movement_id uuid;
  v_from_loc uuid := NULL;
  v_to_loc uuid := NULL;
BEGIN
  IF (p_delta IS NULL AND p_new_quantity IS NULL) OR (p_delta IS NOT NULL AND p_new_quantity IS NOT NULL) THEN
    RAISE EXCEPTION 'Specify exactly one of p_delta or p_new_quantity';
  END IF;

  SELECT code, name, unit INTO v_part_code, v_part_name, v_unit
  FROM inventory.parts
  WHERE id = p_part_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Part not found: %', p_part_id;
  END IF;

  SELECT code, full_path INTO v_loc_code, v_loc_path
  FROM inventory.v_locations_tree
  WHERE id = p_location_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Location not found: %', p_location_id;
  END IF;

  SELECT id, quantity INTO v_stock_id, v_current_qty
  FROM inventory.stock_items
  WHERE part_id = p_part_id AND location_id = p_location_id
  FOR UPDATE;

  IF NOT FOUND THEN
    v_current_qty := 0;
  END IF;

  IF p_delta IS NOT NULL THEN
    v_delta := p_delta;
    v_new_qty := v_current_qty + p_delta;
  ELSE
    v_new_qty := p_new_quantity;
    v_delta := v_new_qty - v_current_qty;
  END IF;

  IF v_new_qty < 0 THEN
    RAISE EXCEPTION 'Insufficient stock for % at % (%): have %, requested delta % (would result in %)',
      v_part_code, v_loc_code, v_loc_path, v_current_qty, v_delta, v_new_qty;
  END IF;

  INSERT INTO inventory.stock_items (part_id, location_id, quantity)
  VALUES (p_part_id, p_location_id, v_new_qty)
  ON CONFLICT (part_id, location_id)
  DO UPDATE SET quantity = EXCLUDED.quantity, updated_at = now()
  RETURNING id INTO v_stock_id;

  IF v_delta <> 0 THEN
    IF v_delta > 0 THEN
      v_to_loc := p_location_id;
    ELSE
      v_from_loc := p_location_id;
    END IF;

    INSERT INTO inventory.stock_movements (
      part_id, from_location_id, to_location_id, quantity,
      movement_type, reference_type, reference_id, reason, performed_by
    )
    VALUES (
      p_part_id, v_from_loc, v_to_loc, v_delta,
      p_movement_type, COALESCE(p_reference_type, 'manual'), p_reference_id,
      COALESCE(p_reason, ''), COALESCE(p_performed_by, 'human')
    )
    RETURNING id INTO v_movement_id;
  END IF;

  RETURN jsonb_build_object(
    'stock_item_id', v_stock_id,
    'movement_id', v_movement_id,
    'part_id', p_part_id,
    'part_code', v_part_code,
    'part_name', v_part_name,
    'unit', v_unit,
    'location_id', p_location_id,
    'location_code', v_loc_code,
    'location_path', v_loc_path,
    'previous_quantity', v_current_qty,
    'delta', v_delta,
    'new_quantity', v_new_qty,
    'movement_type', p_movement_type
  );
END;
$$;

-- 2. move_stock: atomic transfer between two locations
CREATE OR REPLACE FUNCTION inventory.move_stock(
  p_part_id uuid,
  p_from_location_id uuid,
  p_to_location_id uuid,
  p_quantity numeric,
  p_reason text DEFAULT '',
  p_performed_by text DEFAULT 'human'
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = inventory, public, extensions
AS $$
DECLARE
  v_part_code text;
  v_from_code text;
  v_to_code text;
  v_from_qty numeric(14,4) := 0;
  v_to_qty numeric(14,4) := 0;
  v_movement_id uuid;
BEGIN
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Move quantity must be greater than zero';
  END IF;

  IF p_from_location_id = p_to_location_id THEN
    RAISE EXCEPTION 'Source and destination locations must be different';
  END IF;

  SELECT code INTO v_part_code FROM inventory.parts WHERE id = p_part_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Part not found: %', p_part_id;
  END IF;

  SELECT code INTO v_from_code FROM inventory.locations WHERE id = p_from_location_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Source location not found: %', p_from_location_id;
  END IF;

  SELECT code INTO v_to_code FROM inventory.locations WHERE id = p_to_location_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Destination location not found: %', p_to_location_id;
  END IF;

  SELECT quantity INTO v_from_qty
  FROM inventory.stock_items
  WHERE part_id = p_part_id AND location_id = p_from_location_id
  FOR UPDATE;

  IF NOT FOUND OR v_from_qty < p_quantity THEN
    RAISE EXCEPTION 'Insufficient stock to move % from %: have %, requested %',
      v_part_code, v_from_code, COALESCE(v_from_qty, 0), p_quantity;
  END IF;

  UPDATE inventory.stock_items
  SET quantity = quantity - p_quantity, updated_at = now()
  WHERE part_id = p_part_id AND location_id = p_from_location_id
  RETURNING quantity INTO v_from_qty;

  INSERT INTO inventory.stock_items (part_id, location_id, quantity)
  VALUES (p_part_id, p_to_location_id, p_quantity)
  ON CONFLICT (part_id, location_id)
  DO UPDATE SET quantity = inventory.stock_items.quantity + EXCLUDED.quantity, updated_at = now()
  RETURNING quantity INTO v_to_qty;

  INSERT INTO inventory.stock_movements (
    part_id, from_location_id, to_location_id, quantity,
    movement_type, reference_type, reason, performed_by
  )
  VALUES (
    p_part_id, p_from_location_id, p_to_location_id, p_quantity,
    'move', 'manual', COALESCE(p_reason, ''), COALESCE(p_performed_by, 'human')
  )
  RETURNING id INTO v_movement_id;

  RETURN jsonb_build_object(
    'movement_id', v_movement_id,
    'part_id', p_part_id,
    'part_code', v_part_code,
    'from_location_id', p_from_location_id,
    'from_location_code', v_from_code,
    'from_new_quantity', v_from_qty,
    'to_location_id', p_to_location_id,
    'to_location_code', v_to_code,
    'to_new_quantity', v_to_qty,
    'quantity_moved', p_quantity
  );
END;
$$;

-- 3. check_build_availability: check BOM readiness with optional replacements
CREATE OR REPLACE FUNCTION inventory.check_build_availability(
  p_composite_part_id uuid,
  p_quantity numeric DEFAULT 1,
  p_allow_replacements boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = inventory, public, extensions
AS $$
DECLARE
  v_part record;
  v_bom_count integer;
  v_bom record;
  v_direct numeric(14,4);
  v_repl_avail numeric(14,4);
  v_eff_avail numeric(14,4);
  v_required numeric(14,4);
  v_shortage numeric(14,4);
  v_repls jsonb;
  v_locs jsonb;
  v_components jsonb := '[]'::jsonb;
  v_can_direct boolean := true;
  v_can_build boolean := true;
  v_max_direct numeric := NULL;
  v_max_eff numeric := NULL;
  v_line_max_direct numeric;
  v_line_max_eff numeric;
BEGIN
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Build quantity must be greater than zero';
  END IF;

  SELECT id, code, name, unit, is_composite INTO v_part
  FROM inventory.parts
  WHERE id = p_composite_part_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Composite part not found: %', p_composite_part_id;
  END IF;

  SELECT count(*) INTO v_bom_count
  FROM inventory.bom_items
  WHERE parent_part_id = p_composite_part_id;

  IF v_bom_count = 0 THEN
    RAISE EXCEPTION 'Part % (%) has no BOM items defined', v_part.code, v_part.name;
  END IF;

  FOR v_bom IN
    SELECT
      b.id AS bom_item_id,
      b.component_part_id,
      cp.code AS component_code,
      cp.name AS component_name,
      cp.unit AS component_unit,
      b.quantity AS qty_per_unit,
      b.reference_designators,
      b.allow_replacements AS bom_allow_replacements,
      b.notes
    FROM inventory.bom_items b
    JOIN inventory.parts cp ON cp.id = b.component_part_id
    WHERE b.parent_part_id = p_composite_part_id
    ORDER BY cp.code ASC
  LOOP
    v_required := v_bom.qty_per_unit * p_quantity;

    SELECT COALESCE(sum(quantity), 0)::numeric(14,4)
    INTO v_direct
    FROM inventory.stock_items
    WHERE part_id = v_bom.component_part_id AND quantity > 0;

    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'location_id', lt.id,
          'location_code', lt.code,
          'location_name', lt.name,
          'full_path', lt.full_path,
          'quantity', si.quantity
        ) ORDER BY si.quantity DESC, lt.full_path ASC
      ),
      '[]'::jsonb
    )
    INTO v_locs
    FROM inventory.stock_items si
    JOIN inventory.v_locations_tree lt ON lt.id = si.location_id
    WHERE si.part_id = v_bom.component_part_id AND si.quantity > 0;

    IF p_allow_replacements AND v_bom.bom_allow_replacements THEN
      SELECT
        COALESCE(sum(r.replacement_stock), 0)::numeric(14,4),
        COALESCE(
          jsonb_agg(
            jsonb_build_object(
              'part_id', r.replacement_part_id,
              'code', r.replacement_code,
              'name', r.replacement_name,
              'unit', r.replacement_unit,
              'priority', r.priority,
              'available', r.replacement_stock,
              'bidirectional', r.bidirectional,
              'notes', r.notes
            ) ORDER BY r.priority ASC, r.replacement_stock DESC, r.replacement_code ASC
          ),
          '[]'::jsonb
        )
      INTO v_repl_avail, v_repls
      FROM inventory.v_part_replacements r
      WHERE r.part_id = v_bom.component_part_id;
    ELSE
      v_repl_avail := 0;
      v_repls := '[]'::jsonb;
    END IF;

    v_eff_avail := v_direct + v_repl_avail;
    v_shortage := GREATEST(0, v_required - v_eff_avail);

    IF v_direct < v_required THEN
      v_can_direct := false;
    END IF;
    IF v_eff_avail < v_required THEN
      v_can_build := false;
    END IF;

    v_line_max_direct := floor(v_direct / v_bom.qty_per_unit);
    v_line_max_eff := floor(v_eff_avail / v_bom.qty_per_unit);

    IF v_max_direct IS NULL OR v_line_max_direct < v_max_direct THEN
      v_max_direct := v_line_max_direct;
    END IF;
    IF v_max_eff IS NULL OR v_line_max_eff < v_max_eff THEN
      v_max_eff := v_line_max_eff;
    END IF;

    v_components := v_components || jsonb_build_array(
      jsonb_build_object(
        'bom_item_id', v_bom.bom_item_id,
        'component_part_id', v_bom.component_part_id,
        'component_code', v_bom.component_code,
        'component_name', v_bom.component_name,
        'unit', v_bom.component_unit,
        'qty_per_unit', v_bom.qty_per_unit,
        'required_qty', v_required,
        'reference_designators', v_bom.reference_designators,
        'allow_replacements', v_bom.bom_allow_replacements,
        'direct_available', v_direct,
        'replacement_available', v_repl_avail,
        'effective_available', v_eff_avail,
        'shortage', v_shortage,
        'uses_replacements', (v_direct < v_required AND v_eff_avail >= v_required),
        'locations', v_locs,
        'replacements', v_repls
      )
    );
  END LOOP;

  RETURN jsonb_build_object(
    'composite_part_id', v_part.id,
    'composite_code', v_part.code,
    'composite_name', v_part.name,
    'unit', v_part.unit,
    'requested_quantity', p_quantity,
    'allow_replacements', p_allow_replacements,
    'can_build_direct', v_can_direct,
    'can_build', v_can_build,
    'max_buildable_direct', COALESCE(v_max_direct, 0),
    'max_buildable_with_replacements', COALESCE(v_max_eff, 0),
    'components', v_components
  );
END;
$$;

-- 4. build_composite_part: atomic BOM consumption + composite production
-- Prevents double-allocation of shared components/replacements within one build.
CREATE OR REPLACE FUNCTION inventory.build_composite_part(
  p_composite_part_id uuid,
  p_quantity numeric DEFAULT 1,
  p_target_location_id uuid DEFAULT NULL,
  p_allow_replacements boolean DEFAULT true,
  p_source_location_id uuid DEFAULT NULL,
  p_notes text DEFAULT '',
  p_performed_by text DEFAULT 'human',
  p_dry_run boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = inventory, public, extensions
AS $$
DECLARE
  v_part record;
  v_bom_count integer;
  v_target_loc_id uuid;
  v_target_loc_code text;
  v_target_loc_path text;
  v_loc_count integer;
  v_bom record;
  v_cand record;
  v_stock record;
  v_needed numeric(14,4);
  v_take numeric(14,4);
  v_plan jsonb := '[]'::jsonb;
  v_used_replacements jsonb := '[]'::jsonb;
  v_shortages jsonb := '[]'::jsonb;
  v_build_id uuid;
  v_plan_item jsonb;
  v_low_stock jsonb := '[]'::jsonb;
  v_shortage_msg text;
  v_produce_res jsonb;
  v_step_avail numeric(14,4);
BEGIN
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Build quantity must be greater than zero';
  END IF;

  SELECT id, code, name, unit INTO v_part
  FROM inventory.parts
  WHERE id = p_composite_part_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Composite part not found: %', p_composite_part_id;
  END IF;

  SELECT count(*) INTO v_bom_count
  FROM inventory.bom_items
  WHERE parent_part_id = p_composite_part_id;
  IF v_bom_count = 0 THEN
    RAISE EXCEPTION 'Part % (%) has no BOM items defined', v_part.code, v_part.name;
  END IF;

  -- Resolve target location for the built composite part
  IF p_target_location_id IS NOT NULL THEN
    v_target_loc_id := p_target_location_id;
  ELSE
    SELECT count(*), (array_agg(location_id))[1]
    INTO v_loc_count, v_target_loc_id
    FROM inventory.stock_items
    WHERE part_id = p_composite_part_id AND quantity > 0;

    IF v_loc_count <> 1 THEN
      RAISE EXCEPTION 'Target location required for building %: currently stocked in % locations',
        v_part.code, v_loc_count;
    END IF;
  END IF;

  SELECT code, full_path INTO v_target_loc_code, v_target_loc_path
  FROM inventory.v_locations_tree
  WHERE id = v_target_loc_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target location not found: %', v_target_loc_id;
  END IF;

  -- Temporary stock ledger inside transaction to prevent double-allocating shared parts/replacements
  CREATE TEMP TABLE IF NOT EXISTS _build_stock_pool (
    part_id uuid NOT NULL,
    location_id uuid NOT NULL,
    remaining_qty numeric(14,4) NOT NULL,
    PRIMARY KEY (part_id, location_id)
  ) ON COMMIT DROP;
  TRUNCATE _build_stock_pool;

  INSERT INTO _build_stock_pool (part_id, location_id, remaining_qty)
  SELECT si.part_id, si.location_id, si.quantity
  FROM inventory.stock_items si
  WHERE si.quantity > 0
  ORDER BY si.part_id, si.location_id
  FOR UPDATE;

  -- Plan consumption for each BOM item
  FOR v_bom IN
    SELECT
      b.component_part_id,
      cp.code AS component_code,
      cp.name AS component_name,
      cp.unit AS component_unit,
      b.quantity AS qty_per_unit,
      b.allow_replacements AS bom_allow_replacements
    FROM inventory.bom_items b
    JOIN inventory.parts cp ON cp.id = b.component_part_id
    WHERE b.parent_part_id = p_composite_part_id
    ORDER BY cp.code ASC
  LOOP
    v_needed := v_bom.qty_per_unit * p_quantity;

    -- Candidate parts: exact component first (rank 0), then eligible replacements by priority
    FOR v_cand IN
      WITH candidates AS (
        SELECT
          v_bom.component_part_id AS cand_part_id,
          v_bom.component_code AS cand_code,
          v_bom.component_name AS cand_name,
          0 AS is_repl,
          0 AS prio
        UNION ALL
        SELECT
          r.replacement_part_id,
          r.replacement_code,
          r.replacement_name,
          1 AS is_repl,
          r.priority AS prio
        FROM inventory.v_part_replacements r
        WHERE r.part_id = v_bom.component_part_id
          AND p_allow_replacements
          AND v_bom.bom_allow_replacements
      )
      SELECT * FROM candidates
      ORDER BY is_repl ASC, prio ASC, cand_code ASC
    LOOP
      EXIT WHEN v_needed <= 0;

      FOR v_stock IN
        SELECT
          sp.part_id,
          sp.location_id,
          lt.code AS location_code,
          lt.full_path AS location_path,
          sp.remaining_qty,
          CASE
            WHEN p_source_location_id IS NOT NULL AND sp.location_id = p_source_location_id THEN 0
            WHEN p_source_location_id IS NOT NULL AND p_source_location_id = ANY(lt.ancestor_ids) THEN 1
            ELSE 2
          END AS loc_rank
        FROM _build_stock_pool sp
        JOIN inventory.v_locations_tree lt ON lt.id = sp.location_id
        WHERE sp.part_id = v_cand.cand_part_id AND sp.remaining_qty > 0
        ORDER BY loc_rank ASC, sp.remaining_qty DESC, lt.full_path ASC
      LOOP
        EXIT WHEN v_needed <= 0;
        v_take := LEAST(v_needed, v_stock.remaining_qty);

        UPDATE _build_stock_pool
        SET remaining_qty = remaining_qty - v_take
        WHERE part_id = v_stock.part_id AND location_id = v_stock.location_id;

        v_needed := v_needed - v_take;

        v_plan := v_plan || jsonb_build_array(
          jsonb_build_object(
            'bom_component_id', v_bom.component_part_id,
            'bom_component_code', v_bom.component_code,
            'consumed_part_id', v_cand.cand_part_id,
            'consumed_part_code', v_cand.cand_code,
            'consumed_part_name', v_cand.cand_name,
            'unit', v_bom.component_unit,
            'location_id', v_stock.location_id,
            'location_code', v_stock.location_code,
            'location_path', v_stock.location_path,
            'quantity', v_take,
            'is_replacement', (v_cand.is_repl = 1)
          )
        );

        IF v_cand.is_repl = 1 THEN
          v_used_replacements := v_used_replacements || jsonb_build_array(
            jsonb_build_object(
              'original_part_id', v_bom.component_part_id,
              'original_code', v_bom.component_code,
              'replacement_part_id', v_cand.cand_part_id,
              'replacement_code', v_cand.cand_code,
              'location_code', v_stock.location_code,
              'quantity', v_take
            )
          );
        END IF;
      END LOOP;
    END LOOP;

    IF v_needed > 0 THEN
      v_shortages := v_shortages || jsonb_build_array(
        jsonb_build_object(
          'component_part_id', v_bom.component_part_id,
          'component_code', v_bom.component_code,
          'component_name', v_bom.component_name,
          'unit', v_bom.component_unit,
          'required_qty', v_bom.qty_per_unit * p_quantity,
          'shortage_qty', v_needed
        )
      );
    END IF;
  END LOOP;

  IF jsonb_array_length(v_shortages) > 0 THEN
    IF p_dry_run THEN
      RETURN jsonb_build_object(
        'dry_run', true,
        'can_build', false,
        'composite_part_id', v_part.id,
        'composite_code', v_part.code,
        'composite_name', v_part.name,
        'quantity', p_quantity,
        'target_location_id', v_target_loc_id,
        'target_location_code', v_target_loc_code,
        'target_location_path', v_target_loc_path,
        'shortages', v_shortages,
        'consumption_plan', v_plan,
        'used_replacements', v_used_replacements
      );
    ELSE
      SELECT string_agg(
        format('%s (short %s %s)', s->>'component_code', s->>'shortage_qty', s->>'unit'),
        ', '
      )
      INTO v_shortage_msg
      FROM jsonb_array_elements(v_shortages) s;

      RAISE EXCEPTION 'Cannot build % x %: insufficient stock for %',
        p_quantity, v_part.code, v_shortage_msg;
    END IF;
  END IF;

  IF p_dry_run THEN
    RETURN jsonb_build_object(
      'dry_run', true,
      'can_build', true,
      'composite_part_id', v_part.id,
      'composite_code', v_part.code,
      'composite_name', v_part.name,
      'quantity', p_quantity,
      'target_location_id', v_target_loc_id,
      'target_location_code', v_target_loc_code,
      'target_location_path', v_target_loc_path,
      'shortages', '[]'::jsonb,
      'consumption_plan', v_plan,
      'used_replacements', v_used_replacements
    );
  END IF;

  -- Commit build record
  INSERT INTO inventory.stock_builds (
    composite_part_id, quantity_built, target_location_id, used_replacements, notes, performed_by
  )
  VALUES (
    v_part.id, p_quantity, v_target_loc_id, v_used_replacements,
    COALESCE(p_notes, ''), COALESCE(p_performed_by, 'human')
  )
  RETURNING id INTO v_build_id;

  -- Execute consumptions
  FOR v_plan_item IN SELECT * FROM jsonb_array_elements(v_plan)
  LOOP
    PERFORM inventory.adjust_stock(
      (v_plan_item->>'consumed_part_id')::uuid,
      (v_plan_item->>'location_id')::uuid,
      -((v_plan_item->>'quantity')::numeric),
      NULL,
      'build_consume',
      CASE
        WHEN (v_plan_item->>'is_replacement')::boolean THEN
          format('Build %s x %s (replacement for %s)', p_quantity, v_part.code, v_plan_item->>'bom_component_code')
        ELSE
          format('Build %s x %s', p_quantity, v_part.code)
      END,
      COALESCE(p_performed_by, 'human'),
      'build',
      v_build_id
    );
  END LOOP;

  -- Produce composite part
  v_produce_res := inventory.adjust_stock(
    v_part.id,
    v_target_loc_id,
    p_quantity,
    NULL,
    'build_produce',
    CASE
      WHEN btrim(COALESCE(p_notes, '')) <> '' THEN format('Built %s x %s: %s', p_quantity, v_part.code, p_notes)
      ELSE format('Built %s x %s', p_quantity, v_part.code)
    END,
    COALESCE(p_performed_by, 'human'),
    'build',
    v_build_id
  );

  -- Compute low-stock warnings among consumed parts
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'part_id', ps.id,
        'code', ps.code,
        'name', ps.name,
        'direct_stock', ps.direct_stock,
        'min_stock', ps.min_stock,
        'unit', ps.unit
      ) ORDER BY ps.code ASC
    ),
    '[]'::jsonb
  )
  INTO v_low_stock
  FROM inventory.v_part_stock_summary ps
  WHERE ps.is_low_stock = true
    AND ps.id IN (
      SELECT DISTINCT (el->>'consumed_part_id')::uuid
      FROM jsonb_array_elements(v_plan) el
    );

  RETURN jsonb_build_object(
    'dry_run', false,
    'can_build', true,
    'build_id', v_build_id,
    'composite_part_id', v_part.id,
    'composite_code', v_part.code,
    'composite_name', v_part.name,
    'quantity_built', p_quantity,
    'target_location_id', v_target_loc_id,
    'target_location_code', v_target_loc_code,
    'target_location_path', v_target_loc_path,
    'composite_new_location_quantity', v_produce_res->'new_quantity',
    'consumption_plan', v_plan,
    'used_replacements', v_used_replacements,
    'low_stock_warnings', v_low_stock
  );
END;
$$;

-- 5. receive_supply_order_item: receive items from a supply order into stock
CREATE OR REPLACE FUNCTION inventory.receive_supply_order_item(
  p_order_item_id uuid,
  p_quantity numeric,
  p_location_id uuid DEFAULT NULL,
  p_notes text DEFAULT '',
  p_performed_by text DEFAULT 'human'
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = inventory, public, extensions
AS $$
DECLARE
  v_item record;
  v_order record;
  v_loc_id uuid;
  v_adj_res jsonb;
  v_all_received boolean;
  v_any_received boolean;
  v_new_status text;
  v_new_item_qty numeric(14,4);
BEGIN
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Received quantity must be greater than zero';
  END IF;

  SELECT * INTO v_item
  FROM inventory.supply_order_items
  WHERE id = p_order_item_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Supply order item not found: %', p_order_item_id;
  END IF;

  SELECT * INTO v_order
  FROM inventory.supply_orders
  WHERE id = v_item.order_id
  FOR UPDATE;

  IF v_order.status = 'cancelled' THEN
    RAISE EXCEPTION 'Cannot receive items from cancelled order %', v_order.order_number;
  END IF;

  v_loc_id := COALESCE(p_location_id, v_item.target_location_id);
  IF v_loc_id IS NULL THEN
    RAISE EXCEPTION 'Target location is required to receive supply order item %', p_order_item_id;
  END IF;

  UPDATE inventory.supply_order_items
  SET
    quantity_received = quantity_received + p_quantity,
    target_location_id = COALESCE(target_location_id, v_loc_id)
  WHERE id = p_order_item_id
  RETURNING quantity_received INTO v_new_item_qty;

  v_adj_res := inventory.adjust_stock(
    v_item.part_id,
    v_loc_id,
    p_quantity,
    NULL,
    'order_receive',
    CASE
      WHEN btrim(COALESCE(p_notes, '')) <> '' THEN format('Order %s: %s', v_order.order_number, p_notes)
      ELSE format('Received from order %s', v_order.order_number)
    END,
    COALESCE(p_performed_by, 'human'),
    'supply_order',
    v_order.id
  );

  SELECT
    bool_and(quantity_received >= quantity_ordered),
    bool_or(quantity_received > 0)
  INTO v_all_received, v_any_received
  FROM inventory.supply_order_items
  WHERE order_id = v_order.id;

  IF v_all_received THEN
    v_new_status := 'received';
  ELSIF v_any_received THEN
    v_new_status := 'partially_received';
  ELSE
    v_new_status := v_order.status;
  END IF;

  UPDATE inventory.supply_orders
  SET
    status = v_new_status,
    received_date = CASE WHEN v_new_status = 'received' THEN COALESCE(received_date, current_date) ELSE received_date END,
    updated_at = now()
  WHERE id = v_order.id;

  RETURN jsonb_build_object(
    'order_id', v_order.id,
    'order_number', v_order.order_number,
    'order_status', v_new_status,
    'order_item_id', p_order_item_id,
    'quantity_ordered', v_item.quantity_ordered,
    'quantity_received', v_new_item_qty,
    'stock_update', v_adj_res
  );
END;
$$;

-- 6. search_parts_ranked: fuzzy + exact ranked search with stock rollup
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

-- 7. set_part_parameters: atomically set/unset typed parameter values on a part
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
