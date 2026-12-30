-- Self-contained transactional SQL test suite (works on an empty or populated DB; rolls back all mutations)
\set ON_ERROR_STOP on
BEGIN;

-- 0. Insert temporary fixtures (rolled back at end of script)
DO $$
DECLARE
  c_elec uuid; c_ics uuid; c_gpio uuid; c_pass uuid; c_res uuid; c_dio uuid;
  c_semi uuid; c_trans uuid; c_emech uuid; c_relays uuid; c_conn uuid; c_pcbs uuid;
  c_asm uuid; c_rboards uuid;
  l_ws uuid; l_sa uuid; l_a1 uuid; l_a2 uuid;
  l_sb uuid; l_b1 uuid; l_b2 uuid; l_fin uuid; l_boards uuid;
  p_mcp uuid; p_srd uuid; p_g5le uuid; p_1n4148 uuid; p_1n4148w uuid;
  p_2n2222 uuid; p_bc547 uuid; p_r1k uuid; p_term uuid; p_pcb uuid; p_board uuid;
  s_lcsc uuid; o_po1 uuid;
BEGIN
  INSERT INTO inventory.categories (slug, name) VALUES ('t-electronics', 'Electronics') RETURNING id INTO c_elec;
  INSERT INTO inventory.categories (slug, name, parent_id) VALUES ('t-ics', 'ICs', c_elec) RETURNING id INTO c_ics;
  INSERT INTO inventory.categories (slug, name, parent_id) VALUES ('t-gpio-expanders', 'GPIO Expanders', c_ics) RETURNING id INTO c_gpio;
  INSERT INTO inventory.categories (slug, name, parent_id) VALUES ('t-passives', 'Passives', c_elec) RETURNING id INTO c_pass;
  INSERT INTO inventory.categories (slug, name, parent_id) VALUES ('t-resistors', 'Resistors', c_pass) RETURNING id INTO c_res;
  INSERT INTO inventory.categories (slug, name, parent_id) VALUES ('t-diodes', 'Diodes', c_pass) RETURNING id INTO c_dio;
  INSERT INTO inventory.categories (slug, name, parent_id) VALUES ('t-semiconductors', 'Semiconductors', c_elec) RETURNING id INTO c_semi;
  INSERT INTO inventory.categories (slug, name, parent_id) VALUES ('t-transistors', 'Transistors', c_semi) RETURNING id INTO c_trans;
  INSERT INTO inventory.categories (slug, name, parent_id) VALUES ('t-electromechanical', 'Electromechanical', c_elec) RETURNING id INTO c_emech;
  INSERT INTO inventory.categories (slug, name, parent_id) VALUES ('t-relays', 'Relays', c_emech) RETURNING id INTO c_relays;
  INSERT INTO inventory.categories (slug, name, parent_id) VALUES ('t-connectors', 'Connectors', c_emech) RETURNING id INTO c_conn;
  INSERT INTO inventory.categories (slug, name, parent_id) VALUES ('t-pcbs', 'Bare PCBs', c_elec) RETURNING id INTO c_pcbs;
  INSERT INTO inventory.categories (slug, name) VALUES ('t-assemblies', 'Assemblies') RETURNING id INTO c_asm;
  INSERT INTO inventory.categories (slug, name, parent_id) VALUES ('t-relay-boards', 'Relay Boards', c_asm) RETURNING id INTO c_rboards;

  INSERT INTO inventory.locations (code, name, location_type) VALUES ('T-WS', 'Workshop', 'room') RETURNING id INTO l_ws;
  INSERT INTO inventory.locations (code, name, parent_id, location_type) VALUES ('T-SHELF-A', 'Shelf A', l_ws, 'shelf') RETURNING id INTO l_sa;
  INSERT INTO inventory.locations (code, name, parent_id, location_type) VALUES ('T-A1', 'Box A1', l_sa, 'box') RETURNING id INTO l_a1;
  INSERT INTO inventory.locations (code, name, parent_id, location_type) VALUES ('T-A2', 'Box A2', l_sa, 'box') RETURNING id INTO l_a2;
  INSERT INTO inventory.locations (code, name, parent_id, location_type) VALUES ('T-SHELF-B', 'Shelf B', l_ws, 'shelf') RETURNING id INTO l_sb;
  INSERT INTO inventory.locations (code, name, parent_id, location_type) VALUES ('T-B1', 'Passives Organizer', l_sb, 'organizer') RETURNING id INTO l_b1;
  INSERT INTO inventory.locations (code, name, parent_id, location_type) VALUES ('T-B2', 'Relays & Connectors', l_sb, 'bin') RETURNING id INTO l_b2;
  INSERT INTO inventory.locations (code, name, location_type) VALUES ('T-FINISHED', 'Finished Goods', 'cabinet') RETURNING id INTO l_fin;
  INSERT INTO inventory.locations (code, name, parent_id, location_type) VALUES ('T-BOARDS', 'Completed Boards Bin', l_fin, 'bin') RETURNING id INTO l_boards;

  INSERT INTO inventory.parts (code, name, category_id, unit, min_stock) VALUES ('T-MCP23017-E/SP', 'MCP23017 16-Bit I2C GPIO Expander', c_gpio, 'pcs', 2) RETURNING id INTO p_mcp;
  INSERT INTO inventory.parts (code, name, category_id, unit, min_stock) VALUES ('T-SRD-05VDC-SL-C', 'Songle 5V SPDT Relay', c_relays, 'pcs', 8) RETURNING id INTO p_srd;
  INSERT INTO inventory.parts (code, name, category_id, unit, min_stock) VALUES ('T-G5LE-1-DC5', 'Omron 5V SPDT Relay', c_relays, 'pcs', 4) RETURNING id INTO p_g5le;
  INSERT INTO inventory.parts (code, name, category_id, unit, min_stock) VALUES ('T-1N4148', '1N4148 Diode DO-35', c_dio, 'pcs', 20) RETURNING id INTO p_1n4148;
  INSERT INTO inventory.parts (code, name, category_id, unit, min_stock) VALUES ('T-1N4148W', '1N4148W Diode SOD-123', c_dio, 'pcs', 20) RETURNING id INTO p_1n4148w;
  INSERT INTO inventory.parts (code, name, category_id, unit, min_stock) VALUES ('T-2N2222A', '2N2222A NPN Transistor', c_trans, 'pcs', 10) RETURNING id INTO p_2n2222;
  INSERT INTO inventory.parts (code, name, category_id, unit, min_stock) VALUES ('T-BC547B', 'BC547B NPN Transistor', c_trans, 'pcs', 10) RETURNING id INTO p_bc547;
  INSERT INTO inventory.parts (code, name, category_id, unit, min_stock) VALUES ('T-RES-1K-0603', '1k 0603 Resistor', c_res, 'pcs', 30) RETURNING id INTO p_r1k;
  INSERT INTO inventory.parts (code, name, category_id, unit, min_stock) VALUES ('T-TERM-3P-5MM', '3-Pin Screw Terminal', c_conn, 'pcs', 8) RETURNING id INTO p_term;
  INSERT INTO inventory.parts (code, name, category_id, unit, min_stock) VALUES ('T-PCB-RELAY-V4', 'V4 Relay Bare PCB', c_pcbs, 'pcs', 2) RETURNING id INTO p_pcb;
  INSERT INTO inventory.parts (code, name, category_id, unit, is_composite, min_stock) VALUES ('T-V4-RELAY-BOARD', 'V4 4-Channel Relay Board', c_rboards, 'pcs', true, 1) RETURNING id INTO p_board;

  INSERT INTO inventory.part_replacements (part_id, replacement_part_id, bidirectional, priority, notes) VALUES
    (p_srd, p_g5le, true, 10, 'Bidirectional relay drop-in'),
    (p_1n4148, p_1n4148w, false, 20, 'One-way SMD substitute'),
    (p_2n2222, p_bc547, true, 20, 'Low-current NPN substitute');

  INSERT INTO inventory.bom_items (parent_part_id, component_part_id, quantity, reference_designators, allow_replacements) VALUES
    (p_board, p_pcb, 1, 'PCB1', false),
    (p_board, p_srd, 4, 'K1-K4', true),
    (p_board, p_1n4148, 4, 'D1-D4', true),
    (p_board, p_2n2222, 4, 'Q1-Q4', true),
    (p_board, p_r1k, 4, 'R1-R4', true),
    (p_board, p_term, 4, 'J1-J4', false);

  PERFORM inventory.adjust_stock(p_mcp, l_a1, 4, NULL, 'receive', 'Fixture stock', 'test');
  PERFORM inventory.adjust_stock(p_srd, l_b2, 6, NULL, 'receive', 'Fixture stock', 'test');
  PERFORM inventory.adjust_stock(p_g5le, l_b2, 4, NULL, 'receive', 'Fixture stock', 'test');
  PERFORM inventory.adjust_stock(p_1n4148, l_b1, 50, NULL, 'receive', 'Fixture stock', 'test');
  PERFORM inventory.adjust_stock(p_1n4148w, l_b1, 30, NULL, 'receive', 'Fixture stock', 'test');
  PERFORM inventory.adjust_stock(p_2n2222, l_b1, 25, NULL, 'receive', 'Fixture stock', 'test');
  PERFORM inventory.adjust_stock(p_bc547, l_b1, 20, NULL, 'receive', 'Fixture stock', 'test');
  PERFORM inventory.adjust_stock(p_r1k, l_b1, 80, NULL, 'receive', 'Fixture stock', 'test');
  PERFORM inventory.adjust_stock(p_term, l_b2, 12, NULL, 'receive', 'Fixture stock', 'test');
  PERFORM inventory.adjust_stock(p_pcb, l_a2, 3, NULL, 'receive', 'Fixture stock', 'test');
  PERFORM inventory.adjust_stock(p_board, l_boards, 1, NULL, 'receive', 'Fixture stock', 'test');

  INSERT INTO inventory.suppliers (code, name) VALUES ('T-LCSC', 'LCSC Test') RETURNING id INTO s_lcsc;
  INSERT INTO inventory.supply_orders (order_number, supplier_id, status) VALUES ('T-PO-001', s_lcsc, 'ordered') RETURNING id INTO o_po1;
  INSERT INTO inventory.supply_order_items (order_id, part_id, quantity_ordered, target_location_id) VALUES
    (o_po1, p_srd, 20, l_b2),
    (o_po1, p_term, 16, l_b2);
END $$;

-- 1. Cycle detection: category
DO $$
DECLARE
  v_elec uuid; v_gpio uuid; v_failed boolean := false;
BEGIN
  SELECT id INTO v_elec FROM inventory.categories WHERE slug = 't-electronics';
  SELECT id INTO v_gpio FROM inventory.categories WHERE slug = 't-gpio-expanders';
  BEGIN
    UPDATE inventory.categories SET parent_id = v_gpio WHERE id = v_elec;
  EXCEPTION WHEN OTHERS THEN
    v_failed := true;
  END;
  ASSERT v_failed, 'Expected circular category update to fail';
  RAISE NOTICE 'PASS: category cycle prevention';
END $$;

-- 2. Cycle detection: location
DO $$
DECLARE
  v_ws uuid; v_a1 uuid; v_failed boolean := false;
BEGIN
  SELECT id INTO v_ws FROM inventory.locations WHERE code = 'T-WS';
  SELECT id INTO v_a1 FROM inventory.locations WHERE code = 'T-A1';
  BEGIN
    UPDATE inventory.locations SET parent_id = v_a1 WHERE id = v_ws;
  EXCEPTION WHEN OTHERS THEN
    v_failed := true;
  END;
  ASSERT v_failed, 'Expected circular location update to fail';
  RAISE NOTICE 'PASS: location cycle prevention';
END $$;

-- 3. Cycle detection: BOM
DO $$
DECLARE
  v_board uuid; v_pcb uuid; v_failed boolean := false;
BEGIN
  SELECT id INTO v_board FROM inventory.parts WHERE code = 'T-V4-RELAY-BOARD';
  SELECT id INTO v_pcb FROM inventory.parts WHERE code = 'T-PCB-RELAY-V4';
  BEGIN
    INSERT INTO inventory.bom_items (parent_part_id, component_part_id, quantity)
    VALUES (v_pcb, v_board, 1);
  EXCEPTION WHEN OTHERS THEN
    v_failed := true;
  END;
  ASSERT v_failed, 'Expected circular BOM insert to fail';
  RAISE NOTICE 'PASS: BOM cycle prevention';
END $$;

-- 4. adjust_stock (receive, consume, exact set, negative rejected)
DO $$
DECLARE
  v_mcp uuid; v_a1 uuid; v_res jsonb; v_failed boolean := false;
BEGIN
  SELECT id INTO v_mcp FROM inventory.parts WHERE code = 'T-MCP23017-E/SP';
  SELECT id INTO v_a1 FROM inventory.locations WHERE code = 'T-A1';

  v_res := inventory.adjust_stock(v_mcp, v_a1, 10, NULL, 'receive', 'Test buy');
  ASSERT (v_res->>'new_quantity')::numeric = 14, 'Expected 14 after +10';

  v_res := inventory.adjust_stock(v_mcp, v_a1, -4, NULL, 'consume', 'Test use');
  ASSERT (v_res->>'new_quantity')::numeric = 10, 'Expected 10 after -4';

  v_res := inventory.adjust_stock(v_mcp, v_a1, NULL, 7, 'adjust', 'Test recount');
  ASSERT (v_res->>'new_quantity')::numeric = 7, 'Expected 7 after set exact';
  ASSERT (v_res->>'delta')::numeric = -3, 'Expected delta -3';

  BEGIN
    PERFORM inventory.adjust_stock(v_mcp, v_a1, -8, NULL, 'consume', 'Too much');
  EXCEPTION WHEN OTHERS THEN
    v_failed := true;
  END;
  ASSERT v_failed, 'Expected negative stock adjustment to fail';
  RAISE NOTICE 'PASS: adjust_stock operations and negative guard';
END $$;

-- 5. move_stock
DO $$
DECLARE
  v_mcp uuid; v_a1 uuid; v_a2 uuid; v_res jsonb; v_failed boolean := false;
BEGIN
  SELECT id INTO v_mcp FROM inventory.parts WHERE code = 'T-MCP23017-E/SP';
  SELECT id INTO v_a1 FROM inventory.locations WHERE code = 'T-A1';
  SELECT id INTO v_a2 FROM inventory.locations WHERE code = 'T-A2';

  v_res := inventory.move_stock(v_mcp, v_a1, v_a2, 3, 'Relocate test');
  ASSERT (v_res->>'from_new_quantity')::numeric = 4, 'Expected 4 left in T-A1';
  ASSERT (v_res->>'to_new_quantity')::numeric = 3, 'Expected 3 in T-A2';

  BEGIN
    PERFORM inventory.move_stock(v_mcp, v_a1, v_a2, 99, 'Over-move');
  EXCEPTION WHEN OTHERS THEN
    v_failed := true;
  END;
  ASSERT v_failed, 'Expected over-move to fail';
  RAISE NOTICE 'PASS: move_stock and over-move guard';
END $$;

-- 6. Replacements symmetry check
DO $$
DECLARE
  v_srd uuid; v_g5le uuid; v_d uuid; v_dw uuid; v_cnt integer;
BEGIN
  SELECT id INTO v_srd FROM inventory.parts WHERE code = 'T-SRD-05VDC-SL-C';
  SELECT id INTO v_g5le FROM inventory.parts WHERE code = 'T-G5LE-1-DC5';
  SELECT id INTO v_d FROM inventory.parts WHERE code = 'T-1N4148';
  SELECT id INTO v_dw FROM inventory.parts WHERE code = 'T-1N4148W';

  SELECT count(*) INTO v_cnt FROM inventory.v_part_replacements
  WHERE part_id = v_g5le AND replacement_part_id = v_srd;
  ASSERT v_cnt = 1, 'Expected reverse replacement for bidirectional relay';

  SELECT count(*) INTO v_cnt FROM inventory.v_part_replacements
  WHERE part_id = v_d AND replacement_part_id = v_dw;
  ASSERT v_cnt = 1, 'Expected forward replacement for directional diode';

  SELECT count(*) INTO v_cnt FROM inventory.v_part_replacements
  WHERE part_id = v_dw AND replacement_part_id = v_d;
  ASSERT v_cnt = 0, 'Did NOT expect reverse replacement for directional diode';
  RAISE NOTICE 'PASS: symmetric & directional replacements';
END $$;

-- 7. check_build_availability & build_composite_part (direct + replacement fallback + shortage)
DO $$
DECLARE
  v_board uuid; v_boards uuid; v_srd uuid; v_g5le uuid;
  v_chk jsonb; v_dry jsonb; v_b1 jsonb; v_b2 jsonb;
  v_srd_qty numeric; v_g5le_qty numeric; v_board_qty numeric;
  v_failed boolean := false;
BEGIN
  SELECT id INTO v_board FROM inventory.parts WHERE code = 'T-V4-RELAY-BOARD';
  SELECT id INTO v_boards FROM inventory.locations WHERE code = 'T-BOARDS';
  SELECT id INTO v_srd FROM inventory.parts WHERE code = 'T-SRD-05VDC-SL-C';
  SELECT id INTO v_g5le FROM inventory.parts WHERE code = 'T-G5LE-1-DC5';

  v_chk := inventory.check_build_availability(v_board, 1, true);
  ASSERT (v_chk->>'can_build_direct')::boolean = true, 'Expected can_build_direct=true';
  ASSERT (v_chk->>'max_buildable_direct')::numeric = 1, 'Expected max_buildable_direct=1';
  ASSERT (v_chk->>'max_buildable_with_replacements')::numeric = 2, 'Expected max_buildable_with_replacements=2';

  v_dry := inventory.build_composite_part(v_board, 1, v_boards, true, NULL, 'Dry run', 'test', true);
  ASSERT (v_dry->>'dry_run')::boolean = true AND (v_dry->>'can_build')::boolean = true, 'Expected dry run OK';
  SELECT quantity INTO v_srd_qty FROM inventory.stock_items WHERE part_id = v_srd;
  ASSERT v_srd_qty = 6, 'Dry run must not consume T-SRD-05VDC-SL-C';

  v_b1 := inventory.build_composite_part(v_board, 1, v_boards, true, NULL, 'Build 1', 'test', false);
  ASSERT jsonb_array_length(v_b1->'used_replacements') = 0, 'Build 1 should not need replacements';
  SELECT quantity INTO v_srd_qty FROM inventory.stock_items WHERE part_id = v_srd;
  ASSERT v_srd_qty = 2, 'Expected 2 T-SRD-05VDC-SL-C remaining after build 1';

  v_b2 := inventory.build_composite_part(v_board, 1, v_boards, true, NULL, 'Build 2', 'test', false);
  ASSERT jsonb_array_length(v_b2->'used_replacements') = 1, 'Build 2 should use replacement T-G5LE-1-DC5';
  SELECT quantity INTO v_srd_qty FROM inventory.stock_items WHERE part_id = v_srd;
  SELECT quantity INTO v_g5le_qty FROM inventory.stock_items WHERE part_id = v_g5le;
  SELECT quantity INTO v_board_qty FROM inventory.stock_items WHERE part_id = v_board AND location_id = v_boards;
  ASSERT v_srd_qty = 0, 'Expected 0 T-SRD-05VDC-SL-C remaining';
  ASSERT v_g5le_qty = 2, 'Expected 2 T-G5LE-1-DC5 remaining';
  ASSERT v_board_qty = 3, 'Expected 3 T-V4-RELAY-BOARD in T-BOARDS';

  BEGIN
    PERFORM inventory.build_composite_part(v_board, 1, v_boards, true, NULL, 'Build 3', 'test', false);
  EXCEPTION WHEN OTHERS THEN
    v_failed := true;
  END;
  ASSERT v_failed, 'Expected build 3 to fail due to relay shortage';
  RAISE NOTICE 'PASS: check_build_availability and build_composite_part with replacements';
END $$;

-- 8. receive_supply_order_item status progression
DO $$
DECLARE
  v_order_id uuid; v_item1 uuid; v_item2 uuid; v_res jsonb;
BEGIN
  SELECT id INTO v_order_id FROM inventory.supply_orders WHERE order_number = 'T-PO-001';
  SELECT oi.id INTO v_item1 FROM inventory.supply_order_items oi
    JOIN inventory.parts p ON p.id = oi.part_id
    WHERE oi.order_id = v_order_id AND p.code = 'T-SRD-05VDC-SL-C';
  SELECT oi.id INTO v_item2 FROM inventory.supply_order_items oi
    JOIN inventory.parts p ON p.id = oi.part_id
    WHERE oi.order_id = v_order_id AND p.code = 'T-TERM-3P-5MM';

  v_res := inventory.receive_supply_order_item(v_item1, 10, NULL, 'Partial shipment', 'test');
  ASSERT (v_res->>'order_status') = 'partially_received', 'Expected partially_received';

  v_res := inventory.receive_supply_order_item(v_item1, 10, NULL, 'Rest of relays', 'test');
  ASSERT (v_res->>'order_status') = 'partially_received', 'Expected still partially_received';

  v_res := inventory.receive_supply_order_item(v_item2, 16, NULL, 'Terminals arrived', 'test');
  ASSERT (v_res->>'order_status') = 'received', 'Expected received';
  RAISE NOTICE 'PASS: receive_supply_order_item status progression';
END $$;

-- 9. search_parts_ranked fuzzy typo match (T-MCP23027 -> T-MCP23017-E/SP)
DO $$
DECLARE
  v_res jsonb;
BEGIN
  v_res := inventory.search_parts_ranked('T-MCP23027', NULL, false, 5);
  ASSERT jsonb_array_length(v_res) >= 1, 'Expected fuzzy hit for T-MCP23027';
  ASSERT (v_res->0->>'code') = 'T-MCP23017-E/SP', 'Expected T-MCP23017-E/SP as top fuzzy match';
  RAISE NOTICE 'PASS: search_parts_ranked fuzzy match (T-MCP23027 -> %)', v_res->0->>'code';
END $$;

-- 10. Category parameters, inheritance, override, typing, validation, search & orphan preservation
DO $$
DECLARE
  v_elec uuid; v_res_cat uuid; v_relays_cat uuid;
  v_r1k uuid; v_srd uuid;
  v_p_mount uuid; v_p_val uuid; v_p_tol uuid; v_p_rohs uuid; v_p_override uuid;
  v_cnt integer; v_res jsonb; v_search jsonb;
  v_failed boolean;
  v_num numeric; v_bool boolean; v_is_orph boolean;
BEGIN
  SELECT id INTO v_elec FROM inventory.categories WHERE slug = 't-electronics';
  SELECT id INTO v_res_cat FROM inventory.categories WHERE slug = 't-resistors';
  SELECT id INTO v_relays_cat FROM inventory.categories WHERE slug = 't-relays';
  SELECT id INTO v_r1k FROM inventory.parts WHERE code = 'T-RES-1K-0603';
  SELECT id INTO v_srd FROM inventory.parts WHERE code = 'T-SRD-05VDC-SL-C';

  -- Inherited parameter on parent category
  INSERT INTO inventory.category_parameters (category_id, key, name, data_type, choices, sort_order)
  VALUES (v_elec, 'mount', 'Mount Type', 'enum', ARRAY['SMD','THT','Module'], 10)
  RETURNING id INTO v_p_mount;

  -- Child-specific parameters
  INSERT INTO inventory.category_parameters (category_id, key, name, data_type, unit, sort_order)
  VALUES (v_res_cat, 'resistance', 'Resistance', 'number', 'ohm', 20)
  RETURNING id INTO v_p_val;

  INSERT INTO inventory.category_parameters (category_id, key, name, data_type, unit, sort_order)
  VALUES (v_res_cat, 'tolerance', 'Tolerance', 'text', '%', 30)
  RETURNING id INTO v_p_tol;

  INSERT INTO inventory.category_parameters (category_id, key, name, data_type, sort_order)
  VALUES (v_res_cat, 'rohs', 'RoHS Compliant', 'boolean', 40)
  RETURNING id INTO v_p_rohs;

  -- Override parent 'mount' default on child category
  INSERT INTO inventory.category_parameters (category_id, key, name, data_type, choices, default_value, sort_order)
  VALUES (v_res_cat, 'mount', 'Mount Type (Resistor)', 'enum', ARRAY['SMD','THT'], 'SMD', 10)
  RETURNING id INTO v_p_override;

  -- Check inheritance & override resolution
  SELECT count(*) INTO v_cnt FROM inventory.v_category_parameters WHERE category_id = v_res_cat;
  ASSERT v_cnt = 4, format('Expected 4 effective parameters on t-resistors, got %s', v_cnt);

  SELECT count(*) INTO v_cnt FROM inventory.v_category_parameters
  WHERE category_id = v_res_cat AND key = 'mount' AND parameter_id = v_p_override AND is_inherited = false;
  ASSERT v_cnt = 1, 'Expected child mount parameter to override parent';

  -- Set typed values via RPC (including coercion from string for boolean)
  v_res := inventory.set_part_parameters(v_r1k, '{"resistance": 1000, "mount": "SMD", "rohs": "yes", "tolerance": "1%"}'::jsonb, false);
  SELECT value_num INTO v_num FROM inventory.part_parameters WHERE part_id = v_r1k AND parameter_id = v_p_val;
  SELECT value_bool INTO v_bool FROM inventory.part_parameters WHERE part_id = v_r1k AND parameter_id = v_p_rohs;
  ASSERT v_num = 1000, format('Expected numeric 1000, got %s', v_num);
  ASSERT v_bool = true, 'Expected boolean true from "yes"';

  -- Search by parameter value
  v_search := inventory.search_parts_ranked('1000', v_res_cat, false, 5);
  ASSERT jsonb_array_length(v_search) >= 1 AND (v_search->0->>'code') = 'T-RES-1K-0603',
    'Expected search_parts_ranked to find T-RES-1K-0603 by parameter value 1000';

  -- Reject invalid enum value
  v_failed := false;
  BEGIN
    PERFORM inventory.set_part_parameters(v_r1k, '{"mount": "GLUED"}'::jsonb, false);
  EXCEPTION WHEN OTHERS THEN v_failed := true; END;
  ASSERT v_failed, 'Expected invalid enum value to fail';

  -- Reject non-numeric value
  v_failed := false;
  BEGIN
    PERFORM inventory.set_part_parameters(v_r1k, '{"resistance": "abc"}'::jsonb, false);
  EXCEPTION WHEN OTHERS THEN v_failed := true; END;
  ASSERT v_failed, 'Expected non-numeric value to fail';

  -- Reject assigning parameter from unrelated category
  v_failed := false;
  BEGIN
    INSERT INTO inventory.part_parameters (part_id, parameter_id, value_text)
    VALUES (v_srd, v_p_val, '470');
  EXCEPTION WHEN OTHERS THEN v_failed := true; END;
  ASSERT v_failed, 'Expected unrelated category parameter insert to fail';

  -- Unset single parameter via null
  PERFORM inventory.set_part_parameters(v_r1k, '{"tolerance": null}'::jsonb, false);
  SELECT count(*) INTO v_cnt FROM inventory.part_parameters WHERE part_id = v_r1k AND parameter_id = v_p_tol;
  ASSERT v_cnt = 0, 'Expected tolerance row deleted when set to null';

  -- Zero-data-loss when moving a part to another category
  UPDATE inventory.parts SET category_id = v_relays_cat WHERE id = v_r1k;
  SELECT count(*) INTO v_cnt FROM inventory.part_parameters WHERE part_id = v_r1k AND parameter_id = v_p_val;
  ASSERT v_cnt = 1, 'Expected stored resistance value to survive category move';

  SELECT is_orphaned INTO v_is_orph FROM inventory.v_part_effective_parameters
  WHERE part_id = v_r1k AND parameter_id = v_p_val;
  ASSERT v_is_orph = true, 'Expected moved parameter to show as is_orphaned=true in v_part_effective_parameters';

  -- Check defined_depth metadata and image_url resolution on v_part_stock_summary
  SELECT parameters INTO v_res FROM inventory.v_part_stock_summary WHERE id = v_r1k;
  ASSERT (v_res->'resistance'->>'defined_depth')::integer = 2,
    format('Expected defined_depth=2 for resistance, got %s', v_res->'resistance');

  INSERT INTO inventory.part_links (part_id, link_type, title, url)
  VALUES (v_r1k, 'external', 'Auto photo', 'https://example.com/resistor.png');
  INSERT INTO inventory.part_links (part_id, link_type, title, url)
  VALUES (v_r1k, 'image', 'Explicit image', 'https://example.com/media/12345');

  PERFORM 1 FROM inventory.v_part_stock_summary
  WHERE id = v_r1k AND image_url = 'https://example.com/media/12345';
  ASSERT FOUND, 'Expected explicit link_type=image URL to win in v_part_stock_summary.image_url';

  PERFORM 1 FROM inventory.v_part_stock_summary
  WHERE id = v_srd AND image_url IS NULL;
  ASSERT FOUND, 'Expected NULL image_url when part has no image links';

  RAISE NOTICE 'PASS: category parameters, inheritance, typing, validation, search, orphan preservation, and image_url';
END $$;

ROLLBACK;
