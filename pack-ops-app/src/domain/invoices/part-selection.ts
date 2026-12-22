import type { ActualInvoiceControls } from "./types";

// null includes all parts. An empty selection must never bill the entire job.
export function invoiceParts(controls?: Partial<ActualInvoiceControls>): string[] | null {
  const parts = controls?.invoicePartNames;
  if (parts === undefined) {
    const single = controls?.invoicePartName?.trim();
    return single ? [single] : null;
  }
  return parts === null ? null : [...new Set(parts.map(name => name.trim()).filter(Boolean))];
}
