-- Preserve the existing signature and grants. Empty text is not a user_role.
CREATE OR REPLACE FUNCTION public.ebh_check_document(p_id uuid,p_checked boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE org uuid:=public.fn_current_org_id(); targets uuid[];
BEGIN
 IF org IS NULL OR auth.uid() IS NULL OR coalesce(public.fn_current_role()::text,'') NOT IN ('owner','office')
    OR p_checked IS NULL THEN RAISE EXCEPTION 'not_authorized'; END IF;
 PERFORM 1 FROM public.ebh_invoice_queue WHERE org_id=org AND id=p_id FOR UPDATE;
 SELECT ids INTO targets FROM public.ebh_document_groups WHERE org_id=org
   AND ids[1]=p_id AND (checked_at IS NULL)=p_checked;
 IF targets IS NULL THEN RAISE EXCEPTION 'document_changed'; END IF;
 UPDATE public.ebh_invoice_queue SET document_checked_at=CASE WHEN p_checked THEN now() END,
    document_checked_by=CASE WHEN p_checked THEN auth.uid() END
 WHERE org_id=org AND id=ANY(targets) AND status='review' AND error IS NOT NULL;
END $$;
