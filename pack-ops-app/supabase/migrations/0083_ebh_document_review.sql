BEGIN;
ALTER TABLE public.ebh_invoice_queue
  ADD COLUMN gmail_part_id text,
  ADD COLUMN document_checked_at timestamptz,
  ADD COLUMN document_checked_by uuid,
  ADD CONSTRAINT ebh_message_part UNIQUE(org_id,message_id,gmail_part_id);

-- The Gmail download token can vary across overlapping scans. Keep the token
-- for downloading, but also identify the MIME part within its immutable message.
CREATE FUNCTION public.ebh_queue_part(p_org uuid,p_message text,p_part text,p_attachment text,p_name text,p_received timestamptz)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path=public,pg_temp AS $$
  INSERT INTO public.ebh_invoice_queue(org_id,message_id,gmail_part_id,attachment_id,file_name,received_at)
  VALUES (p_org,p_message,nullif(p_part,''),p_attachment,p_name,p_received)
  ON CONFLICT DO NOTHING;
$$;
REVOKE ALL ON FUNCTION public.ebh_queue_part FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ebh_queue_part TO service_role;

-- Group historical copies without deleting the sources. Missing object tags
-- stay separate. A different file with the same name must remain visible.
CREATE VIEW public.ebh_document_groups WITH (security_invoker=true) AS
SELECT q.org_id,q.file_name,q.error,
  array_agg(q.id ORDER BY q.received_at DESC,q.id) AS ids,
  (array_agg(q.storage_path ORDER BY q.received_at DESC,q.id))[1] AS storage_path,
  max(q.received_at) AS received_at,max(q.document_checked_at) AS checked_at
FROM public.ebh_invoice_queue q
LEFT JOIN storage.objects o ON o.bucket_id='documents' AND o.name=q.storage_path
 AND split_part(o.name,'/',1)=q.org_id::text AND split_part(o.name,'/',2)='ebh-prices'
WHERE q.status='review' AND q.error IS NOT NULL
GROUP BY q.org_id,q.file_name,q.error,
  coalesce(nullif(o.metadata->>'eTag',''),'missing:'||q.id::text);
REVOKE ALL ON public.ebh_document_groups FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.ebh_review_documents(p_org uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id',ids[1],'file_name',file_name,'error',error,'storage_path',storage_path,
    'received_at',received_at,'copies',cardinality(ids),'checked_at',checked_at
 ) ORDER BY received_at DESC,ids[1]),'[]'::jsonb)
 FROM public.ebh_document_groups
 WHERE org_id=p_org AND p_org=public.fn_current_org_id()
 AND public.fn_current_role() IN ('owner','office') AND auth.uid() IS NOT NULL;
$$;

CREATE FUNCTION public.ebh_check_document(p_id uuid,p_checked boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE org uuid:=public.fn_current_org_id(); targets uuid[];
BEGIN
 IF org IS NULL OR auth.uid() IS NULL OR coalesce(public.fn_current_role(),'') NOT IN ('owner','office')
    OR p_checked IS NULL THEN RAISE EXCEPTION 'not_authorized'; END IF;
 PERFORM 1 FROM public.ebh_invoice_queue WHERE org_id=org AND id=p_id FOR UPDATE;
 SELECT ids INTO targets FROM public.ebh_document_groups WHERE org_id=org
   AND ids[1]=p_id AND (checked_at IS NULL)=p_checked;
 IF targets IS NULL THEN RAISE EXCEPTION 'document_changed'; END IF;
 UPDATE public.ebh_invoice_queue SET document_checked_at=CASE WHEN p_checked THEN now() END,
    document_checked_by=CASE WHEN p_checked THEN auth.uid() END
 WHERE org_id=org AND id=ANY(targets) AND status='review' AND error IS NOT NULL;
END $$;
REVOKE ALL ON FUNCTION public.ebh_review_documents,public.ebh_check_document FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ebh_review_documents,public.ebh_check_document TO authenticated;
COMMIT;
