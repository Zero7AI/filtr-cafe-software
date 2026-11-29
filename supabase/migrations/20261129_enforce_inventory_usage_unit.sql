-- Enforces that recipe rows in public.inventory_usage always use a unit
-- compatible with their referenced master public.inventory_items row.
CREATE OR REPLACE FUNCTION public.enforce_inventory_usage_unit()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    inv_unit text;
    req text;
BEGIN
    SELECT lower(trim(coalesce(unit, '')))
    INTO inv_unit
    FROM public.inventory_items
    WHERE id = NEW.inventory_item_id;

    req := lower(trim(coalesce(NEW.unit, '')));

    IF inv_unit IN ('l', 'lt', 'ltr', 'ltrs', 'liter', 'liters', 'litre', 'litres', 'ml', 'mls') THEN
        IF req IN ('l', 'lt', 'ltr', 'ltrs', 'liter', 'liters', 'litre', 'litres', 'kg', 'kgs') THEN
            NEW.unit := 'L';
        ELSE
            NEW.unit := 'ml';
        END IF;
    ELSIF inv_unit IN ('kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'kilograms', 'g', 'gm', 'gms', 'gram', 'grams') THEN
        IF req IN ('kg', 'kgs', 'l', 'lt', 'ltr', 'liter', 'liters') THEN
            NEW.unit := 'kg';
        ELSE
            NEW.unit := 'g';
        END IF;
    ELSIF inv_unit IN ('packet', 'packets', 'pack', 'packs', 'can', 'cans', 'tin', 'tins', 'box', 'boxes', 'bottle', 'bottles') THEN
        IF req IN ('pack', 'packs', 'packet', 'packets') THEN
            NEW.unit := 'pack';
        ELSIF req IN ('kg', 'kgs', 'l', 'lt') THEN
            NEW.unit := 'kg';
        ELSE
            NEW.unit := 'g';
        END IF;
    ELSIF inv_unit IN ('pcs', 'pc', 'piece', 'pieces', '') THEN
        NEW.unit := 'pcs';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_inventory_usage_unit ON public.inventory_usage;
CREATE TRIGGER trg_enforce_inventory_usage_unit
BEFORE INSERT OR UPDATE ON public.inventory_usage
FOR EACH ROW
EXECUTE FUNCTION public.enforce_inventory_usage_unit();
