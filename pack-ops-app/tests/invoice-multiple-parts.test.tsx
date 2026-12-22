import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { InvoiceGenerationPanel } from "@/features/invoices/components/InvoiceGenerationPanel";
import type { ActualInvoiceControls } from "@/domain/invoices/types";
import {
  buildInvoicePreviewFromActuals, buildInvoicePreviewFromDraft,
  createEditableInvoiceDraftLines, InvoiceGenerationService,
} from "@/services/invoices/invoice-generation-service";

const controls = { laborSellRate: 100, materialMarkupPercent: 20, taxRate: 0.05 };
const base: any = {
  jobId: "job", contactId: "contact", company: { name: "Test", addressLines: [] },
  customer: { customerName: "Example" }, invoiceNumberPreview: "TEST",
  materials: ["Kitchen", "Garage", "Office", "Kitchen"].map((sectionName, i) => ({
    id: String(i), sectionName, description: "Box", catalogItemId: "box",
    unit: "each", quantity: 1, unitCost: 10,
  })),
  labor: ["Kitchen", "Garage", "Office", null].map((sectionName, i) => ({
    id: String(i), sectionName, hours: i + 1, description: "Install",
  })),
  manualActuals: ["Garage", "Office"].map(sectionName => ({
    id: sectionName, sectionName, category: "equipment", description: "Lift",
    quantity: 1, unitCost: 50, totalCost: 50,
  })),
};

it("saves only selected actuals with separate labour, shared SKUs, manual costs and tax", async () => {
  const original = structuredClone(base);
  const preview = buildInvoicePreviewFromActuals(base, {
    ...controls, invoicePartNames: ["Kitchen", " Garage ", "Kitchen"],
  });
  const draft = buildInvoicePreviewFromDraft(preview, createEditableInvoiceDraftLines(preview))!;
  const rpc = vi.fn().mockResolvedValue({ data: "new-invoice" });
  const service = { assertCanGenerateInvoices() {}, context: { orgId: "org" }, client: { rpc } };
  await InvoiceGenerationService.prototype.savePreview.call(service as any, draft, "TEST");
  expect(rpc).toHaveBeenCalledTimes(1);
  const [method, payload] = rpc.mock.calls[0];
  expect(method).toBe("fn_create_invoice_from_snapshot");
  expect(payload).toMatchObject({ p_job_id: "job", p_subtotal: 386, p_tax_amount: 19.3, p_total: 405.3 });
  expect(payload.p_lines.map((l: any) => [l.sectionName, l.description, l.quantity, l.subtotal])).toEqual([
    ["Kitchen", "Box", 2, 24], ["Garage", "Box", 1, 12], ["Garage", "Lift", 1, 50],
    ["Kitchen", "Labour", 1, 100], ["Garage", "Labour", 2, 200],
  ]);
  expect(base).toEqual(original);
});

it("allows adding and removing parts, clearing the selection and restoring All Parts", () => {
  const save = vi.fn();
  function Harness() {
    const [current, change] = useState<ActualInvoiceControls>(controls);
    const preview = buildInvoicePreviewFromActuals(base, current);
    const props = {
      preview, draftLines: createEditableInvoiceDraftLines(preview), draftValidation: [],
      selectedSource: "actuals", actualInvoiceControls: current, onActualInvoiceControlsChange: change,
      actualPartOptions: ["General", "Kitchen", "Garage", "Office"],
      previewOptions: { showMaterials: true, showLabour: true, showItemPrices: true, descriptionOfWork: "" },
      onSave: () => save(preview), onClose: vi.fn(),
    };
    return <InvoiceGenerationPanel {...props as any} />;
  }
  render(<Harness />);
  const button = (name: string) => screen.getByRole("button", { name });
  const click = (name: string) => fireEvent.click(button(name));
  expect(button("All Parts").getAttribute("aria-pressed")).toBe("true");
  click("Kitchen");
  click("Garage");
  expect(button("All Parts").getAttribute("aria-pressed")).toBe("false");
  click("Save Invoice");
  expect(save.mock.calls[0][0].total).toBe(405.3);
  click("Garage");
  click("Kitchen");
  expect((button("Save Invoice") as HTMLButtonElement).disabled).toBe(true);
  click("General");
  click("Kitchen");
  click("Save Invoice");
  expect(save.mock.calls[1][0].subtotal).toBe(524);
  click("All Parts");
  click("Save Invoice");
  expect(save.mock.calls[2][0].subtotal).toBe(1148);
});
