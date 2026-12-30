-- Generic Inventory Management System - Schema Definition
-- PostgreSQL 16 + PostgREST v12

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE SCHEMA IF NOT EXISTS inventory;

-- Shared updated_at trigger function
CREATE OR REPLACE FUNCTION inventory.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- 1. Hierarchical categories
CREATE TABLE inventory.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (btrim(slug) <> ''),
  name text NOT NULL CHECK (btrim(name) <> ''),
  parent_id uuid REFERENCES inventory.categories(id) ON DELETE SET NULL,
  description text NOT NULL DEFAULT '',
  attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT categories_not_self_parent CHECK (parent_id IS NULL OR parent_id <> id)
);

CREATE INDEX idx_categories_parent ON inventory.categories(parent_id);
CREATE TRIGGER trg_categories_updated_at
  BEFORE UPDATE ON inventory.categories
  FOR EACH ROW EXECUTE FUNCTION inventory.set_updated_at();

-- 2. Parts catalog
CREATE TABLE inventory.parts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (btrim(code) <> ''),
  name text NOT NULL CHECK (btrim(name) <> ''),
  description text NOT NULL DEFAULT '',
  category_id uuid REFERENCES inventory.categories(id) ON DELETE SET NULL,
  unit text NOT NULL DEFAULT 'pcs' CHECK (btrim(unit) <> ''),
  is_composite boolean NOT NULL DEFAULT false,
  min_stock numeric(14,4) NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
  tags text[] NOT NULL DEFAULT '{}'::text[],
  attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_parts_category ON inventory.parts(category_id);
CREATE INDEX idx_parts_code_trgm ON inventory.parts USING gin (code gin_trgm_ops);
CREATE INDEX idx_parts_name_trgm ON inventory.parts USING gin (name gin_trgm_ops);
CREATE INDEX idx_parts_tags ON inventory.parts USING gin (tags);
CREATE INDEX idx_parts_attributes ON inventory.parts USING gin (attributes);
CREATE TRIGGER trg_parts_updated_at
  BEFORE UPDATE ON inventory.parts
  FOR EACH ROW EXECUTE FUNCTION inventory.set_updated_at();

-- 3. Bill of materials for composite parts
CREATE TABLE inventory.bom_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_part_id uuid NOT NULL REFERENCES inventory.parts(id) ON DELETE CASCADE,
  component_part_id uuid NOT NULL REFERENCES inventory.parts(id) ON DELETE RESTRICT,
  quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
  reference_designators text NOT NULL DEFAULT '',
  allow_replacements boolean NOT NULL DEFAULT true,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bom_items_unique_pair UNIQUE (parent_part_id, component_part_id),
  CONSTRAINT bom_items_not_self CHECK (parent_part_id <> component_part_id)
);

CREATE INDEX idx_bom_items_parent ON inventory.bom_items(parent_part_id);
CREATE INDEX idx_bom_items_component ON inventory.bom_items(component_part_id);

-- 4. Part replacements / substitutes
CREATE TABLE inventory.part_replacements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  part_id uuid NOT NULL REFERENCES inventory.parts(id) ON DELETE CASCADE,
  replacement_part_id uuid NOT NULL REFERENCES inventory.parts(id) ON DELETE CASCADE,
  bidirectional boolean NOT NULL DEFAULT true,
  priority integer NOT NULL DEFAULT 100,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT part_replacements_not_self CHECK (part_id <> replacement_part_id),
  CONSTRAINT part_replacements_unique_pair UNIQUE (part_id, replacement_part_id)
);

CREATE INDEX idx_part_replacements_part ON inventory.part_replacements(part_id);
CREATE INDEX idx_part_replacements_repl ON inventory.part_replacements(replacement_part_id);

-- 5. Hierarchical storage locations
CREATE TABLE inventory.locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (btrim(code) <> ''),
  name text NOT NULL CHECK (btrim(name) <> ''),
  parent_id uuid REFERENCES inventory.locations(id) ON DELETE SET NULL,
  location_type text NOT NULL DEFAULT 'bin' CHECK (btrim(location_type) <> ''),
  description text NOT NULL DEFAULT '',
  attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT locations_not_self_parent CHECK (parent_id IS NULL OR parent_id <> id)
);

CREATE INDEX idx_locations_parent ON inventory.locations(parent_id);
CREATE INDEX idx_locations_name_trgm ON inventory.locations USING gin (name gin_trgm_ops);
CREATE TRIGGER trg_locations_updated_at
  BEFORE UPDATE ON inventory.locations
  FOR EACH ROW EXECUTE FUNCTION inventory.set_updated_at();

-- 6. Current stock per part & location
CREATE TABLE inventory.stock_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  part_id uuid NOT NULL REFERENCES inventory.parts(id) ON DELETE CASCADE,
  location_id uuid NOT NULL REFERENCES inventory.locations(id) ON DELETE RESTRICT,
  quantity numeric(14,4) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  notes text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stock_items_unique_part_loc UNIQUE (part_id, location_id)
);

CREATE INDEX idx_stock_items_part ON inventory.stock_items(part_id);
CREATE INDEX idx_stock_items_location ON inventory.stock_items(location_id);
CREATE TRIGGER trg_stock_items_updated_at
  BEFORE UPDATE ON inventory.stock_items
  FOR EACH ROW EXECUTE FUNCTION inventory.set_updated_at();

-- 7. Composite build records
CREATE TABLE inventory.stock_builds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  composite_part_id uuid NOT NULL REFERENCES inventory.parts(id) ON DELETE RESTRICT,
  quantity_built numeric(14,4) NOT NULL CHECK (quantity_built > 0),
  target_location_id uuid NOT NULL REFERENCES inventory.locations(id) ON DELETE RESTRICT,
  used_replacements jsonb NOT NULL DEFAULT '[]'::jsonb,
  notes text NOT NULL DEFAULT '',
  performed_by text NOT NULL DEFAULT 'human',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_stock_builds_part ON inventory.stock_builds(composite_part_id);
CREATE INDEX idx_stock_builds_created ON inventory.stock_builds(created_at DESC);

-- 8. Append-only stock movement audit log
CREATE TABLE inventory.stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  part_id uuid NOT NULL REFERENCES inventory.parts(id) ON DELETE CASCADE,
  from_location_id uuid REFERENCES inventory.locations(id) ON DELETE SET NULL,
  to_location_id uuid REFERENCES inventory.locations(id) ON DELETE SET NULL,
  quantity numeric(14,4) NOT NULL CHECK (quantity <> 0),
  movement_type text NOT NULL CHECK (movement_type IN (
    'receive', 'consume', 'adjust', 'move', 'build_consume', 'build_produce', 'order_receive'
  )),
  reference_type text NOT NULL DEFAULT 'manual',
  reference_id uuid,
  reason text NOT NULL DEFAULT '',
  performed_by text NOT NULL DEFAULT 'human',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_stock_movements_part ON inventory.stock_movements(part_id);
CREATE INDEX idx_stock_movements_created ON inventory.stock_movements(created_at DESC);
CREATE INDEX idx_stock_movements_type ON inventory.stock_movements(movement_type);
CREATE INDEX idx_stock_movements_ref ON inventory.stock_movements(reference_id);

-- 9. Suppliers
CREATE TABLE inventory.suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (btrim(code) <> ''),
  name text NOT NULL CHECK (btrim(name) <> ''),
  website_url text NOT NULL DEFAULT '',
  contact_email text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_suppliers_updated_at
  BEFORE UPDATE ON inventory.suppliers
  FOR EACH ROW EXECUTE FUNCTION inventory.set_updated_at();

-- 10. External & supplier links per part
CREATE TABLE inventory.part_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  part_id uuid NOT NULL REFERENCES inventory.parts(id) ON DELETE CASCADE,
  supplier_id uuid REFERENCES inventory.suppliers(id) ON DELETE SET NULL,
  link_type text NOT NULL DEFAULT 'external' CHECK (link_type IN (
    'supplier', 'datasheet', 'product_page', 'schematic', 'cad', 'documentation', 'image', 'external'
  )),
  title text NOT NULL DEFAULT '',
  url text NOT NULL CHECK (btrim(url) <> ''),
  supplier_sku text NOT NULL DEFAULT '',
  unit_price numeric(14,4) CHECK (unit_price IS NULL OR unit_price >= 0),
  currency text NOT NULL DEFAULT 'USD',
  moq integer CHECK (moq IS NULL OR moq > 0),
  lead_time_days integer CHECK (lead_time_days IS NULL OR lead_time_days >= 0),
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_part_links_part ON inventory.part_links(part_id);
CREATE INDEX idx_part_links_supplier ON inventory.part_links(supplier_id);

-- 11. Optional supply orders
CREATE TABLE inventory.supply_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number text NOT NULL UNIQUE CHECK (btrim(order_number) <> ''),
  supplier_id uuid REFERENCES inventory.suppliers(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN (
    'draft', 'ordered', 'partially_received', 'received', 'cancelled'
  )),
  order_date date,
  expected_date date,
  received_date date,
  external_url text NOT NULL DEFAULT '',
  currency text NOT NULL DEFAULT 'USD',
  total_cost numeric(14,4) CHECK (total_cost IS NULL OR total_cost >= 0),
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_supply_orders_status ON inventory.supply_orders(status);
CREATE INDEX idx_supply_orders_supplier ON inventory.supply_orders(supplier_id);
CREATE TRIGGER trg_supply_orders_updated_at
  BEFORE UPDATE ON inventory.supply_orders
  FOR EACH ROW EXECUTE FUNCTION inventory.set_updated_at();

-- 12. Supply order line items
CREATE TABLE inventory.supply_order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES inventory.supply_orders(id) ON DELETE CASCADE,
  part_id uuid NOT NULL REFERENCES inventory.parts(id) ON DELETE RESTRICT,
  supplier_sku text NOT NULL DEFAULT '',
  quantity_ordered numeric(14,4) NOT NULL CHECK (quantity_ordered > 0),
  quantity_received numeric(14,4) NOT NULL DEFAULT 0 CHECK (quantity_received >= 0),
  unit_price numeric(14,4) CHECK (unit_price IS NULL OR unit_price >= 0),
  target_location_id uuid REFERENCES inventory.locations(id) ON DELETE SET NULL,
  notes text NOT NULL DEFAULT ''
);

CREATE INDEX idx_supply_order_items_order ON inventory.supply_order_items(order_id);
CREATE INDEX idx_supply_order_items_part ON inventory.supply_order_items(part_id);

-- Cycle prevention triggers
CREATE OR REPLACE FUNCTION inventory.prevent_category_cycle()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = inventory, public, extensions
AS $$
DECLARE
  v_found boolean;
BEGIN
  IF NEW.parent_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.parent_id = NEW.id THEN
    RAISE EXCEPTION 'Category % cannot be its own parent', NEW.id;
  END IF;

  WITH RECURSIVE ancestors AS (
    SELECT id, parent_id
    FROM inventory.categories
    WHERE id = NEW.parent_id
    UNION ALL
    SELECT c.id, c.parent_id
    FROM inventory.categories c
    JOIN ancestors a ON c.id = a.parent_id
  )
  SELECT EXISTS (SELECT 1 FROM ancestors WHERE id = NEW.id) INTO v_found;

  IF v_found THEN
    RAISE EXCEPTION 'Circular category hierarchy detected for category %', NEW.slug;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_categories_no_cycle
  BEFORE INSERT OR UPDATE OF parent_id ON inventory.categories
  FOR EACH ROW EXECUTE FUNCTION inventory.prevent_category_cycle();

CREATE OR REPLACE FUNCTION inventory.prevent_location_cycle()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = inventory, public, extensions
AS $$
DECLARE
  v_found boolean;
BEGIN
  IF NEW.parent_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.parent_id = NEW.id THEN
    RAISE EXCEPTION 'Location % cannot be its own parent', NEW.id;
  END IF;

  WITH RECURSIVE ancestors AS (
    SELECT id, parent_id
    FROM inventory.locations
    WHERE id = NEW.parent_id
    UNION ALL
    SELECT l.id, l.parent_id
    FROM inventory.locations l
    JOIN ancestors a ON l.id = a.parent_id
  )
  SELECT EXISTS (SELECT 1 FROM ancestors WHERE id = NEW.id) INTO v_found;

  IF v_found THEN
    RAISE EXCEPTION 'Circular location hierarchy detected for location %', NEW.code;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_locations_no_cycle
  BEFORE INSERT OR UPDATE OF parent_id ON inventory.locations
  FOR EACH ROW EXECUTE FUNCTION inventory.prevent_location_cycle();

CREATE OR REPLACE FUNCTION inventory.prevent_bom_cycle()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = inventory, public, extensions
AS $$
DECLARE
  v_found boolean;
BEGIN
  IF NEW.parent_part_id = NEW.component_part_id THEN
    RAISE EXCEPTION 'Part % cannot include itself in its BOM', NEW.parent_part_id;
  END IF;

  WITH RECURSIVE parent_ancestors AS (
    SELECT b.parent_part_id AS ancestor_id
    FROM inventory.bom_items b
    WHERE b.component_part_id = NEW.parent_part_id
    UNION
    SELECT b.parent_part_id
    FROM inventory.bom_items b
    JOIN parent_ancestors pa ON b.component_part_id = pa.ancestor_id
  )
  SELECT EXISTS (
    SELECT 1 FROM parent_ancestors WHERE ancestor_id = NEW.component_part_id
  ) INTO v_found;

  IF v_found THEN
    RAISE EXCEPTION 'Circular BOM dependency detected: component % is an ancestor of parent %',
      NEW.component_part_id, NEW.parent_part_id;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_bom_no_cycle
  BEFORE INSERT OR UPDATE OF parent_part_id, component_part_id ON inventory.bom_items
  FOR EACH ROW EXECUTE FUNCTION inventory.prevent_bom_cycle();

-- Auto-mark parent part as composite when a BOM item is added
CREATE OR REPLACE FUNCTION inventory.mark_parent_composite()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = inventory, public, extensions
AS $$
BEGIN
  UPDATE inventory.parts
  SET is_composite = true
  WHERE id = NEW.parent_part_id AND is_composite = false;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_bom_mark_composite
  AFTER INSERT ON inventory.bom_items
  FOR EACH ROW EXECUTE FUNCTION inventory.mark_parent_composite();

-- 13. Category-defined parameter definitions (inherited down category hierarchy)
CREATE TABLE inventory.category_parameters (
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

CREATE INDEX idx_category_parameters_cat
  ON inventory.category_parameters(category_id, sort_order, key);
CREATE TRIGGER trg_category_parameters_updated_at
  BEFORE UPDATE ON inventory.category_parameters
  FOR EACH ROW EXECUTE FUNCTION inventory.set_updated_at();

-- 14. Part parameter values (typed & linked to category_parameters)
CREATE TABLE inventory.part_parameters (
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

CREATE INDEX idx_part_parameters_part ON inventory.part_parameters(part_id);
CREATE INDEX idx_part_parameters_param ON inventory.part_parameters(parameter_id);
CREATE INDEX idx_part_parameters_num ON inventory.part_parameters(parameter_id, value_num) WHERE value_num IS NOT NULL;
CREATE INDEX idx_part_parameters_text ON inventory.part_parameters(parameter_id, value_text);
CREATE TRIGGER trg_part_parameters_updated_at
  BEFORE UPDATE ON inventory.part_parameters
  FOR EACH ROW EXECUTE FUNCTION inventory.set_updated_at();

-- Validate category membership (on insert / parameter change) and coerce typed parameter values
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

CREATE TRIGGER trg_part_parameters_validate
  BEFORE INSERT OR UPDATE ON inventory.part_parameters
  FOR EACH ROW EXECUTE FUNCTION inventory.validate_part_parameter();
