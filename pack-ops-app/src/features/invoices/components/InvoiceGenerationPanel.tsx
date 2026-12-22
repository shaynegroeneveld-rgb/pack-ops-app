import { invoiceParts } from "@/domain/invoices/part-selection";
import { Fragment } from "react";

import type {
  ActualInvoiceControls,
  EditableInvoiceDraftLine,
  InvoiceGenerationPreview,
  InvoiceGenerationSource,
} from "@/domain/invoices/types";
import { Modal } from "@/ui";

interface InvoicePreviewOptions {
  showMaterials: boolean;
  showLabour: boolean;
  showItemPrices: boolean;
  descriptionOfWork: string;
}

interface InvoiceGenerationPanelProps {
  preview: InvoiceGenerationPreview | null;
  draftLines: EditableInvoiceDraftLine[];
  draftValidation: string[];
  selectedSource: InvoiceGenerationSource;
  canUseQuoteSource: boolean;
  isPreviewPending: boolean;
  isSavePending: boolean;
  onSelectSource: (source: InvoiceGenerationSource) => void;
  onGeneratePreview: () => void;
  onSave: () => void;
  invoiceNumberOverride: string | null;
  onInvoiceNumberChange: (value: string) => void;
  onDraftLineChange: (
    lineId: string,
    patch: Partial<
      Pick<
        EditableInvoiceDraftLine,
        "description" | "quantity" | "unit" | "unitPrice" | "unitCost" | "markupPercent" | "sectionName" | "category" | "note"
      >
    >,
  ) => void;
  onDraftLineTotalChange: (lineId: string, lineTotal: number) => void;
  onAddManualLine: () => void;
  onRemoveLine: (lineId: string) => void;
  onMoveLine: (lineId: string, direction: "up" | "down") => void;
  actualInvoiceControls: ActualInvoiceControls;
  actualPartOptions?: string[];
  onActualInvoiceControlsChange: (controls: ActualInvoiceControls) => void;
  previewOptions: InvoicePreviewOptions;
  onPreviewOptionsChange: (options: InvoicePreviewOptions) => void;
  onClose: () => void;
}

function formatMoney(value: number) {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "CAD",
    maximumFractionDigits: 2,
  }).format(value);
}

function sumLineSubtotals(lines: InvoiceGenerationPreview["lines"]): number {
  return lines.reduce((total, line) => total + line.subtotal, 0);
}

function lineStatusLabel(line: EditableInvoiceDraftLine): { label: string; tone: string; background: string } {
  if (line.origin === "manual") {
    return { label: "Manual", tone: "#1d4ed8", background: "#dbeafe" };
  }
  if (line.isEdited) {
    return { label: "Edited", tone: "#92400e", background: "#fef3c7" };
  }
  return { label: "Generated", tone: "#166534", background: "#dcfce7" };
}

function lineSourceLabel(line: EditableInvoiceDraftLine): string | null {
  switch (line.sourceKind) {
    case "actual-manual":
      return "Manual Actual";
    case "actual-material":
      return "Actual Material";
    case "actual-labor":
      return "Actual Labour";
    case "quote-line":
      return "Quote Line";
    case "manual":
      return "Manual Invoice Line";
    default:
      return null;
  }
}

function groupPreviewSections(lines: InvoiceGenerationPreview["lines"]) {
  const grouped = new Map<string, InvoiceGenerationPreview["lines"]>();
  for (const line of lines) {
    const sectionName = line.sectionName?.trim() || "General";
    const current = grouped.get(sectionName) ?? [];
    current.push(line);
    grouped.set(sectionName, current);
  }

  return Array.from(grouped.entries()).map(([name, sectionLines]) => ({
    name,
    lines: sectionLines,
    subtotal: sumLineSubtotals(sectionLines),
  }));
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function openInvoicePrintWindow(input: {
  preview: InvoiceGenerationPreview;
  showItemPrices: boolean;
  materialSubtotal: number;
  laborSubtotal: number;
}) {
  const { preview, showItemPrices, materialSubtotal, laborSubtotal } = input;
  const linesMarkup = groupPreviewSections(preview.lines)
    .map((section) => {
      const sectionHeader = `<tr class="section-row"><td colspan="${showItemPrices ? 5 : 3}"><strong>${escapeHtml(section.name)}</strong><span>${escapeHtml(formatMoney(section.subtotal))}</span></td></tr>`;
      const rows = section.lines
        .map((line) => {
          const cells = [
            `<td class="desc">${escapeHtml(line.description)}</td>`,
            `<td>${escapeHtml(String(line.quantity))}</td>`,
            `<td>${escapeHtml(line.unit)}</td>`,
          ];

          if (showItemPrices) {
            cells.push(`<td>${escapeHtml(formatMoney(line.unitPrice))}</td>`);
            cells.push(`<td class="money">${escapeHtml(formatMoney(line.subtotal))}</td>`);
          }

          return `<tr>${cells.join("")}</tr>`;
        })
        .join("");
      return `${sectionHeader}${rows}`;
    })
    .join("");

  const companyLines = [
    ...preview.company.addressLines,
    preview.company.phone,
    preview.company.email,
    preview.company.website,
  ].filter((line): line is string => Boolean(line));

  const html = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(preview.invoiceNumberPreview)}</title>
    <style>
      @page { margin: 10mm; }
      body {
        margin: 0;
        color: #172033;
        font: 12px/1.35 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }
      .sheet {
        display: grid;
        gap: 12px;
      }
      .header {
        display: grid;
        grid-template-columns: 1fr 220px;
        gap: 16px;
        align-items: start;
      }
      .brand {
        display: grid;
        gap: 6px;
      }
      .logo {
        max-width: 180px;
        max-height: 54px;
        object-fit: contain;
      }
      .muted { color: #5b6475; }
      .meta, .summary-card {
        border: 1px solid #d9dfeb;
        border-radius: 12px;
        padding: 10px;
      }
      .meta, .summary-card, .summary {
        break-inside: avoid;
      }
      .meta {
        display: grid;
        gap: 6px;
        background: #f8fafc;
      }
      .billto, .description {
        display: grid;
        gap: 4px;
      }
      table {
        width: 100%;
        border-collapse: collapse;
      }
      th, td {
        padding: 6px 0;
        border-bottom: 1px solid #eef2f6;
        text-align: left;
        vertical-align: top;
      }
      th { padding-top: 0; }
      .section-row td {
        padding: 8px 0 5px;
        background: #f8fafc;
        border-bottom: 1px solid #d9dfeb;
      }
      .section-row td {
        display: flex;
        justify-content: space-between;
        gap: 12px;
      }
      .money { text-align: right; font-weight: 700; }
      .summary {
        width: 260px;
        margin-left: auto;
        display: grid;
        gap: 8px;
      }
      .summary-card {
        display: grid;
        gap: 6px;
      }
      .row {
        display: flex;
        justify-content: space-between;
        gap: 12px;
      }
      .total {
        border-top: 1px solid #eef2f6;
        padding-top: 6px;
        font-size: 16px;
      }
    </style>
  </head>
  <body>
    <div class="sheet">
      <div class="header">
        <div class="brand">
          ${preview.company.logoDataUrl ? `<img class="logo" src="${preview.company.logoDataUrl}" alt="${escapeHtml(preview.company.name)} logo" />` : `<div style="font-size:24px;font-weight:700;">${escapeHtml(preview.company.name)}</div>`}
          ${preview.company.logoDataUrl ? `<strong>${escapeHtml(preview.company.name)}</strong>` : ""}
          <div class="muted">${companyLines.map((line) => `<div>${escapeHtml(line)}</div>`).join("")}</div>
        </div>
        <div class="meta">
          <div><div class="muted">Invoice Number</div><strong>${escapeHtml(preview.invoiceNumberPreview)}</strong></div>
          <div><div class="muted">Date</div><strong>${escapeHtml(preview.issueDate)}</strong></div>
          <div><div class="muted">Job Reference</div><strong>${escapeHtml(preview.jobReference)}</strong></div>
          <div><div class="muted">Source</div><strong>${escapeHtml(preview.source === "quote" ? "From Quote" : "From Actuals")}</strong></div>
        </div>
      </div>

      <div class="billto">
        <div class="muted">Invoice To</div>
        <strong style="font-size:18px;">${escapeHtml(preview.customer.customerName)}</strong>
        <div>${escapeHtml(preview.customer.contactName ?? preview.customer.customerName)}${preview.customer.phone ? ` · ${escapeHtml(preview.customer.phone)}` : ""}${preview.customer.email ? ` · ${escapeHtml(preview.customer.email)}` : ""}</div>
      </div>

      ${preview.customerNotes ? `<div class="description"><div class="muted">Description of Work</div><div>${escapeHtml(preview.customerNotes).replaceAll("\n", "<br />")}</div></div>` : ""}

      <table>
        <thead>
          <tr>
            <th>Description</th>
            <th>Qty</th>
            <th>Unit</th>
            ${showItemPrices ? "<th>Unit Price</th><th class=\"money\">Line Total</th>" : ""}
          </tr>
        </thead>
        <tbody>
          ${linesMarkup}
        </tbody>
      </table>

      <div class="summary">
        <div class="summary-card">
          <div class="row"><span class="muted">Materials</span><strong>${escapeHtml(formatMoney(materialSubtotal))}</strong></div>
          <div class="row"><span class="muted">Labour</span><strong>${escapeHtml(formatMoney(laborSubtotal))}</strong></div>
        </div>
        <div class="summary-card">
          <div class="row"><span class="muted">Subtotal</span><strong>${escapeHtml(formatMoney(preview.subtotal))}</strong></div>
          <div class="row"><span class="muted">Tax</span><strong>${escapeHtml(formatMoney(preview.taxAmount))}</strong></div>
          <div class="row total"><span>Grand Total</span><strong>${escapeHtml(formatMoney(preview.total))}</strong></div>
        </div>
      </div>
    </div>
  </body>
</html>`;

  const printWindow = window.open("", "_blank", "width=900,height=1200");
  if (!printWindow) {
    throw new Error("Print window was blocked. Please allow pop-ups and try again.");
  }

  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();

  let hasTriggeredPrint = false;
  const triggerPrint = () => {
    if (hasTriggeredPrint) return;
    hasTriggeredPrint = true;
    window.setTimeout(() => {
      try {
        printWindow.focus();
        printWindow.print();
      } catch {
        hasTriggeredPrint = false;
      }
    }, 350);
  };

  printWindow.onload = triggerPrint;
  printWindow.onafterprint = () => {
    printWindow.close();
  };

  window.setTimeout(triggerPrint, 500);
}

export function InvoiceGenerationPanel({
  preview,
  draftLines,
  draftValidation,
  selectedSource,
  canUseQuoteSource,
  isPreviewPending,
  isSavePending,
  onSelectSource,
  onGeneratePreview,
  onSave,
  invoiceNumberOverride,
  onInvoiceNumberChange,
  onDraftLineChange,
  onDraftLineTotalChange,
  onAddManualLine,
  onRemoveLine,
  onMoveLine,
  actualInvoiceControls,
  actualPartOptions = [],
  onActualInvoiceControlsChange,
  previewOptions,
  onPreviewOptionsChange,
  onClose,
}: InvoiceGenerationPanelProps) {
  const materialLines = preview?.lines.filter((line) => line.category === "material") ?? [];
  const laborLines = preview?.lines.filter((line) => line.category === "labor") ?? [];
  const hasVisibleLines = Boolean(preview && preview.lines.length > 0);
  const materialSubtotal = sumLineSubtotals(materialLines);
  const laborSubtotal = sumLineSubtotals(laborLines);
  const parts = invoiceParts(actualInvoiceControls);
  const previewSections = preview ? groupPreviewSections(preview.lines) : [];

  return (
    <Modal
      open
      onClose={onClose}
      title="Generate Invoice"
      footer={
        preview ? (
          <button type="button" onClick={onSave} disabled={isSavePending || !hasVisibleLines || draftValidation.length > 0}>
            {isSavePending ? "Saving Invoice..." : "Save Invoice"}
          </button>
        ) : null
      }
    >
        <div
          style={{ display: "flex", justifyContent: "space-between", gap: "12px", alignItems: "center", flexWrap: "wrap" }}
        >
          <p style={{ margin: 0, color: "#5b6475" }}>
            Build the customer invoice from the quote or actuals.
          </p>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button type="button" onClick={() => onSelectSource("quote")} disabled={!canUseQuoteSource || isPreviewPending || isSavePending}>
              {selectedSource === "quote" ? "From Quote ✓" : "From Quote"}
            </button>
            <button type="button" onClick={() => onSelectSource("actuals")} disabled={isPreviewPending || isSavePending}>
              {selectedSource === "actuals" ? "From Actuals ✓" : "From Actuals"}
            </button>
            <button type="button" onClick={onGeneratePreview} disabled={isPreviewPending || isSavePending}>
              {isPreviewPending ? "Building Preview..." : "Generate Preview"}
            </button>
            <button
              type="button"
              onClick={() => {
                if (!preview) {
                  return;
                }
                openInvoicePrintWindow({
                  preview,
                  showItemPrices: previewOptions.showItemPrices,
                  materialSubtotal,
                  laborSubtotal,
                });
              }}
              disabled={!hasVisibleLines || isSavePending}
            >
              Print
            </button>
          </div>
        </div>

        <section
          style={{
            border: "1px solid #d9dfeb",
            borderRadius: "16px",
            padding: "16px",
            display: "grid",
            gap: "12px",
            background: "#fff",
          }}
        >
          <div>
            <h4 style={{ margin: 0 }}>Preview Options</h4>
          </div>

          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", minHeight: "44px" }}>
              <input
                type="checkbox"
                checked={previewOptions.showMaterials}
                onChange={(event) =>
                  onPreviewOptionsChange({ ...previewOptions, showMaterials: event.target.checked })
                }
              />
              <span>Show Materials</span>
            </label>
            <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", minHeight: "44px" }}>
              <input
                type="checkbox"
                checked={previewOptions.showLabour}
                onChange={(event) =>
                  onPreviewOptionsChange({ ...previewOptions, showLabour: event.target.checked })
                }
              />
              <span>Show Labour</span>
            </label>
            <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", minHeight: "44px" }}>
              <input
                type="checkbox"
                checked={previewOptions.showItemPrices}
                onChange={(event) =>
                  onPreviewOptionsChange({ ...previewOptions, showItemPrices: event.target.checked })
                }
              />
              <span>Show Item Prices</span>
            </label>
          </div>

          <label style={{ display: "grid", gap: "6px" }}>
            <span style={{ color: "#5b6475", fontSize: "13px" }}>Description of Work</span>
            <textarea
              rows={4}
              value={previewOptions.descriptionOfWork}
              onChange={(event) =>
                onPreviewOptionsChange({ ...previewOptions, descriptionOfWork: event.target.value })
              }
              placeholder="Describe the work completed or scope being invoiced"
              style={{ width: "100%", resize: "vertical", fontSize: "16px" }}
            />
          </label>
        </section>

        {selectedSource === "actuals" ? (
          <section
            style={{
              border: "1px solid #d9dfeb",
              borderRadius: "16px",
              padding: "16px",
              display: "grid",
              gap: "12px",
              background: "#f8fafc",
            }}
          >
            <div>
              <h4 style={{ margin: 0 }}>Actuals Billing Controls</h4>
              <p style={{ margin: "4px 0 0", color: "#5b6475" }}>
                Set sell-side billing for this invoice.
              </p>
            </div>
            <fieldset disabled={isPreviewPending || isSavePending || !preview}
              style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
              <legend style={{ fontWeight: 600, padding: 0 }}>Invoice parts</legend>
              <p style={{ margin: "4px 0 8px", color: "#5b6475" }}>
                Tap one or more parts to include. Tap again to remove.
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {[null, ...actualPartOptions].map(name => {
                  const active = name === null ? parts === null : Boolean(parts?.includes(name));
                  return (
                    <button key={name === null ? "all" : "part:" + name} type="button"
                      aria-pressed={active}
                      onClick={() => {
                        if (name === null && active) return;
                        const next = name === null ? null : active
                          ? parts?.filter(part => part !== name) ?? []
                          : [...(parts ?? []), name];
                        onActualInvoiceControlsChange({
                          ...actualInvoiceControls, invoicePartName: null, invoicePartNames: next,
                        });
                      }}
                      style={{ minHeight: 42, borderRadius: 22, padding: "8px 14px", overflowWrap: "anywhere",
                        background: active ? "#632621" : "#fff", color: active ? "#fff" : "#334155",
                        border: active ? "1px solid #632621" : "1px solid #cbd5e1" }}>
                      {active && <span aria-hidden="true">✓ </span>}{name ?? "All Parts"}
                    </button>
                  );
                })}
              </div>
              <div role="status" style={{ marginTop: 8 }}>
                {parts === null ? "All parts included" : parts.length === 0 ? "Select a part to include its actuals."
                  : parts.length + (parts.length === 1 ? " part selected" : " parts selected")}
              </div>
            </fieldset>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "12px" }}>
              <label style={{ display: "grid", gap: "6px" }}>
                <span style={{ color: "#5b6475", fontSize: "13px" }}>Material Markup %</span>
                <input
                  key={`material-markup-${actualInvoiceControls.materialMarkupPercent}`}
                  type="number"
                  inputMode="decimal"
                  defaultValue={actualInvoiceControls.materialMarkupPercent}
                  onBlur={(event) =>
                    onActualInvoiceControlsChange({
                      ...actualInvoiceControls,
                      materialMarkupPercent: Number(event.target.value || 0),
                    })
                  }
                  style={{ fontSize: "16px" }}
                />
              </label>
              <label style={{ display: "grid", gap: "6px" }}>
                <span style={{ color: "#5b6475", fontSize: "13px" }}>Labour Sell Rate</span>
                <input
                  key={`labor-sell-rate-${actualInvoiceControls.laborSellRate}`}
                  type="number"
                  inputMode="decimal"
                  defaultValue={actualInvoiceControls.laborSellRate}
                  onBlur={(event) =>
                    onActualInvoiceControlsChange({
                      ...actualInvoiceControls,
                      laborSellRate: Number(event.target.value || 0),
                    })
                  }
                  style={{ fontSize: "16px" }}
                />
              </label>
              <label style={{ display: "grid", gap: "6px" }}>
                <span style={{ color: "#5b6475", fontSize: "13px" }}>Tax Rate</span>
                <input
                  key={`tax-rate-${actualInvoiceControls.taxRate}`}
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  defaultValue={actualInvoiceControls.taxRate}
                  onBlur={(event) =>
                    onActualInvoiceControlsChange({
                      ...actualInvoiceControls,
                      taxRate: Number(event.target.value || 0),
                    })
                  }
                  style={{ fontSize: "16px" }}
                />
              </label>
            </div>

            {preview ? (
              <div style={{ display: "grid", gap: "14px" }}>
                <div style={{ display: "grid", gap: "8px" }}>
                  <strong>Materials Being Invoiced</strong>
                  {materialLines.length === 0 ? (
                    <div style={{ color: "#5b6475", fontSize: "14px" }}>No materials used are currently being billed.</div>
                  ) : (
                    <div style={{ display: "grid", gap: "8px" }}>
                      {materialLines.map((line) => (
                        <div key={line.id} style={{ display: "grid", gridTemplateColumns: "1fr auto auto", gap: "12px", alignItems: "start" }}>
                          <div>
                            <strong>{line.description}</strong>
                            {line.note ? <div style={{ color: "#5b6475", fontSize: "13px", marginTop: "2px" }}>{line.note}</div> : null}
                          </div>
                          <span style={{ color: "#5b6475" }}>{line.quantity} {line.unit}</span>
                          <strong>{formatMoney(line.subtotal)}</strong>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div style={{ display: "grid", gap: "8px" }}>
                  <strong>Labour Being Invoiced</strong>
                  {laborLines.length === 0 ? (
                    <div style={{ color: "#5b6475", fontSize: "14px" }}>No labour hours are currently being billed.</div>
                  ) : (
                    <div style={{ display: "grid", gap: "8px" }}>
                      {laborLines.map((line) => (
                        <div key={line.id} style={{ display: "grid", gridTemplateColumns: "1fr auto auto", gap: "12px", alignItems: "start" }}>
                          <strong>{line.description}</strong>
                          <span style={{ color: "#5b6475" }}>{line.quantity} {line.unit}</span>
                          <strong>{formatMoney(line.subtotal)}</strong>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : null}
          </section>
        ) : null}

        <section
          style={{
            border: "1px solid #d9dfeb",
            borderRadius: "16px",
            padding: "16px",
            display: "grid",
            gap: "12px",
            background: "#fff",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", alignItems: "center", flexWrap: "wrap" }}>
            <div>
              <h4 style={{ margin: 0 }}>Invoice Lines</h4>
              <p style={{ margin: "4px 0 0", color: "#5b6475" }}>
                Edit this invoice draft without changing actuals, materials, or the original quote.
              </p>
            </div>
            <button type="button" onClick={onAddManualLine} disabled={isSavePending}>
              + Add Manual Line
            </button>
          </div>

          {draftValidation.length > 0 ? (
            <div style={{ border: "1px solid #fecaca", background: "#fff1f2", color: "#9f1239", borderRadius: "12px", padding: "12px", display: "grid", gap: "4px" }}>
              {draftValidation.map((issue) => (
                <div key={issue}>{issue}</div>
              ))}
            </div>
          ) : null}

          {draftLines.length === 0 ? (
            <div style={{ color: "#5b6475" }}>{selectedSource === "actuals" && preview ? "No invoice lines for this selection. Choose another part or add a manual line." : "Generate a preview to start editing lines."}</div>
          ) : (
            <div style={{ display: "grid", gap: "12px" }}>
              {draftLines.map((line, index) => {
                const status = lineStatusLabel(line);
                const sourceLabel = lineSourceLabel(line);
                const showCostControls = selectedSource === "actuals" && line.category === "material";

                return (
                  <div key={line.id} style={{ border: "1px solid #d9dfeb", borderRadius: "14px", padding: "14px", display: "grid", gap: "12px", background: "#fafcff" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", alignItems: "start", flexWrap: "wrap" }}>
                      <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                        <strong>Line {index + 1}</strong>
                        <span style={{ padding: "4px 8px", borderRadius: "999px", fontSize: "12px", fontWeight: 700, color: status.tone, background: status.background }}>
                          {status.label}
                        </span>
                        {sourceLabel ? (
                          <span style={{ padding: "4px 8px", borderRadius: "999px", fontSize: "12px", fontWeight: 700, color: "#4338ca", background: "#e0e7ff" }}>
                            {sourceLabel}
                          </span>
                        ) : null}
                        <span style={{ color: "#5b6475", fontSize: "13px" }}>
                          {(line.category ?? "other").replace("labor", "labour")}
                        </span>
                      </div>
                      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                        <button type="button" onClick={() => onMoveLine(line.id, "up")} disabled={index === 0 || isSavePending}>Up</button>
                        <button type="button" onClick={() => onMoveLine(line.id, "down")} disabled={index === draftLines.length - 1 || isSavePending}>Down</button>
                        <button type="button" onClick={() => onRemoveLine(line.id)} disabled={isSavePending}>Remove</button>
                      </div>
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "minmax(220px, 2fr) repeat(2, minmax(110px, 1fr))", gap: "10px" }}>
                      <label style={{ display: "grid", gap: "6px" }}>
                        <span style={{ color: "#5b6475", fontSize: "13px" }}>Description</span>
                        <input value={line.description} onChange={(event) => onDraftLineChange(line.id, { description: event.target.value })} style={{ fontSize: "16px" }} />
                      </label>
                      <label style={{ display: "grid", gap: "6px" }}>
                        <span style={{ color: "#5b6475", fontSize: "13px" }}>Qty</span>
                        <input
                          key={`qty-${line.id}-${line.quantity}`}
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          min="0"
                          defaultValue={line.quantity}
                          onBlur={(event) => onDraftLineChange(line.id, { quantity: Number(event.target.value || 0) })}
                          style={{ fontSize: "16px" }}
                        />
                      </label>
                      <label style={{ display: "grid", gap: "6px" }}>
                        <span style={{ color: "#5b6475", fontSize: "13px" }}>Unit</span>
                        <input value={line.unit} onChange={(event) => onDraftLineChange(line.id, { unit: event.target.value })} style={{ fontSize: "16px" }} />
                      </label>
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: showCostControls ? "repeat(4, minmax(120px, 1fr))" : "repeat(2, minmax(120px, 1fr))", gap: "10px" }}>
                      {showCostControls ? (
                        <>
                          <label style={{ display: "grid", gap: "6px" }}>
                            <span style={{ color: "#5b6475", fontSize: "13px" }}>Unit Cost</span>
                            <input
                              key={`unit-cost-${line.id}-${line.unitCost ?? 0}`}
                              type="number"
                              inputMode="decimal"
                              step="0.01"
                              min="0"
                              defaultValue={line.unitCost ?? 0}
                              onBlur={(event) => onDraftLineChange(line.id, { unitCost: Number(event.target.value || 0) })}
                              style={{ fontSize: "16px" }}
                            />
                          </label>
                          <label style={{ display: "grid", gap: "6px" }}>
                            <span style={{ color: "#5b6475", fontSize: "13px" }}>Markup %</span>
                            <input
                              key={`markup-${line.id}-${line.markupPercent ?? 0}`}
                              type="number"
                              inputMode="decimal"
                              step="0.1"
                              min="0"
                              defaultValue={line.markupPercent ?? 0}
                              onBlur={(event) => onDraftLineChange(line.id, { markupPercent: Number(event.target.value || 0) })}
                              style={{ fontSize: "16px" }}
                            />
                          </label>
                        </>
                      ) : null}
                      <label style={{ display: "grid", gap: "6px" }}>
                        <span style={{ color: "#5b6475", fontSize: "13px" }}>Sell Price</span>
                        <input
                          key={`sell-price-${line.id}-${line.unitPrice}`}
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          min="0"
                          defaultValue={line.unitPrice}
                          onBlur={(event) =>
                            onDraftLineChange(line.id, {
                              unitPrice: Number(event.target.value || 0),
                              markupPercent: showCostControls ? null : (line.markupPercent ?? null),
                            })
                          }
                          style={{ fontSize: "16px" }}
                        />
                      </label>
                      <label style={{ display: "grid", gap: "6px" }}>
                        <span style={{ color: "#5b6475", fontSize: "13px" }}>Line Total</span>
                        <input
                          key={`line-total-${line.id}-${line.subtotal}`}
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          min="0"
                          defaultValue={line.subtotal}
                          onBlur={(event) => onDraftLineTotalChange(line.id, Number(event.target.value || 0))}
                          style={{ fontSize: "16px" }}
                        />
                      </label>
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "minmax(140px, 1fr) minmax(160px, 1fr) minmax(180px, 2fr)", gap: "10px" }}>
                      <label style={{ display: "grid", gap: "6px" }}>
                        <span style={{ color: "#5b6475", fontSize: "13px" }}>Part</span>
                        <input value={line.sectionName ?? ""} onChange={(event) => onDraftLineChange(line.id, { sectionName: event.target.value || null })} style={{ fontSize: "16px" }} />
                      </label>
                      <label style={{ display: "grid", gap: "6px" }}>
                        <span style={{ color: "#5b6475", fontSize: "13px" }}>Type</span>
                        <select value={line.category ?? "other"} onChange={(event) => onDraftLineChange(line.id, { category: (event.target.value as NonNullable<EditableInvoiceDraftLine["category"]>) })} style={{ fontSize: "16px" }}>
                          <option value="material">Material</option>
                          <option value="labor">Labour</option>
                          <option value="other">Other</option>
                        </select>
                      </label>
                      <label style={{ display: "grid", gap: "6px" }}>
                        <span style={{ color: "#5b6475", fontSize: "13px" }}>Note</span>
                        <input value={line.note ?? ""} onChange={(event) => onDraftLineChange(line.id, { note: event.target.value || null })} style={{ fontSize: "16px" }} />
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {preview ? (
          <article
            style={{
              border: "1px solid #d9dfeb",
              borderRadius: "18px",
              padding: "28px",
              display: "grid",
              gap: "20px",
              background: "#fff",
            }}
          >
            <header style={{ display: "flex", justifyContent: "space-between", gap: "24px", flexWrap: "wrap" }}>
              <div style={{ display: "grid", gap: "10px" }}>
                {preview.company.logoDataUrl ? (
                  <img src={preview.company.logoDataUrl} alt={`${preview.company.name} logo`} style={{ maxHeight: "100px", maxWidth: "260px", objectFit: "contain" }} />
                ) : (
                  <strong style={{ fontSize: "28px" }}>{preview.company.name}</strong>
                )}
                <div style={{ display: "grid", gap: "2px", color: "#445168", fontSize: "14px" }}>
                  {!preview.company.logoDataUrl ? null : <strong style={{ color: "#172033" }}>{preview.company.name}</strong>}
                  {preview.company.addressLines.map((line) => <span key={line}>{line}</span>)}
                  {preview.company.phone ? <span>{preview.company.phone}</span> : null}
                  {preview.company.email ? <span>{preview.company.email}</span> : null}
                  {preview.company.website ? <span>{preview.company.website}</span> : null}
                </div>
              </div>

              <div style={{ minWidth: "280px", display: "grid", gap: "8px", border: "1px solid #d9dfeb", borderRadius: "16px", padding: "16px", background: "#f8fafc" }}>
                <div>
                  <div style={{ color: "#5b6475", fontSize: "13px" }}>Invoice Number</div>
                  <input aria-label="Invoice number" value={invoiceNumberOverride ?? preview.invoiceNumberPreview}
                    onChange={(event) => onInvoiceNumberChange(event.target.value)} disabled={isSavePending}
                    style={{ width: "100%", boxSizing: "border-box", fontSize: "16px", fontWeight: 700 }} />
                  <div style={{ color: "#5b6475", fontSize: "12px" }}>Edit this number, or clear it to use automatic numbering.</div>
                </div>
                <div>
                  <div style={{ color: "#5b6475", fontSize: "13px" }}>Date</div>
                  <strong>{preview.issueDate}</strong>
                </div>
                <div>
                  <div style={{ color: "#5b6475", fontSize: "13px" }}>Job Reference</div>
                  <strong>{preview.jobReference}</strong>
                </div>
                <div>
                  <div style={{ color: "#5b6475", fontSize: "13px" }}>Source</div>
                  <strong>{preview.source === "quote" ? "From Quote" : "From Actuals"}</strong>
                </div>
              </div>
            </header>

            <section style={{ display: "grid", gap: "6px" }}>
              <div style={{ color: "#5b6475", fontSize: "13px", textTransform: "uppercase", letterSpacing: "0.08em" }}>Invoice To</div>
              <strong style={{ fontSize: "20px" }}>{preview.customer.customerName}</strong>
              <div style={{ color: "#445168" }}>
                {preview.customer.contactName ?? preview.customer.customerName}
                {preview.customer.phone ? ` · ${preview.customer.phone}` : ""}
                {preview.customer.email ? ` · ${preview.customer.email}` : ""}
              </div>
            </section>

            {previewOptions.descriptionOfWork.trim() ? (
              <section style={{ display: "grid", gap: "6px" }}>
                <div style={{ color: "#5b6475", fontSize: "13px", textTransform: "uppercase", letterSpacing: "0.08em" }}>
                  Description of Work
                </div>
                <div style={{ color: "#172033", whiteSpace: "pre-wrap", lineHeight: 1.5 }}>
                  {previewOptions.descriptionOfWork.trim()}
                </div>
              </section>
            ) : null}

            <section style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", minWidth: "520px" }}>
                <thead>
                  <tr style={{ textAlign: "left", borderBottom: "1px solid #d9dfeb" }}>
                    <th style={{ padding: "10px 0" }}>Description</th>
                    <th style={{ padding: "10px 0" }}>Qty</th>
                    <th style={{ padding: "10px 0" }}>Unit</th>
                    {previewOptions.showItemPrices ? <th style={{ padding: "10px 0" }}>Unit Price</th> : null}
                    {previewOptions.showItemPrices ? <th style={{ padding: "10px 0", textAlign: "right" }}>Line Total</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {previewSections.map((section) => (
                    <Fragment key={section.name}>
                      <tr key={`${section.name}:header`} style={{ borderBottom: "1px solid #d9dfeb", background: "#f8fafc" }}>
                        <td colSpan={previewOptions.showItemPrices ? 5 : 3} style={{ padding: "10px 8px" }}>
                          <div style={{ display: "flex", justifyContent: "space-between", gap: "16px", flexWrap: "wrap" }}>
                            <strong>{section.name}</strong>
                            <strong>{formatMoney(section.subtotal)}</strong>
                          </div>
                        </td>
                      </tr>
                      {section.lines.map((line) => (
                        <tr key={line.id} style={{ borderBottom: "1px solid #eef2f6" }}>
                          <td style={{ padding: "12px 0" }}>{line.description}</td>
                          <td style={{ padding: "12px 0" }}>{line.quantity}</td>
                          <td style={{ padding: "12px 0" }}>{line.unit}</td>
                          {previewOptions.showItemPrices ? <td style={{ padding: "12px 0" }}>{formatMoney(line.unitPrice)}</td> : null}
                          {previewOptions.showItemPrices ? (
                            <td style={{ padding: "12px 0", textAlign: "right", fontWeight: 700 }}>{formatMoney(line.subtotal)}</td>
                          ) : null}
                        </tr>
                      ))}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </section>

            <section
              style={{ display: "grid", gap: "10px", justifySelf: "end", minWidth: "320px", width: "100%", maxWidth: "360px" }}
            >
              <div style={{ border: "1px solid #d9dfeb", borderRadius: "14px", padding: "14px", display: "grid", gap: "8px", background: "#fafcff" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: "16px" }}>
                  <span style={{ color: "#5b6475" }}>Materials</span>
                  <strong>{formatMoney(materialSubtotal)}</strong>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", gap: "16px" }}>
                  <span style={{ color: "#5b6475" }}>Labour</span>
                  <strong>{formatMoney(laborSubtotal)}</strong>
                </div>
              </div>

              <div style={{ border: "1px solid #d9dfeb", borderRadius: "14px", padding: "14px", display: "grid", gap: "8px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: "16px" }}>
                  <span style={{ color: "#5b6475" }}>Subtotal</span>
                  <strong>{formatMoney(preview.subtotal)}</strong>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", gap: "16px" }}>
                  <span style={{ color: "#5b6475" }}>Tax</span>
                  <strong>{formatMoney(preview.taxAmount)}</strong>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", gap: "16px", fontSize: "18px", paddingTop: "6px", borderTop: "1px solid #eef2f6" }}>
                  <span>Grand Total</span>
                  <strong>{formatMoney(preview.total)}</strong>
                </div>
              </div>
            </section>
          </article>
        ) : (
          <section style={{ border: "1px dashed #d9dfeb", borderRadius: "16px", padding: "22px", color: "#5b6475" }}>
            Generate a preview to review invoice lines before saving.
          </section>
        )}
    </Modal>
  );
}
