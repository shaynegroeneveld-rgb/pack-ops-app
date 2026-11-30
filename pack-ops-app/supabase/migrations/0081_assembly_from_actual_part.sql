CREATE OR REPLACE FUNCTION fn_create_assembly_from_actual_part(
  p_assembly_id uuid, p_job_id uuid, p_part_name text, p_name text, p_expected_items jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_org uuid := fn_current_org_id();
  v_actor uuid := fn_current_user_id();
  v_part text := coalesce(nullif(btrim(p_part_name), ''), 'General');
  v_items jsonb;
  v_expected jsonb;
BEGIN
  IF v_org IS NULL OR v_actor IS NULL OR coalesce(fn_current_role()::text, '') NOT IN ('owner','office') THEN
    RAISE EXCEPTION 'Only owner or office users can save assemblies.';
  END IF;
  IF p_assembly_id IS NULL OR nullif(btrim(p_name),'') IS NULL OR length(btrim(p_name)) > 160 THEN
    RAISE EXCEPTION 'Enter an assembly name of up to 160 characters.';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_assembly_id::text, 0));
  IF EXISTS(SELECT 1 FROM assemblies WHERE id=p_assembly_id AND org_id=v_org AND deleted_at IS NULL) THEN
    RETURN p_assembly_id;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM jobs WHERE id=p_job_id AND org_id=v_org AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'This job is not available.';
  END IF;
  PERFORM id FROM job_materials WHERE org_id=v_org AND job_id=p_job_id AND kind='used'
    AND deleted_at IS NULL AND coalesce(nullif(btrim(section_name),''),'General')=v_part FOR SHARE;
  PERFORM c.id FROM catalog_items c WHERE c.org_id=v_org AND c.id IN (
    SELECT catalog_item_id FROM job_materials WHERE org_id=v_org AND job_id=p_job_id AND kind='used'
      AND deleted_at IS NULL AND coalesce(nullif(btrim(section_name),''),'General')=v_part
  ) FOR SHARE;
  IF EXISTS (
    SELECT 1 FROM job_materials m LEFT JOIN catalog_items c ON c.id=m.catalog_item_id AND c.org_id=m.org_id
    WHERE m.org_id=v_org AND m.job_id=p_job_id AND m.kind='used' AND m.deleted_at IS NULL
      AND coalesce(nullif(btrim(m.section_name),''),'General')=v_part AND m.quantity<>0
      AND (m.quantity<0 OR c.id IS NULL OR c.deleted_at IS NOT NULL OR NOT c.is_active
        OR lower(btrim(coalesce(m.unit_snapshot,c.unit)))<>lower(btrim(c.unit)))
  ) THEN
    RAISE EXCEPTION 'Fix missing/inactive materials, invalid quantities, or units that differ from the catalog before saving this assembly.';
  END IF;
  SELECT jsonb_agg(jsonb_build_object('id',id,'quantity',quantity,'unit',unit) ORDER BY id) INTO v_items FROM (
    SELECT c.id::text id, sum(m.quantity) quantity, lower(btrim(c.unit)) unit
    FROM job_materials m JOIN catalog_items c ON c.id=m.catalog_item_id AND c.org_id=m.org_id
    WHERE m.org_id=v_org AND m.job_id=p_job_id AND m.kind='used' AND m.deleted_at IS NULL AND m.quantity>0
      AND coalesce(nullif(btrim(m.section_name),''),'General')=v_part
    GROUP BY c.id,c.unit
  ) materials;
  IF v_items IS NULL THEN RAISE EXCEPTION 'This part has no saved materials used. Sync the job first.'; END IF;
  SELECT jsonb_agg(jsonb_build_object('id',(item->>'id')::uuid::text,'quantity',(item->>'quantity')::numeric,
      'unit',lower(btrim(item->>'unit'))) ORDER BY (item->>'id')::uuid::text)
    INTO v_expected FROM jsonb_array_elements(p_expected_items) item;
  IF v_expected IS DISTINCT FROM v_items THEN
    RAISE EXCEPTION 'The saved job materials differ from this preview. Sync the job, then close and reopen Save as assembly.';
  END IF;
  INSERT INTO assemblies(id,org_id,name,description,default_labor_hours,is_active,created_by,updated_by)
    VALUES(p_assembly_id,v_org,btrim(p_name),'Materials copied from job part: '||v_part,0,true,v_actor,v_actor);
  INSERT INTO assembly_items(org_id,assembly_id,catalog_item_id,quantity,sort_order,created_by,updated_by)
    SELECT v_org,p_assembly_id,(item->>'id')::uuid,(item->>'quantity')::numeric,ordinality::integer-1,v_actor,v_actor
    FROM jsonb_array_elements(v_items) WITH ORDINALITY AS entries(item,ordinality);
  RETURN p_assembly_id;
END;
$$;
REVOKE ALL ON FUNCTION fn_create_assembly_from_actual_part(uuid,uuid,text,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION fn_create_assembly_from_actual_part(uuid,uuid,text,text,jsonb) TO authenticated;
