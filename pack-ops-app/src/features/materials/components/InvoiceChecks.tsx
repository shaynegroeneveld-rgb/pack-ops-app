import { useEffect, useRef, useState } from "react";
import { getSupabaseClient } from "@/data/supabase/client";

export type InvoiceCheck = {
  id: string; file_name: string; storage_path: string | null; error: string;
  received_at: string; checked_at: string | null; copies: number;
};

const guidance: Record<string, string> = {
  incomplete_lines: "The item count, line numbers or descriptions were incomplete. Compare the numbered rows with Total Lines.",
  unparsed_item_row: "An item row could not be read. Check its SKU, quantity and extended amount.",
  unknown_pricing_unit: "Check the selling unit and price basis. Verify each, metre, foot or pack size before using a price.",
  unsupported_document: "This PDF was not recognized as an E.B. invoice. Check whether it is a statement.",
  invalid_invoice: "The invoice failed validation. Check the invoice number, account and date. Only the last 30 days are eligible.",
  invoice_content_changed: "A different version of this invoice was already imported. Compare both versions.",
  subtotal_mismatch: "Calculated lines did not match the subtotal. Check discounts, fees and missing lines.",
  line_arithmetic_mismatch: "Quantity times unit cost did not match the line total. Check the price basis.",
  incomplete_pages: "Pages appear missing or out of order. Check the page numbers.",
  invoice_totals_missing: "The invoice totals could not be read. Check the last page.",
  wrong_account_or_branch: "This account or branch did not match your supplier settings.",
};

export function InvoiceChecks({ documents, checked, onView, refresh }: {
  documents: InvoiceCheck[]; checked: boolean; onView: (doc: InvoiceCheck) => void; refresh: () => Promise<unknown>;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const rows = documents.filter(doc => Boolean(doc.checked_at) === checked);
  async function change(doc: InvoiceCheck) {
    setBusy(doc.id); setError(""); setNotice("");
    try {
      const result = await getSupabaseClient(import.meta.env).rpc("ebh_check_document", { p_id: doc.id, p_checked: !checked });
      if (result.error) throw result.error;
      setNotice(doc.file_name + (checked ? " returned to Needs review." : " moved to Completed. No prices changed."));
      await refresh();
    } catch {
      setError("Could not confirm the change. Refresh price activity and try again.");
    } finally { setBusy(null); }
  }
  if (!rows.length && !notice && !error) return null;
  return <section style={{ marginBlock: 16 }}>
    <h3>{checked ? "Checked documents" : "Invoices needing a check"} ({rows.length})</h3>
    {!checked && <p>These files were skipped. Check the PDF first. Marking it checked moves all matching copies to Completed without changing prices.</p>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
    {rows.map(doc => <article key={doc.id} style={{ background: "white", border: "1px solid #d9dfeb", borderRadius: 10, padding: 14, marginBlock: 8, overflowWrap: "anywhere" }}>
      <strong>{doc.file_name}</strong>
      <div><small>Received {new Date(doc.received_at).toLocaleDateString("en-CA")}
        {doc.copies > 1 && " · " + doc.copies + " copies"}
        {doc.checked_at && " · Checked " + new Date(doc.checked_at).toLocaleDateString("en-CA")}</small></div>
      <p>{guidance[doc.error] ?? "Import stopped. Check the PDF and supplier details. Reason: " + doc.error.replaceAll("_", " ")}</p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {doc.storage_path ? <button type="button" onClick={() => onView(doc)}>View PDF</button> : <span>PDF unavailable. Check the original email.</span>}
        <button type="button" disabled={busy !== null} onClick={() => void change(doc)}>
          {busy === doc.id ? "Saving…" : checked ? "Return to review" : "Mark checked · no price change"}
        </button>
      </div>
    </article>)}
  </section>;
}

export function InvoicePdf({ orgId, file, close }: {
  orgId: string; file: { title: string; path?: string; invoice?: string }; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [url,setUrl] = useState("");
  const [error,setError] = useState(false);
  const [attempt,retry] = useState(0);
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);
  useEffect(() => {
    let active = true;
    setError(false); setUrl("");
    async function load() {
      const db = getSupabaseClient(import.meta.env);
      let path = file.path;
      if (!path && file.invoice) {
        const result = await db.from("ebh_invoice_queue").select("storage_path")
          .eq("org_id", orgId).eq("invoice_number",file.invoice).not("storage_path","is",null).limit(1).maybeSingle();
        if (result.error) throw result.error;
        path = result.data?.storage_path;
      }
      if (!path) throw new Error("Missing file");
      const result = await db.storage.from("documents").createSignedUrl(path, 300);
      if (!result.data?.signedUrl || result.error) throw new Error("Unavailable");
      if (active) setUrl(result.data.signedUrl);
    }
    void load().catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [file,orgId,attempt]);
  return <dialog ref={dialog} aria-label="Invoice PDF" onCancel={close} style={{ width:"min(94vw,960px)", border:0, borderRadius:12, padding:16, boxSizing:"border-box" }}>
    <div style={{ display:"flex",alignItems:"center",gap:12,flexWrap:"wrap",marginBottom:12 }}>
      <strong style={{ flex:1, overflowWrap:"anywhere" }}>{file.title}</strong>
      {url && <a href={url} target="_blank" rel="noopener noreferrer">Open PDF directly</a>}
      {(error || url) && <button type="button" onClick={()=>retry(x=>x+1)}>Reload PDF</button>}
      <button type="button" onClick={close}>Close</button>
    </div>
    {error ? <p role="alert">Could not load the PDF. Try reloading or check the original email.</p>
      : url ? <iframe title="Invoice preview" src={url} referrerPolicy="no-referrer" style={{width:"100%",height:"72dvh",border:0}}/>
      : <p role="status">Loading PDF…</p>}
  </dialog>;
}
