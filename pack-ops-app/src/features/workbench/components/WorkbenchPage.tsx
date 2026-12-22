import {AddressSearch} from "@/components/address/AddressSearch";
import {JobOverheadsPanel} from "@/features/reports/components/JobOverheadsPanel";
import { RenamePart } from "@/components/parts/RenamePart";
import { JobQuotePlan } from "./JobQuotePlan";
import type {WorkbenchJobCard} from "@/services/workbench/workbench-service";
import { JobTaskBoard } from "@/features/jobs/components/JobTaskBoard";
import { readTaskContext, jobTasks, isTaskOpen } from "@/services/jobs/job-organization";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  Calculator,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Info,
  LogOut,
  MoreVertical,
  Paperclip,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Square,
  StickyNote,
  Upload,
  UserPlus,
  X,
} from "lucide-react";

import { useAuthContext } from "@/app/contexts/auth-context";
import { useUiStore } from "@/app/store/ui-store";
import { getSupabaseClient } from "@/data/supabase/client";
import { JOB_STATUSES, JOB_WAITING_REASONS, type JobStatus } from "@/domain/enums";
import type { UserId } from "@/domain/ids";
import type {
  ActualInvoiceControls,
  ActualsInvoicePreviewBase,
  EditableInvoiceDraftLine,
  InvoiceGenerationPreview,
  InvoiceGenerationSource,
  SavedInvoiceSummary,
} from "@/domain/invoices/types";
import type { Job, JobAssignment, JobMaterialView } from "@/domain/jobs/types";
import type { TimeEntry } from "@/domain/time-entries/types";
import type { JobManualActualCategory, JobManualActualCostLine } from "@/domain/jobs/types";
import {
  calculateTsbcElectricalPermitFee,
  currentTsbcFeeScheduleYear,
  isTsbcPermitLine,
  parseTsbcPermitSelection,
  serializeTsbcPermitSelection,
  TSBC_PERMIT_DESCRIPTION,
  TSBC_PERMIT_SECTION,
  TSBC_PERMIT_TYPE_OPTIONS,
  type TsbcPermitSelection,
} from "@/domain/permits/tsbc-electrical-fees";
import {
  getSelectableJobStatuses,
  getWorkbenchJobPhaseLabel,
  getWorkbenchWaitingReasonLabel,
} from "@/domain/jobs/status";
import { deriveTimeEntryDraftElapsedLabel } from "@/domain/time-entries/draft";
import { InvoiceGenerationPanel } from "@/features/invoices/components/InvoiceGenerationPanel";
import { SavedInvoicePreviewPanel } from "@/features/invoices/components/SavedInvoicePreviewPanel";
import { AssemblySearchSelect } from "@/features/quotes/components/AssemblySearchSelect";
import { SavePartAssemblyButton } from "./SavePartAssemblyButton";
import { MaterialSearchSelect } from "@/features/materials/components/MaterialSearchSelect";
import {
  badgeStyle,
  cardStyle as mobileCardStyle,
  feedbackStyle,
  floatingButtonStyle,
  pageStyle,
  subtitleStyle,
  titleStyle,
} from "@/features/shared/ui/mobile-styles";
import {
  buildInvoicePreviewFromActuals,
  buildInvoicePreviewFromDraft,
  createEditableInvoiceDraftLines,
  InvoiceGenerationService,
} from "@/services/invoices/invoice-generation-service";
import { CreateJobPanel } from "@/features/workbench/components/CreateJobPanel";
import { EditableTimeEntryItem } from "@/features/workbench/components/EditableTimeEntryItem";
import { TimeTrackerPanel } from "@/features/workbench/components/TimeTrackerPanel";
import { useWorkbenchSlice } from "@/features/workbench/hooks/use-workbench-slice";
import { Button, Card, Modal, useConfirm } from "@/ui";

type JobScreen = "main" | "attachments" | "actuals";
const ADD_NEW_JOB_TYPE_VALUE = "__add_new_job_type__";

type EditJobDraft = {
  address: string;
  title: string;
  fieldName: string;
  contactId: string;
  description: string;
  estimatedHours: string;
  status: JobStatus;
  waitingReason: string;
  jobTypeId: string;
  isInternalOverhead: boolean;
};
type ScheduleJobDraft = {
  day: string;
  startTime: string;
  durationHours: string;
  userId: string;
  notes: string;
};

function localDateInputValue(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
type InvoicePreviewOptions = {
  showMaterials: boolean;
  showLabour: boolean;
  showItemPrices: boolean;
  descriptionOfWork: string;
};
type InvoiceDraftLinePatch = Partial<
  Pick<
    EditableInvoiceDraftLine,
    "description" | "quantity" | "unit" | "unitPrice" | "unitCost" | "markupPercent" | "sectionName" | "category" | "note"
  >
>;
type JobMaterialDraft = {
  materialId: string;
  quantity: string;
  note: string;
  displayName: string;
  unit: string;
  unitCost: string;
  markupPercent: string;
  unitSell: string;
  sectionName: string;
};
type AssemblyActualDraft = {
  assemblyId: string;
  multiplier: string;
  note: string;
  sectionName: string;
  workDate: string;
  workerUserId: string;
  addLabor: boolean;
  laborSellRate: string;
};
type ActualLaborDraft = {
  workerUserId: string;
  workDate: string;
  startTime: string;
  endTime: string;
  hours: string;
  description: string;
  sectionName: string;
  hourlyRate: string;
};
type ManualActualCostDraft = {
  category: JobManualActualCategory;
  description: string;
  quantity: string;
  unitCost: string;
  totalCost: string;
  note: string;
  sectionName: string;
};

const DEFAULT_ACTUAL_INVOICE_CONTROLS: ActualInvoiceControls = {
  materialMarkupPercent: 0,
  laborSellRate: 0,
  taxRate: 0,
  invoicePartNames: null,
};
const DEFAULT_INVOICE_PREVIEW_OPTIONS: InvoicePreviewOptions = {
  showMaterials: true,
  showLabour: true,
  showItemPrices: true,
  descriptionOfWork: "",
};
const HIDDEN_JOB_STATUSES: JobStatus[] = ["invoiced", "closed", "cancelled"];

function formatDateTimeLabel(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

function formatNextScheduledLabel(startAt: string, endAt: string) {
  return `${formatDateTimeLabel(startAt)} - ${new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(endAt))}`;
}

function formatElapsedSince(startedAt: string, nowMs: number) {
  const elapsedMs = Math.max(0, nowMs - new Date(startedAt).getTime());
  const totalMinutes = Math.floor(elapsedMs / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${hours}h ${minutes.toString().padStart(2, "0")}m`;
}

function formatMoney(value: number | null) {
  if (value === null || Number.isNaN(value)) {
    return "—";
  }

  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "CAD",
    maximumFractionDigits: 2,
  }).format(value);
}

function getJobStatusLabel(status: JobStatus) {
  return status.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function normalizeJobSearchText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
}

function matchesWorkbenchJobSearch(
  item: {
    job: Job;
    contactName: string | null;
    contactSubtitle: string | null;
  },
  query: string,
): boolean {
  const normalizedQuery = normalizeJobSearchText(query);
  if (!normalizedQuery) {
    return true;
  }

  const searchText = normalizeJobSearchText(
    [
      item.job.number,
      item.job.title,
      item.job.fieldName ?? "",
      item.contactName ?? "",
      item.contactSubtitle ?? "",
      item.job.addressLine1 ?? "",
      item.job.addressLine2 ?? "",
      item.job.city ?? "",
      item.job.region ?? "",
      item.job.postalCode ?? "",
      item.job.description ?? "",
      item.job.tags.join(" "),
      getJobStatusLabel(item.job.status),
    ].join(" "),
  );

  if (searchText.includes(normalizedQuery)) {
    return true;
  }

  const queryTokens = normalizedQuery.split(" ").filter(Boolean);
  return queryTokens.every((token) => searchText.includes(token));
}

function buildMaterialSummary(
  items: Array<{
    catalogItemId: string | null;
    sku: string | null;
    description: string;
    unit: string;
    quantity: number;
    sectionName?: string | null;
  }>,
  options?: {
    separateBySection?: boolean;
  },
) {
  const summary = new Map<
    string,
    { key: string; description: string; sku: string | null; unit: string; quantity: number; sectionName: string | null }
  >();

  for (const item of items) {
    const normalizedSectionName = item.sectionName?.trim() || null;
    const key = options?.separateBySection
      ? `${normalizedSectionName ?? ""}::${item.catalogItemId ?? item.sku ?? item.description}::${item.unit}`
      : `${item.catalogItemId ?? item.sku ?? item.description}::${item.unit}`;
    const current = summary.get(key);
    if (current) {
      current.quantity += item.quantity;
      continue;
    }

    summary.set(key, {
      key,
      description: item.description,
      sku: item.sku,
      unit: item.unit,
      quantity: item.quantity,
      sectionName: normalizedSectionName,
    });
  }

  return Array.from(summary.values());
}

function buildCopyListText(
  items: Array<{
    catalogItemId: string | null;
    sku?: string | null;
    materialName: string;
    quantity: number;
  }>,
) {
  const grouped = new Map<string, { materialName: string; quantity: number }>();

  for (const item of items) {
    const key = item.catalogItemId ?? item.sku ?? item.materialName;
    const current = grouped.get(key);
    if (current) {
      current.quantity += item.quantity;
      continue;
    }

    grouped.set(key, {
      materialName: item.materialName,
      quantity: item.quantity,
    });
  }

  return Array.from(grouped.values())
    .map((item) => `${item.materialName} - ${item.quantity}`)
    .join("\n");
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function deriveMarginPercent(unitCost: number, unitSell: number): number | null {
  if (unitSell <= 0) {
    return null;
  }
  return roundMoney(((unitSell - unitCost) / unitSell) * 100);
}

function deriveHoursFromSlot(startTime: string, endTime: string): number | null {
  if (!startTime || !endTime) {
    return null;
  }

  const [startHours, startMinutes] = startTime.split(":").map(Number);
  const [endHours, endMinutes] = endTime.split(":").map(Number);
  if (
    startHours === undefined ||
    startMinutes === undefined ||
    endHours === undefined ||
    endMinutes === undefined
  ) {
    return null;
  }
  const startTotal = startHours * 60 + startMinutes;
  const endTotal = endHours * 60 + endMinutes;

  if (!Number.isFinite(startTotal) || !Number.isFinite(endTotal) || endTotal <= startTotal) {
    return null;
  }

  return Math.round(((endTotal - startTotal) / 60) * 100) / 100;
}

function formatManualActualCategoryLabel(category: JobManualActualCategory) {
  return category === "labor" ? "Labour" : category.charAt(0).toUpperCase() + category.slice(1);
}

function createEmptyJobMaterialDraft(): JobMaterialDraft {
  return {
    materialId: "",
    quantity: "1",
    note: "",
    displayName: "",
    unit: "",
    unitCost: "",
    markupPercent: "",
    unitSell: "",
    sectionName: "",
  };
}

function createEmptyManualActualCostDraft(): ManualActualCostDraft {
  return {
    category: "material",
    description: "",
    quantity: "1",
    unitCost: "0",
    totalCost: "0",
    note: "",
    sectionName: "",
  };
}

function buildInvoicePreviewWithOptions(
  preview: InvoiceGenerationPreview | null,
  options: InvoicePreviewOptions,
): InvoiceGenerationPreview | null {
  if (!preview) {
    return null;
  }

  const lines = preview.lines.filter((line) => {
    if (line.category === "material" && !options.showMaterials) {
      return false;
    }
    if (line.category === "labor" && !options.showLabour) {
      return false;
    }
    return true;
  });
  const subtotal = lines.reduce((total, line) => total + line.subtotal, 0);
  const roundedSubtotal = Math.round(subtotal * 100) / 100;
  const roundedTaxAmount = Math.round(roundedSubtotal * preview.taxRate * 100) / 100;
  const roundedTotal = Math.round((roundedSubtotal + roundedTaxAmount) * 100) / 100;

  return {
    ...preview,
    lines,
    subtotal: roundedSubtotal,
    taxAmount: roundedTaxAmount,
    total: roundedTotal,
    customerNotes: options.descriptionOfWork.trim() || null,
  };
}

function createManualInvoiceDraftLine(): EditableInvoiceDraftLine {
  return {
    id: `manual:${crypto.randomUUID()}`,
    description: "",
    unit: "each",
    quantity: 1,
    unitPrice: 0,
    subtotal: 0,
    sectionName: null,
    category: "other",
    note: null,
    unitCost: null,
    markupPercent: null,
    sourceKind: "manual",
    generatedSourceId: null,
    origin: "manual",
    isEdited: true,
  };
}

function recalculateInvoiceDraftLine(line: EditableInvoiceDraftLine): EditableInvoiceDraftLine {
  const quantity = Number.isFinite(line.quantity) ? Math.max(0, line.quantity) : 0;
  const unitCost =
    typeof line.unitCost === "number" && Number.isFinite(line.unitCost) ? Math.max(0, line.unitCost) : null;
  const markupPercent =
    typeof line.markupPercent === "number" && Number.isFinite(line.markupPercent)
      ? Math.max(0, line.markupPercent)
      : null;
  const unitPrice =
    unitCost !== null && markupPercent !== null && line.category === "material"
      ? Math.round(unitCost * (1 + markupPercent / 100) * 100) / 100
      : Number.isFinite(line.unitPrice)
        ? Math.max(0, line.unitPrice)
        : 0;
  const subtotal = Math.round(quantity * unitPrice * 100) / 100;

  return {
    ...line,
    description: line.description,
    quantity: Math.round(quantity * 1000) / 1000,
    unit: line.unit || "each",
    unitCost,
    markupPercent,
    unitPrice: Math.round(unitPrice * 100) / 100,
    subtotal,
  };
}

function applyInvoiceDraftLinePatch(
  line: EditableInvoiceDraftLine,
  patch: InvoiceDraftLinePatch,
): EditableInvoiceDraftLine {
  const next = {
    ...line,
    ...patch,
    isEdited: true,
  };
  return recalculateInvoiceDraftLine(next);
}

function setInvoiceDraftLineTotal(
  line: EditableInvoiceDraftLine,
  nextLineTotal: number,
): EditableInvoiceDraftLine {
  const safeLineTotal = Number.isFinite(nextLineTotal) ? Math.max(0, nextLineTotal) : 0;
  const quantity = Number.isFinite(line.quantity) && line.quantity > 0 ? line.quantity : 1;
  const unitCost = typeof line.unitCost === "number" && Number.isFinite(line.unitCost) ? line.unitCost : null;
  return applyInvoiceDraftLinePatch(line, {
    unitPrice: Math.round((safeLineTotal / quantity) * 100) / 100,
    markupPercent:
      unitCost !== null && unitCost > 0
        ? Math.round((((safeLineTotal / quantity) - unitCost) / unitCost) * 1000) / 10
        : (line.markupPercent ?? null),
  });
}

function validateInvoiceDraftLines(lines: EditableInvoiceDraftLine[]): string[] {
  const issues: string[] = [];
  lines.forEach((line, index) => {
    if (!line.description.trim()) {
      issues.push(`Line ${index + 1}: description is required.`);
    }
    if (!Number.isFinite(line.quantity) || line.quantity < 0) {
      issues.push(`Line ${index + 1}: quantity cannot be negative.`);
    }
    if (!Number.isFinite(line.unitPrice) || line.unitPrice < 0) {
      issues.push(`Line ${index + 1}: sell price cannot be negative.`);
    }
    if (typeof line.unitCost === "number" && (!Number.isFinite(line.unitCost) || line.unitCost < 0)) {
      issues.push(`Line ${index + 1}: unit cost cannot be negative.`);
    }
  });
  return issues;
}

function fallbackCopyText(text: string) {
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "true");
  textarea.style.position = "fixed";
  textarea.style.top = "0";
  textarea.style.left = "-9999px";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  textarea.setSelectionRange(0, textarea.value.length);

  try {
    return document.execCommand("copy");
  } finally {
    document.body.removeChild(textarea);
  }
}

function cardStyle(background = "#fff") {
  return {
    ...mobileCardStyle(background),
    border: "1px solid #d9dfeb",
    borderRadius: "16px",
    padding: "16px",
    background,
  } satisfies React.CSSProperties;
}

function sectionHeadingRow() {
  return {
    display: "flex",
    justifyContent: "space-between",
    gap: "12px",
    alignItems: "center",
    flexWrap: "wrap",
  } satisfies React.CSSProperties;
}

function partGroupStyle() {
  return {
    display: "grid",
    gap: "10px",
    border: "1px solid #d9dfeb",
    borderRadius: "14px",
    padding: "12px",
    minWidth: 0,
  } satisfies React.CSSProperties;
}

function SkeletonBlock({ width = "100%", height = "14px" }: { width?: string; height?: string }) {
  return (
    <span
      style={{
        display: "block",
        width,
        height,
        borderRadius: "6px",
        background: "linear-gradient(90deg, var(--color-surface-alt) 25%, #e9edec 37%, var(--color-surface-alt) 63%)",
        backgroundSize: "400% 100%",
        animation: "workbench-skeleton-pulse 1.4s ease-in-out infinite",
      }}
    />
  );
}

function JobListSkeletonRow() {
  return (
    <div style={{ ...cardStyle("#fff"), display: "grid", gap: "8px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: "12px" }}>
        <div style={{ display: "grid", gap: "6px", flex: 1 }}>
          <SkeletonBlock width="70px" height="11px" />
          <SkeletonBlock width="60%" height="16px" />
          <SkeletonBlock width="40%" height="12px" />
        </div>
        <SkeletonBlock width="64px" height="22px" />
      </div>
    </div>
  );
}

interface OverflowMenuAction {
  label: string;
  icon?: React.ReactNode;
  onSelect: () => void;
  tone?: "default" | "danger";
  disabled?: boolean;
}

function OverflowMenu({ actions, ariaLabel = "More actions" }: { actions: OverflowMenuAction[]; ariaLabel?: string }) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    function handlePointerDown(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} style={{ position: "relative", display: "inline-flex" }}>
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={ariaLabel}
        title={ariaLabel}
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          width: "36px",
          height: "36px",
          borderRadius: "8px",
          border: "1px solid var(--color-border)",
          background: "var(--color-surface)",
          color: "var(--color-text-soft)",
          cursor: "pointer",
        }}
      >
        <MoreVertical size={16} aria-hidden="true" />
      </button>
      {open ? (
        <div
          role="menu"
          style={{
            position: "absolute",
            top: "calc(100% + 6px)",
            right: 0,
            zIndex: 20,
            minWidth: "180px",
            background: "var(--color-surface)",
            border: "1px solid var(--color-border)",
            borderRadius: "10px",
            boxShadow: "var(--shadow-md)",
            padding: "6px",
            display: "grid",
            gap: "2px",
          }}
        >
          {actions.map((action) => (
            <button
              key={action.label}
              type="button"
              role="menuitem"
              disabled={action.disabled}
              onClick={() => {
                setOpen(false);
                action.onSelect();
              }}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                border: 0,
                background: "transparent",
                borderRadius: "6px",
                padding: "8px 10px",
                textAlign: "left",
                fontSize: "13px",
                fontWeight: 600,
                color: action.tone === "danger" ? "var(--color-danger)" : "var(--color-text)",
                cursor: action.disabled ? "not-allowed" : "pointer",
                opacity: action.disabled ? 0.5 : 1,
              }}
            >
              {action.icon}
              {action.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function InfoHint({ text }: { text: string }) {
  return (
    <span
      title={text}
      aria-label={text}
      tabIndex={0}
      style={{
        display: "inline-flex",
        color: "var(--color-text-soft)",
        cursor: "help",
        verticalAlign: "middle",
      }}
    >
      <Info size={14} aria-hidden="true" />
    </span>
  );
}

interface JobListRowCardProps {
  item: WorkbenchJobCard;
  badge: { background: string; color: string; label: string };
  onOpen: () => void;
}

function JobListRowCard({ item, badge, onOpen }: JobListRowCardProps) {
  return (
    <div style={{ ...cardStyle("#fff"), display: "grid", gap: "8px" }}>
      <button
        type="button"
        onClick={onOpen}
        style={{
          border: 0,
          background: "transparent",
          padding: 0,
          margin: 0,
          textAlign: "left",
          width: "100%",
          display: "grid",
          gap: "8px",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", alignItems: "start" }}>
          <div>
            <div style={{ color: "var(--color-text-soft)", fontSize: "13px", fontWeight: 700 }}>{item.job.number}</div>
            <strong style={{ fontSize: "18px" }}>{item.job.title}</strong>
            {item.job.fieldName ? (
              <div style={{ color: "#0a4f45", fontSize: "13px", fontWeight: 700, marginTop: "4px" }}>
                {item.job.fieldName}
              </div>
            ) : null}
            {item.contactName ? (
              <div style={{ color: "var(--color-text)", fontSize: "15px", fontWeight: 600, marginTop: "6px" }}>
                {item.contactName}
              </div>
            ) : null}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <span style={badgeStyle(badge.background, badge.color)}>{badge.label}</span>
            <ChevronRight size={16} aria-hidden="true" style={{ color: "var(--color-text-soft)" }} />
          </div>
        </div>
        <div style={{ display: "grid", gap: "4px" }}>
          {item.contactSubtitle ? (
            <div style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>{item.contactSubtitle}</div>
          ) : null}
          <div style={{fontSize:13,color:"var(--color-text-soft)"}}>{jobTasks(item.actionItems,item.job.id).filter(isTaskOpen).length} tasks to do · {item.neededMaterialsCount} pickup items · {item.assignments.length} crew assigned</div>
          {item.job.description ? (
            <div style={{ color: "var(--color-text-soft)", fontSize: "14px",display:"-webkit-box",WebkitLineClamp:2,WebkitBoxOrient:"vertical",overflow:"hidden" }}>{item.job.description}</div>
          ) : null}
        </div>
      </button>
    </div>
  );
}

interface AssignmentChipListProps {
  assignments: JobAssignment[];
  getUserLabel: (userId: JobAssignment["userId"]) => string;
  canManage: boolean;
  isRemoving: boolean;
  onRemove: (assignmentId: JobAssignment["id"], userLabel: string) => void;
  emptyLabel: string;
}

function AssignmentChipList({
  assignments,
  getUserLabel,
  canManage,
  isRemoving,
  onRemove,
  emptyLabel,
}: AssignmentChipListProps) {
  if (assignments.length === 0) {
    return <div style={{ color: "var(--color-text-soft)" }}>{emptyLabel}</div>;
  }

  return (
    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
      {assignments.map((assignment) => {
        const userLabel = getUserLabel(assignment.userId);

        return (
          <span
            key={assignment.id}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              padding: "10px 12px",
              borderRadius: "999px",
              background: "#ffffff",
              border: "1px solid #d9dfeb",
              fontSize: "14px",
            }}
          >
            <span>{userLabel}</span>
            {canManage ? (
              <button
                type="button"
                onClick={() => onRemove(assignment.id, userLabel)}
                disabled={isRemoving}
                aria-label={`Remove ${userLabel}`}
                style={{
                  border: 0,
                  background: "transparent",
                  padding: 0,
                  color: "#7a2430",
                  fontWeight: 700,
                  lineHeight: 1,
                  display: "inline-flex",
                }}
              >
                <X size={13} aria-hidden="true" />
              </button>
            ) : null}
          </span>
        );
      })}
    </div>
  );
}

interface ActualMaterialEditorCardProps {
  item: JobMaterialView;
  isSaving: boolean;
  isDeleting: boolean;
  isDuplicating: boolean;
  actualPartOptions: string[];
  onSave: (input: {
    jobMaterialId: string;
    catalogItemId: string;
    quantity: number;
    note?: string | null;
    displayName?: string | null;
    skuSnapshot?: string | null;
    unitSnapshot?: string | null;
    unitCost?: number | null;
    unitSell?: number | null;
    markupPercent?: number | null;
    sectionName?: string | null;
  }) => void;
  onDelete: () => void;
  onDuplicate: () => void;
}

interface ManualActualCostEditorCardProps {
  item: JobManualActualCostLine;
  isSaving: boolean;
  isDeleting: boolean;
  actualPartOptions: string[];
  onSave: (input: {
    id: string;
    category: JobManualActualCategory;
    description: string;
    quantity: number;
    unitCost: number;
    totalCost: number;
    note?: string | null;
    sectionName?: string | null;
  }) => void;
  onDelete: () => void;
}

function ActualMaterialEditorCard({
  item,
  isSaving,
  isDeleting,
  isDuplicating,
  actualPartOptions,
  onSave,
  onDelete,
  onDuplicate,
}: ActualMaterialEditorCardProps) {
  const [displayName, setDisplayName] = useState(item.displayName ?? item.materialName);
  const [quantity, setQuantity] = useState(String(item.quantity));
  const [unit, setUnit] = useState(item.unitSnapshot ?? item.materialUnit);
  const [unitCost, setUnitCost] = useState(String(item.unitCost ?? item.currentCatalogCost ?? 0));
  const [note, setNote] = useState(item.note ?? "");
  const [isEditing, setIsEditing] = useState(false);

  useEffect(() => {
    setDisplayName(item.displayName ?? item.materialName);
    setQuantity(String(item.quantity));
    setUnit(item.unitSnapshot ?? item.materialUnit);
    setUnitCost(String(item.unitCost ?? item.currentCatalogCost ?? 0));
    setNote(item.note ?? "");
    setIsEditing(false);
  }, [
    item.currentCatalogCost,
    item.displayName,
    item.id,
    item.materialName,
    item.materialUnit,
    item.note,
    item.quantity,
    item.unitCost,
    item.unitSnapshot,
  ]);

  const quantityNumber = Number(quantity) || 0;
  const unitCostNumber = Number(unitCost) || 0;
  const extendedCost = roundMoney(quantityNumber * unitCostNumber);

  function handlePartChange(nextPart: string) {
    onSave({
      jobMaterialId: String(item.id),
      catalogItemId: String(item.catalogItemId),
      quantity: item.quantity,
      note: item.note,
      displayName: item.displayName,
      skuSnapshot: item.skuSnapshot ?? item.materialSku,
      unitSnapshot: item.unitSnapshot ?? item.materialUnit,
      unitCost: item.unitCost,
      unitSell: null,
      markupPercent: null,
      sectionName: nextPart === "General" ? null : nextPart,
    });
  }

  return (
    <div style={{ ...cardStyle("#fafcff"), padding: "14px", display: "grid", gap: "10px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", alignItems: "start", flexWrap: "wrap" }}>
        <div style={{ display: "grid", gap: "6px" }}>
          <strong>{displayName || item.materialName}</strong>
          <div style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>
            {item.materialSku ? `${item.materialSku} · ` : ""}
            {item.sourceAssemblyName ? `From ${item.sourceAssemblyName}` : "Manual actual"}
          </div>
          <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "13px" }}>
            <span style={{ color: "var(--color-text-soft)" }}>Part</span>
            <select
              value={item.sectionName?.trim() || "General"}
              onChange={(event) => handlePartChange(event.target.value)}
              disabled={isSaving}
            >
              {actualPartOptions.map((partName) => (
                <option key={partName} value={partName}>
                  {partName}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <Button type="button" variant="secondary" size="sm" onClick={() => setIsEditing((current) => !current)} disabled={isSaving}>
            {isEditing ? "Collapse" : "Edit"}
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={onDuplicate} loading={isDuplicating}>
            Duplicate
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={onDelete} loading={isDeleting}>
            Delete
          </Button>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "10px" }}>
        <div>
          <div style={{ color: "var(--color-text-soft)", fontSize: "12px" }}>Quantity</div>
          <strong>{quantityNumber} {unit || item.materialUnit}</strong>
        </div>
        <div>
          <div style={{ color: "var(--color-text-soft)", fontSize: "12px" }}>Unit Cost</div>
          <strong>{formatMoney(unitCostNumber)}</strong>
        </div>
        <div>
          <div style={{ color: "var(--color-text-soft)", fontSize: "12px" }}>Extended Cost</div>
          <strong>{formatMoney(extendedCost)}</strong>
        </div>
        <div>
          <div style={{ color: "var(--color-text-soft)", fontSize: "12px" }}>Current Catalog</div>
          <strong>
            {formatMoney(item.currentCatalogCost)} / {item.materialUnit}
          </strong>
        </div>
        <div>
          <div style={{ color: "var(--color-text-soft)", fontSize: "12px" }}>Sell Price</div>
          <strong>Generated in invoice</strong>
        </div>
      </div>

      {isEditing ? (
        <>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
              gap: "8px",
              minWidth: 0,
            }}
          >
            <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="Material name" />
            <input value={quantity} onChange={(event) => setQuantity(event.target.value)} inputMode="decimal" placeholder="Qty" />
            <input value={unit} onChange={(event) => setUnit(event.target.value)} placeholder="Unit" />
            <input value={unitCost} onChange={(event) => setUnitCost(event.target.value)} inputMode="decimal" placeholder="Unit cost" />
          </div>

          <input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Note / location / install detail" />

          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <Button
              type="button"
              variant="primary"
              onClick={() => {
                onSave({
                  jobMaterialId: String(item.id),
                  catalogItemId: String(item.catalogItemId),
                  quantity: quantityNumber,
                  note: note || null,
                  displayName: displayName || null,
                  skuSnapshot: item.skuSnapshot ?? item.materialSku,
                  unitSnapshot: unit || null,
                  unitCost: unitCost.trim() ? unitCostNumber : null,
                  unitSell: null,
                  markupPercent: null,
                  sectionName: item.sectionName ?? null,
                });
                setIsEditing(false);
              }}
              disabled={!displayName.trim() || quantityNumber <= 0}
              loading={isSaving}
            >
              Save Changes
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setDisplayName(item.displayName ?? item.materialName);
                setQuantity(String(item.quantity));
                setUnit(item.unitSnapshot ?? item.materialUnit);
                setUnitCost(String(item.unitCost ?? item.currentCatalogCost ?? 0));
                setNote(item.note ?? "");
                setIsEditing(false);
              }}
              disabled={isSaving}
            >
              Cancel
            </Button>
          </div>
        </>
      ) : null}
    </div>
  );
}

function ManualActualCostEditorCard({
  item,
  isSaving,
  isDeleting,
  actualPartOptions,
  onSave,
  onDelete,
}: ManualActualCostEditorCardProps) {
  const [category, setCategory] = useState<JobManualActualCategory>(item.category);
  const [description, setDescription] = useState(item.description);
  const [quantity, setQuantity] = useState(String(item.quantity));
  const [unitCost, setUnitCost] = useState(String(item.unitCost));
  const [totalCost, setTotalCost] = useState(String(item.totalCost));
  const [note, setNote] = useState(item.note ?? "");
  const [isEditing, setIsEditing] = useState(false);

  useEffect(() => {
    setCategory(item.category);
    setDescription(item.description);
    setQuantity(String(item.quantity));
    setUnitCost(String(item.unitCost));
    setTotalCost(String(item.totalCost));
    setNote(item.note ?? "");
    setIsEditing(false);
  }, [item]);

  const quantityNumber = Number(quantity) || 0;
  const unitCostNumber = Number(unitCost) || 0;
  const totalCostNumber = Number(totalCost) || 0;

  function handlePartChange(nextPart: string) {
    onSave({
      id: String(item.id),
      category: item.category,
      description: item.description,
      quantity: item.quantity,
      unitCost: item.unitCost,
      totalCost: item.totalCost,
      note: item.note,
      sectionName: nextPart === "General" ? null : nextPart,
    });
  }

  return (
    <div style={{ ...cardStyle("#fafcff"), padding: "14px", display: "grid", gap: "10px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", alignItems: "start", flexWrap: "wrap" }}>
        <div style={{ display: "grid", gap: "6px" }}>
          <strong>{description || "Manual actual cost"}</strong>
          <div style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>
            {formatManualActualCategoryLabel(category)}
          </div>
          <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "13px" }}>
            <span style={{ color: "var(--color-text-soft)" }}>Part</span>
            <select
              value={item.sectionName?.trim() || "General"}
              onChange={(event) => handlePartChange(event.target.value)}
              disabled={isSaving}
            >
              {actualPartOptions.map((partName) => (
                <option key={partName} value={partName}>
                  {partName}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <Button type="button" variant="secondary" size="sm" onClick={() => setIsEditing((current) => !current)} disabled={isSaving}>
            {isEditing ? "Collapse" : "Edit"}
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={onDelete} loading={isDeleting}>
            Delete
          </Button>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: "10px" }}>
        <div>
          <div style={{ color: "var(--color-text-soft)", fontSize: "12px" }}>Quantity</div>
          <strong>{quantityNumber}</strong>
        </div>
        <div>
          <div style={{ color: "var(--color-text-soft)", fontSize: "12px" }}>Unit Cost</div>
          <strong>{formatMoney(unitCostNumber)}</strong>
        </div>
        <div>
          <div style={{ color: "var(--color-text-soft)", fontSize: "12px" }}>Total Cost</div>
          <strong>{formatMoney(totalCostNumber)}</strong>
        </div>
      </div>

      {isEditing ? (
        <>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
              gap: "8px",
              minWidth: 0,
            }}
          >
            <select value={category} onChange={(event) => setCategory(event.target.value as JobManualActualCategory)}>
              <option value="labor">Labour</option>
              <option value="material">Material</option>
              <option value="equipment">Equipment</option>
              <option value="subcontractor">Subcontractor</option>
              <option value="other">Other</option>
            </select>
            <input value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Description" />
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: "8px" }}>
            <input
              value={quantity}
              onChange={(event) => {
                const nextQuantity = event.target.value;
                setQuantity(nextQuantity);
                const nextQuantityNumber = Number(nextQuantity) || 0;
                const nextTotal = roundMoney(nextQuantityNumber * unitCostNumber);
                setTotalCost(String(nextTotal));
              }}
              inputMode="decimal"
              placeholder="Qty"
            />
            <input
              value={unitCost}
              onChange={(event) => {
                const nextUnitCost = event.target.value;
                setUnitCost(nextUnitCost);
                const nextUnitCostNumber = Number(nextUnitCost) || 0;
                const nextTotal = roundMoney(quantityNumber * nextUnitCostNumber);
                setTotalCost(String(nextTotal));
              }}
              inputMode="decimal"
              placeholder="Unit cost"
            />
            <input
              value={totalCost}
              onChange={(event) => {
                const nextTotalCost = event.target.value;
                setTotalCost(nextTotalCost);
                const nextTotalNumber = Number(nextTotalCost) || 0;
                if (quantityNumber > 0) {
                  setUnitCost(String(roundMoney(nextTotalNumber / quantityNumber)));
                }
              }}
              inputMode="decimal"
              placeholder="Total cost"
            />
          </div>

          <input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Optional note" />

          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <Button
              type="button"
              variant="primary"
              onClick={() => {
                onSave({
                  id: String(item.id),
                  category,
                  description,
                  quantity: quantityNumber,
                  unitCost: unitCostNumber,
                  totalCost: totalCostNumber,
                  note: note || null,
                  sectionName: item.sectionName ?? null,
                });
                setIsEditing(false);
              }}
              disabled={!description.trim() || quantityNumber < 0 || unitCostNumber < 0 || totalCostNumber < 0}
              loading={isSaving}
            >
              Save Changes
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setCategory(item.category);
                setDescription(item.description);
                setQuantity(String(item.quantity));
                setUnitCost(String(item.unitCost));
                setTotalCost(String(item.totalCost));
                setNote(item.note ?? "");
                setIsEditing(false);
              }}
              disabled={isSaving}
            >
              Cancel
            </Button>
          </div>
        </>
      ) : null}
    </div>
  );
}

export function WorkbenchPage() {
  const {currentUser,signOut}=useAuthContext();
  return currentUser ? <AuthenticatedWorkbenchPage key={currentUser.user.id} currentUser={currentUser} signOut={signOut} /> : null;
}
function AuthenticatedWorkbenchPage({currentUser,signOut}: {currentUser: NonNullable<ReturnType<typeof useAuthContext>["currentUser"]>;signOut: ReturnType<typeof useAuthContext>["signOut"]}) {
  const { confirm } = useConfirm();
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [jobScreen, setJobScreen] = useState<JobScreen>("main");
  const [showCreateJob, setShowCreateJob] = useState(false);
  const [jobStatusFilter, setJobStatusFilter] = useState<"all" | JobStatus>("all");
  const [jobSearch, setJobSearch] = useState("");
  const [jobFocus,setJobFocus]=useState<"all"|"tasks"|"materials"|"billing">("all");
  const [showAllActivity,setShowAllActivity]=useState(false);
  const [activitySummaryDays, setActivitySummaryDays] = useState<7 | 30>(7);
  const [showCompanyActivity, setShowCompanyActivity] = useState(true);
  const [showAssignPeople, setShowAssignPeople] = useState(false);
  const [showHiddenJobs, setShowHiddenJobs] = useState(() => {
    if (typeof window === "undefined") {
      return false;
    }
    try { return window.localStorage.getItem("pack-ops:show-hidden-jobs") === "true"; } catch { return false; }
  });
  const [showEditJob, setShowEditJob] = useState(false);
  const [showScheduleJob, setShowScheduleJob] = useState(false);
  const [scheduleJobDraft, setScheduleJobDraft] = useState<ScheduleJobDraft>({
    day: localDateInputValue(),
    startTime: "08:00",
    durationHours: "8",
    userId: "",
    notes: "",
  });
  const [showManualActualComposer, setShowManualActualComposer] = useState(false);
  const [showInvoiceGenerator, setShowInvoiceGenerator] = useState(false);
  const [invoiceSource, setInvoiceSource] = useState<InvoiceGenerationSource>("quote");
  const [invoiceQuotePreview, setInvoiceQuotePreview] = useState<InvoiceGenerationPreview | null>(null);
  const [invoiceActualsBase, setInvoiceActualsBase] = useState<ActualsInvoicePreviewBase | null>(null);
  const [invoiceActualsControls, setInvoiceActualsControls] = useState<ActualInvoiceControls>(DEFAULT_ACTUAL_INVOICE_CONTROLS);
  const [invoicePreviewOptions, setInvoicePreviewOptions] = useState<InvoicePreviewOptions>(DEFAULT_INVOICE_PREVIEW_OPTIONS);
  const [invoiceNumberOverride, setInvoiceNumberOverride] = useState<string | null>(null);
  const [invoiceDraftLines, setInvoiceDraftLines] = useState<EditableInvoiceDraftLine[]>([]);
  const [selectedSavedInvoice, setSelectedSavedInvoice] = useState<SavedInvoiceSummary | null>(null);
  const [editJobDraft, setEditJobDraft] = useState<EditJobDraft | null>(null);
  const [isAddingEditJobType, setIsAddingEditJobType] = useState(false);
  const [newEditJobTypeName, setNewEditJobTypeName] = useState("");
  const [localFeedback, setLocalFeedback] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [assignmentSearch, setAssignmentSearch] = useState("");
  const [newActualPartName, setNewActualPartName] = useState("");
  const [activityNoteDraft, setActivityNoteDraft] = useState("");
  const [neededMaterialDraft, setNeededMaterialDraft] = useState<JobMaterialDraft>(createEmptyJobMaterialDraft);
  const [usedMaterialDraft, setUsedMaterialDraft] = useState<JobMaterialDraft>(createEmptyJobMaterialDraft);
  const [manualActualCostDraft, setManualActualCostDraft] = useState<ManualActualCostDraft>(createEmptyManualActualCostDraft);
  const [assemblyActualDraft, setAssemblyActualDraft] = useState<AssemblyActualDraft>({
    assemblyId: "",
    multiplier: "1",
    note: "",
    sectionName: "",
    workDate: new Date().toISOString().slice(0, 10),
    workerUserId: "",
    addLabor: true,
    laborSellRate: "",
  });
  const [actualLaborDraft, setActualLaborDraft] = useState<ActualLaborDraft>({
    workerUserId: "",
    workDate: new Date().toISOString().slice(0, 10),
    startTime: "",
    endTime: "",
    hours: "1",
    description: "On-site work",
    sectionName: "",
    hourlyRate: "",
  });
  const [estimatedCopyFeedback, setEstimatedCopyFeedback] = useState("");
  const [neededCopyFeedback, setNeededCopyFeedback] = useState("");
  const [usedCopyFeedback, setUsedCopyFeedback] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [isMobileLayout, setIsMobileLayout] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth <= 820 : false,
  );
  const activityNoteRef = useRef<HTMLTextAreaElement | null>(null);
  const attachmentInputRef = useRef<HTMLInputElement | null>(null);
  const neededMaterialSearchRef = useRef<{ focus: () => void; clear: () => void } | null>(null);
  const usedMaterialSearchRef = useRef<{ focus: () => void; clear: () => void } | null>(null);
  const assemblySearchRef = useRef<{ focus: () => void; clear: () => void } | null>(null);
  const manualActualSectionRef = useRef<HTMLElement | null>(null);
  const manualActualComposerCardRef = useRef<HTMLDivElement | null>(null);
  const manualActualDescriptionRef = useRef<HTMLInputElement | null>(null);
  const client = getSupabaseClient(import.meta.env);
  const selectedWorkbenchJobId = useUiStore((state) => state.selectedWorkbenchJobId);
  const setSelectedWorkbenchJobId = useUiStore((state) => state.setSelectedWorkbenchJobId);

  const currentUserId = String(currentUser.user.id);

  const {
    capabilities,
    createActionItem,
    resolveActionItem,
    jobsQuery,
    queueQuery,
    contactsQuery,
    jobTypeOptionsQuery,
    assignableUsersQuery,
    actualPartOptions,
    renameActualPart,
    addActualPart: addActualPartToSlice,
    createJob,
    createJobType,
    scheduleJob,
    createQuickContact,
    assignCurrentUser,
    assignJob,
    removeJobAssignment,
    updateJob,
    updateJobStatus,
    archiveJob,
    createActualTimeEntry,
    updateTimeEntry,
    deleteTimeEntry,
    flushSync,
    refreshWorkbench,
    timeEntryDraft,
    activeRunningTimerDraft,
    isSavingTimeEntryDraft,
    startTimer,
    startManualEntry,
    updateTimeEntryDraft,
    updateActiveRunningTimerDraft,
    stopTimer,
    saveTimeEntryDraft,
    discardTimeEntryDraft,
    feedback,
    syncStatus,
    jobWorkspaceQuery,
    attachmentPreviewUrlsQuery,
    activeTimersQuery,
    addJobNote,
    uploadJobAttachment,
    deleteJobAttachment,
    createJobMaterial,
    updateJobMaterial,
    deleteJobMaterial,
    markMaterialPickedUp,
    duplicateJobMaterial,
    addAssemblyToActuals,
    createManualActualCostLine,
    updateManualActualCostLine,
    deleteManualActualCostLine,
    openAttachment,
  } = useWorkbenchSlice(currentUser, {
    loadContacts: showCreateJob || showEditJob,
    loadJobTypes: showCreateJob,
    selectedJobId,
    activeTab: jobScreen === "attachments" ? "attachments" : jobScreen === "actuals" ? "actuals" : "activity",
  });

  const jobs = useMemo(
    () => [...(jobsQuery.data ?? [])].sort((left, right) =>
      Number(right.job.tags.includes("internal-overhead")) - Number(left.job.tags.includes("internal-overhead")),
    ),
    [jobsQuery.data],
  );
  const statusFilteredJobs = jobs.filter((item) => jobStatusFilter === "all" || item.job.status === jobStatusFilter);
  const searchFilteredJobs = statusFilteredJobs.filter((item) => matchesWorkbenchJobSearch(item, jobSearch));
  const activeJobs = searchFilteredJobs.filter((item) => !HIDDEN_JOB_STATUSES.includes(item.job.status))
    .filter(item => jobFocus === "all" || (jobFocus === "tasks" && jobTasks(item.actionItems,item.job.id).some(isTaskOpen))
      || (jobFocus === "materials" && item.neededMaterialsCount > 0)
      || (jobFocus === "billing" && ["work_complete","ready_to_invoice"].includes(item.job.status)));
  const hiddenJobs = searchFilteredJobs.filter((item) => HIDDEN_JOB_STATUSES.includes(item.job.status));
  const contacts = contactsQuery.data ?? [];
  const assignableUsers = assignableUsersQuery.data ?? [];
  const activeTimers = activeTimersQuery.data ?? [];
  const selectedJob = jobs.find((item) => item.job.id === selectedJobId) ?? null;
  const jobWorkspace = jobWorkspaceQuery.data ?? null;
  const permitActualLine = (jobWorkspace?.manualActualCostLines ?? []).find(isTsbcPermitLine) ?? null;
  const permitActualSelection = parseTsbcPermitSelection(permitActualLine?.note);
  const queueCount = queueQuery.data ?? 0;
  const attachmentPreviewUrls = attachmentPreviewUrlsQuery.data ?? {};
  const invoiceService = useMemo(
    () =>
      new InvoiceGenerationService(
        {
          orgId: currentUser.user.orgId,
          actorUserId: currentUser.user.id,
        },
        currentUser.user,
        client,
      ),
    [client, currentUser.user],
  );
  const runningTimerJob = activeRunningTimerDraft
    ? jobs.find((item) => item.job.id === activeRunningTimerDraft.jobId) ?? null
    : null;
  const panelDraft = selectedJob
    ? activeRunningTimerDraft?.jobId === selectedJob.job.id
      ? activeRunningTimerDraft
      : timeEntryDraft?.jobId === selectedJob.job.id
        ? timeEntryDraft
        : null
    : null;
  const runningTimerElapsedLabel = useMemo(
    () =>
      activeRunningTimerDraft
        ? deriveTimeEntryDraftElapsedLabel(activeRunningTimerDraft, new Date(now))
        : null,
    [activeRunningTimerDraft, now],
  );
  const selectedJobActualHours = selectedJob?.timeEntries
    .filter((entry) => entry.status !== "rejected")
    .reduce((total, entry) => total + entry.hours, 0) ?? 0;
  const estimatedMaterialLinesWithPermit = jobWorkspace?.estimatedMaterials ?? selectedJob?.job.estimateSnapshot?.materials ?? [];
  const quotedPermitSelection = parseTsbcPermitSelection(estimatedMaterialLinesWithPermit.find(isTsbcPermitLine)?.note);
  const estimatedMaterialLines = estimatedMaterialLinesWithPermit.filter((line) => !isTsbcPermitLine(line));
  const companyActivitySummary = useMemo(() => {
    const cutoff = Date.now() - activitySummaryDays * 24 * 60 * 60 * 1000;
    const isRecent = (value: string | null | undefined) => Boolean(value && new Date(value).getTime() >= cutoff);
    const userLabels = new Map(assignableUsers.map((user) => [String(user.id), user.label]));
    userLabels.set(String(currentUser.user.id), currentUser.user.fullName || currentUser.user.email || "Current user");
    const employees = new Map<string, { userId: string; label: string; hours: number; entries: number; jobs: Map<string, { label: string; hours: number }> }>();
    const jobRows = jobs.map((item) => {
      const recentTime = item.timeEntries.filter((entry) => isRecent(`${entry.workDate}T12:00:00`) && entry.status !== "rejected");
      for (const entry of recentTime) {
        const userId = String(entry.userId);
        const employee = employees.get(userId) ?? { userId, label: userLabels.get(userId) ?? "Unknown worker", hours: 0, entries: 0, jobs: new Map() };
        employee.hours += entry.hours;
        employee.entries += 1;
        const job = employee.jobs.get(String(item.job.id)) ?? { label: `${item.job.number} · ${item.job.title}`, hours: 0 };
        job.hours += entry.hours;
        employee.jobs.set(String(item.job.id), job);
        employees.set(userId, employee);
      }

      const recent = (values: string[]) => values.filter(isRecent);
      const materialCount = recent(item.paperworkActivity.materialTimestamps).length;
      const costCount = recent(item.paperworkActivity.manualCostTimestamps).length;
      const noteCount = recent(item.paperworkActivity.noteTimestamps).length;
      const uploadCount = recent(item.paperworkActivity.uploadTimestamps).length;
      const invoiceCount = recent(item.paperworkActivity.invoiceTimestamps).length;
      const permitCount = recent(item.paperworkActivity.permitTimestamps).length;
      const taskCount = item.actionItems.filter((entry) => isRecent(entry.updatedAt)).length;
      const hours = recentTime.reduce((total, entry) => total + entry.hours, 0);
      const workerNames = Array.from(new Set(recentTime.map((entry) => userLabels.get(String(entry.userId)) ?? "Unknown worker")));
      const timestamps = [
        ...recentTime.map((entry) => entry.updatedAt || entry.createdAt),
        ...recent(item.paperworkActivity.materialTimestamps), ...recent(item.paperworkActivity.manualCostTimestamps),
        ...recent(item.paperworkActivity.noteTimestamps), ...recent(item.paperworkActivity.uploadTimestamps),
        ...recent(item.paperworkActivity.invoiceTimestamps), ...item.actionItems.filter((entry) => isRecent(entry.updatedAt)).map((entry) => entry.updatedAt),
      ].sort().reverse();
      const activityCount = recentTime.length + materialCount + costCount + noteCount + uploadCount + invoiceCount + taskCount;
      const needsBilling = ["work_complete", "ready_to_invoice"].includes(item.job.status);
      return { item, hours, timeEntries: recentTime.length, workerNames, materialCount, costCount, noteCount, uploadCount, invoiceCount, permitCount, taskCount, activityCount, needsBilling, lastActivityAt: timestamps[0] ?? null };
    }).filter((row) => row.activityCount > 0 || row.needsBilling)
      .sort((left, right) => (right.lastActivityAt ?? "").localeCompare(left.lastActivityAt ?? ""));

    return {
      employees: Array.from(employees.values()).map((employee) => ({ ...employee, jobs: Array.from(employee.jobs.values()).sort((a, b) => b.hours - a.hours) })).sort((a, b) => b.hours - a.hours),
      jobRows,
      totalHours: Array.from(employees.values()).reduce((total, employee) => total + employee.hours, 0),
      totalEntries: Array.from(employees.values()).reduce((total, employee) => total + employee.entries, 0),
    };
  }, [activitySummaryDays, assignableUsers, currentUser.user.email, currentUser.user.fullName, currentUser.user.id, jobs]);
  const neededMaterialDisplayItems = useMemo<
    Array<{
      key: string;
      id: string | null;
      catalogItemId: string | null;
      materialName: string;
      materialSku: string | null;
      materialUnit: string;
      quantity: number;
      note: string | null;
      sectionName: string | null;
      isPersisted: boolean;
    }>
  >(() => {
    const persistedItems = (jobWorkspace?.neededMaterials ?? []).map((item) => ({
      key: item.id,
      id: String(item.id),
      catalogItemId: item.catalogItemId ? String(item.catalogItemId) : null,
      materialName: item.materialName,
      materialSku: item.materialSku,
      materialUnit: item.materialUnit,
      quantity: item.quantity,
      note: item.note ?? null,
      sectionName: item.sectionName ?? null,
      isPersisted: true,
    }));
    const existingKeys = new Set(
      persistedItems.map((item) =>
        `${item.sectionName?.trim() || ""}::${item.catalogItemId ?? item.materialSku ?? item.materialName}::${item.materialUnit}`,
      ),
    );
    const snapshotFallbackItems = estimatedMaterialLines
      .filter((item) => item.quantity > 0)
      .filter((item) => {
        const key = `${item.sectionName?.trim() || ""}::${item.catalogItemId ?? item.sku ?? item.description}::${item.unit}`;
        return !existingKeys.has(key);
      })
      .map((item, index) => ({
        key: `estimate:${index}:${item.sectionName ?? ""}:${item.catalogItemId ?? item.sku ?? item.description}`,
        id: null,
        catalogItemId: item.catalogItemId,
        materialName: item.description,
        materialSku: item.sku,
        materialUnit: item.unit,
        quantity: item.quantity,
        note: item.note,
        sectionName: item.sectionName ?? null,
        isPersisted: false,
      }));

    return [...persistedItems, ...snapshotFallbackItems];
  }, [estimatedMaterialLines, jobWorkspace?.neededMaterials]);
  const estimatedMaterialsSummary = buildMaterialSummary(
    estimatedMaterialLines.map((item) => ({
      catalogItemId: item.catalogItemId,
      sku: item.sku,
      description: item.description,
      unit: item.unit,
      quantity: item.quantity,
      sectionName: item.sectionName,
    })),
    { separateBySection: true },
  );
  const actualMaterialsSummary = buildMaterialSummary(
    (jobWorkspace?.usedMaterials ?? []).map((item) => ({
      catalogItemId: item.catalogItemId,
      sku: item.materialSku,
      description: item.materialName,
      unit: item.materialUnit,
      quantity: item.quantity,
    })),
  );
  const neededMaterialsSummary = buildMaterialSummary(
    neededMaterialDisplayItems.map((item) => ({
      catalogItemId: item.catalogItemId,
      sku: item.materialSku,
      description: item.materialName,
      unit: item.materialUnit,
      quantity: item.quantity,
      sectionName: item.sectionName,
    })),
    { separateBySection: true },
  );
  const currentInvoicePreview = useMemo(() => {
    if (invoiceSource === "actuals") {
      return invoiceActualsBase ? buildInvoicePreviewFromActuals(invoiceActualsBase, invoiceActualsControls) : null;
    }
    return invoiceQuotePreview;
  }, [invoiceActualsBase, invoiceActualsControls, invoiceQuotePreview, invoiceSource]);
  useEffect(() => {
    setInvoiceDraftLines(createEditableInvoiceDraftLines(currentInvoicePreview));
  }, [currentInvoicePreview]);
  const draftInvoicePreview = useMemo(
    () => buildInvoicePreviewFromDraft(currentInvoicePreview, invoiceDraftLines),
    [currentInvoicePreview, invoiceDraftLines],
  );
  const visibleInvoicePreviewBase = buildInvoicePreviewWithOptions(draftInvoicePreview, invoicePreviewOptions);
  const visibleInvoicePreview = visibleInvoicePreviewBase && invoiceNumberOverride?.trim()
    ? { ...visibleInvoicePreviewBase, invoiceNumberPreview: invoiceNumberOverride.trim() }
    : visibleInvoicePreviewBase;
  const invoiceDraftValidation = useMemo(() => validateInvoiceDraftLines(invoiceDraftLines), [invoiceDraftLines]);
  const usedMaterialsByPart = useMemo(
    () =>
      actualPartOptions.map((partName) => ({
        name: partName,
        materials: (jobWorkspace?.usedMaterials ?? []).filter((item) => (item.sectionName?.trim() || "General") === partName),
      })),
    [actualPartOptions, jobWorkspace?.usedMaterials],
  );
  const manualActualCostsByPart = useMemo(
    () =>
      actualPartOptions.map((partName) => ({
        name: partName,
        lines: (jobWorkspace?.manualActualCostLines ?? []).filter((line) => !isTsbcPermitLine(line) && (line.sectionName?.trim() || "General") === partName),
      })),
    [actualPartOptions, jobWorkspace?.manualActualCostLines],
  );
  const activitySummary = useMemo(() => {
    const cutoff = Date.now() - activitySummaryDays * 24 * 60 * 60 * 1000;
    const isRecent = (value: string | null | undefined) => Boolean(value && new Date(value).getTime() >= cutoff);
    const timeEntries = (jobWorkspace?.timeEntries ?? []).filter((entry) => isRecent(entry.workDate || entry.createdAt));
    const materials = (jobWorkspace?.usedMaterials ?? []).filter((entry) => isRecent(entry.createdAt));
    const costs = (jobWorkspace?.manualActualCostLines ?? []).filter((entry) => isRecent(entry.updatedAt || entry.createdAt));
    const notes = (jobWorkspace?.activity ?? []).filter((entry) => entry.type === "note" && isRecent(entry.createdAt));
    const uploads = (jobWorkspace?.activity ?? []).filter((entry) => entry.type === "upload" && isRecent(entry.createdAt));
    const jobEvents = (jobWorkspace?.activity ?? []).filter((entry) => entry.type === "job_event" && isRecent(entry.createdAt));
    const invoices = (jobWorkspace?.invoices ?? []).filter((entry) => isRecent(entry.createdAt));
    const hours = timeEntries.filter((entry) => entry.status !== "rejected").reduce((total, entry) => total + entry.hours, 0);
    const timestamps = [
      ...(jobWorkspace?.activity ?? []).map((entry) => entry.createdAt),
      ...(jobWorkspace?.usedMaterials ?? []).map((entry) => entry.updatedAt || entry.createdAt),
      ...(jobWorkspace?.manualActualCostLines ?? []).map((entry) => entry.updatedAt || entry.createdAt),
      ...(jobWorkspace?.invoices ?? []).map((entry) => entry.createdAt),
    ].filter(Boolean).sort().reverse();
    return { timeEntries: timeEntries.length, hours, materials: materials.length, costs: costs.length, notes: notes.length, uploads: uploads.length, jobEvents: jobEvents.length, invoices: invoices.length, lastActivityAt: timestamps[0] ?? null };
  }, [activitySummaryDays, jobWorkspace]);
  const labourByPart = useMemo(
    () =>
      actualPartOptions.map((partName) => ({
        name: partName,
        entries: (jobWorkspace?.timeEntries ?? []).filter((entry) => (entry.sectionName?.trim() || "General") === partName),
      })),
    [actualPartOptions, jobWorkspace?.timeEntries],
  );
  const selectedJobTimerIsRunning = activeRunningTimerDraft?.jobId === selectedJob?.job.id;
  const allowedSelectedJobStatusOptions = selectedJob ? getSelectableJobStatuses(selectedJob.job.status) : [];
  const userLabelsById = new Map(assignableUsers.map((user) => [user.id, user.label]));
  const materialCatalogById = new Map((jobWorkspace?.materialCatalogOptions ?? []).map((item) => [String(item.id), item]));
  const selectedAssembly = useMemo(
    () => (jobWorkspace?.assemblyOptions ?? []).find((item) => String(item.id) === assemblyActualDraft.assemblyId) ?? null,
    [assemblyActualDraft.assemblyId, jobWorkspace?.assemblyOptions],
  );
  const selectedAssemblyMultiplier = Number(assemblyActualDraft.multiplier || 1);
  const selectedAssemblyMaterialCost = selectedAssembly
    ? roundMoney(selectedAssembly.materialCostTotal * (Number.isFinite(selectedAssemblyMultiplier) ? selectedAssemblyMultiplier : 1))
    : 0;
  const selectedAssemblyLaborHours = selectedAssembly
    ? roundMoney(selectedAssembly.defaultLaborHours * (Number.isFinite(selectedAssemblyMultiplier) ? selectedAssemblyMultiplier : 1))
    : 0;
  const actualsWorkerOptions = useMemo(() => {
    const options = selectedJob
      ? selectedJob.assignments.map((assignment) => ({
          id: String(assignment.userId),
          label: userLabelsById.get(String(assignment.userId)) ?? "Unknown user",
        }))
      : [];
    const currentUserOption = { id: String(currentUser.user.id), label: currentUser.user.fullName };
    return options.some((option) => option.id === currentUserOption.id) ? options : [currentUserOption, ...options];
  }, [currentUser.user.fullName, currentUser.user.id, selectedJob, userLabelsById]);
  const actualLaborHoursFromSlot = deriveHoursFromSlot(actualLaborDraft.startTime, actualLaborDraft.endTime);
  const startWorkDisabled =
    !selectedJob?.permissions.canCreateTimeEntry ||
    (!!activeRunningTimerDraft && activeRunningTimerDraft.jobId !== selectedJob?.job.id);
  const canArchiveJobs = currentUser.user.role === "owner";
  const canManageAssignments = currentUser.user.role === "owner";
  const canGenerateInvoices = currentUser.user.role === "owner" || currentUser.user.role === "office";
  const canUpdateJobStatus = currentUser.user.role === "owner" || currentUser.user.role === "office";
  const selectedAssignedUserIds = new Set(selectedJob?.assignments.map((assignment) => String(assignment.userId)) ?? []);
  const filteredAssignableUsers = assignableUsers.filter((user) =>
    user.label.toLowerCase().includes(assignmentSearch.trim().toLowerCase()),
  );
  const canUseQuoteInvoiceSource = Boolean(selectedJob?.job.quoteId);

  const previewInvoice = useMutation({
    mutationFn: (input: {
      jobId: string;
      source: InvoiceGenerationSource;
      actualControls?: ActualInvoiceControls;
    }) =>
      invoiceService.buildPreview(input.jobId, input.source, input.actualControls),
    onSuccess: (preview) => {
      setInvoiceQuotePreview(preview);
      setInvoicePreviewOptions((current) => ({
        ...current,
        descriptionOfWork: current.descriptionOfWork || preview.customerNotes || "",
      }));
      setLocalFeedback(null);
    },
    onError: (error) => {
      setLocalFeedback({
        tone: "error",
        text: error instanceof Error ? error.message : "Could not build invoice preview.",
      });
    },
  });

  const loadActualsInvoiceBase = useMutation({
    mutationFn: (input: { jobId: string; actualControls?: ActualInvoiceControls }) =>
      invoiceService.getActualsPreviewBase(input.jobId, input.actualControls),
    onSuccess: ({ base, controls }) => {
      setInvoiceActualsBase(base);
      setInvoiceActualsControls(controls);
      setInvoicePreviewOptions((current) => ({
        ...current,
        descriptionOfWork: current.descriptionOfWork || base.customerNotes || "",
      }));
      setLocalFeedback(null);
    },
    onError: (error) => {
      setLocalFeedback({
        tone: "error",
        text: error instanceof Error ? error.message : "Could not load actuals invoice data.",
      });
    },
  });

  const saveInvoice = useMutation({
    mutationFn: (input: { preview: InvoiceGenerationPreview; number: string | null }) => invoiceService.savePreview(input.preview, input.number),
    onSuccess: async (result) => {
      setShowInvoiceGenerator(false);
      setInvoiceQuotePreview(null);
      setInvoiceNumberOverride(null);
      setInvoiceActualsBase(null);
      setInvoiceDraftLines([]);
      setLocalFeedback({ tone: "success", text: `Invoice ${result.invoiceNumber} created.` });
      await refreshWorkbench.mutateAsync();
      await jobWorkspaceQuery.refetch();
    },
    onError: (error) => {
      setLocalFeedback({
        tone: "error",
        text: error instanceof Error ? error.message : "Could not save invoice.",
      });
    },
  });

  function updateInvoiceDraftLine(lineId: string, patch: InvoiceDraftLinePatch) {
    setInvoiceDraftLines((current) =>
      current.map((line) => (line.id === lineId ? applyInvoiceDraftLinePatch(line, patch) : line)),
    );
  }

  function updateInvoiceDraftLineTotal(lineId: string, lineTotal: number) {
    setInvoiceDraftLines((current) =>
      current.map((line) => (line.id === lineId ? setInvoiceDraftLineTotal(line, lineTotal) : line)),
    );
  }

  function removeInvoiceDraftLine(lineId: string) {
    setInvoiceDraftLines((current) => current.filter((line) => line.id !== lineId));
  }

  function addManualInvoiceDraftLine() {
    setInvoiceDraftLines((current) => [...current, createManualInvoiceDraftLine()]);
  }

  function moveInvoiceDraftLine(lineId: string, direction: "up" | "down") {
    setInvoiceDraftLines((current) => {
      const index = current.findIndex((line) => line.id === lineId);
      if (index < 0) {
        return current;
      }
      const targetIndex = direction === "up" ? index - 1 : index + 1;
      if (targetIndex < 0 || targetIndex >= current.length) {
        return current;
      }
      const next = [...current];
      const [line] = next.splice(index, 1);
      if (!line) {
        return current;
      }
      next.splice(targetIndex, 0, line);
      return next;
    });
  }

  const updateSavedInvoiceNumber = useMutation({
    mutationFn: (input: { invoice: SavedInvoiceSummary; number: string }) =>
      invoiceService.changeInvoiceNumber(input.invoice.id, input.invoice.number, input.number),
    onSuccess: async (number, { invoice }) => {
      setSelectedSavedInvoice((current) => current?.id === invoice.id ? { ...current, number } : current);
      setLocalFeedback({ tone: "success", text: `Invoice number updated to ${number}.` });
      await Promise.allSettled([refreshWorkbench.mutateAsync(), jobWorkspaceQuery.refetch()]);
    },
  });

  const deleteInvoice = useMutation({
    mutationFn: (invoiceId: string) => invoiceService.deleteInvoice(invoiceId),
    onSuccess: async () => {
      setSelectedSavedInvoice(null);
      setLocalFeedback({ tone: "success", text: "Invoice deleted." });
      await refreshWorkbench.mutateAsync();
      await jobWorkspaceQuery.refetch();
    },
    onError: (error) => {
      setLocalFeedback({
        tone: "error",
        text: error instanceof Error ? error.message : "Could not delete invoice.",
      });
    },
  });

  useEffect(() => {
    if (createJob.data?.id) {
      setSelectedJobId(createJob.data.id);
      setJobScreen("main");
      setShowCreateJob(false);
    }
  }, [createJob.data?.id]);

  useEffect(() => {
    if (selectedWorkbenchJobId) {
      setSelectedJobId(selectedWorkbenchJobId);
      setJobScreen("main");
      setSelectedWorkbenchJobId(null);
    }
  }, [selectedWorkbenchJobId, setSelectedWorkbenchJobId]);

  useEffect(() => {
    if (!activeRunningTimerDraft) {
      return undefined;
    }

    const intervalId = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);

    return () => window.clearInterval(intervalId);
  }, [activeRunningTimerDraft]);

  useEffect(() => {
    function handleResize() {
      setIsMobileLayout(window.innerWidth <= 820);
    }

    handleResize();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    if (!showManualActualComposer) {
      return;
    }

    window.setTimeout(() => {
      manualActualComposerCardRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      manualActualDescriptionRef.current?.focus();
    }, 0);
  }, [showManualActualComposer]);

  useEffect(() => {
    if (!import.meta.env.DEV || !isMobileLayout) {
      return;
    }

    function buildDomPath(element: HTMLElement) {
      const parts: string[] = [];
      let current: HTMLElement | null = element;

      while (current && parts.length < 6) {
        const id = current.id ? `#${current.id}` : "";
        const className =
          typeof current.className === "string" && current.className.trim()
            ? `.${current.className.trim().split(/\s+/).slice(0, 2).join(".")}`
            : "";
        parts.unshift(`${current.tagName.toLowerCase()}${id}${className}`);
        current = current.parentElement;
      }

      return parts.join(" > ");
    }

    const rafId = window.requestAnimationFrame(() => {
      const docWidth = document.documentElement.clientWidth;
      const offenders = Array.from(document.querySelectorAll<HTMLElement>("body *"))
        .filter((element) => element.clientWidth > 0 && element.scrollWidth - element.clientWidth > 2)
        .filter((element) => element.scrollWidth > docWidth + 2)
        .slice(0, 10)
        .map((element) => ({
          tag: element.tagName.toLowerCase(),
          className: element.className,
          styleSummary: {
            display: element.style.display || null,
            width: element.style.width || null,
            minWidth: element.style.minWidth || null,
            maxWidth: element.style.maxWidth || null,
            whiteSpace: element.style.whiteSpace || null,
            overflowX: element.style.overflowX || null,
            flexWrap: element.style.flexWrap || null,
            gridTemplateColumns: element.style.gridTemplateColumns || null,
          },
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
          text: element.textContent?.trim().slice(0, 80) ?? "",
          path: buildDomPath(element),
        }));

      if (offenders.length > 0) {
        console.warn("[Pack Ops] Mobile overflow offenders", offenders);
      }
    });

    return () => window.cancelAnimationFrame(rafId);
  }, [isMobileLayout, selectedJobId, jobScreen, showInvoiceGenerator, showManualActualComposer]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    try { window.localStorage.setItem("pack-ops:show-hidden-jobs", showHiddenJobs ? "true" : "false"); } catch { /* Optional display preference. */ }
  }, [showHiddenJobs]);

  useEffect(() => {
    setActivityNoteDraft("");
    setShowAllActivity(false);
    setEstimatedCopyFeedback("");
    setNeededMaterialDraft(createEmptyJobMaterialDraft());
    setUsedMaterialDraft(createEmptyJobMaterialDraft());
    setManualActualCostDraft(createEmptyManualActualCostDraft());
    setAssemblyActualDraft({
      assemblyId: "",
      multiplier: "1",
      note: "",
      sectionName: "",
      workDate: new Date().toISOString().slice(0, 10),
      workerUserId: currentUserId,
      addLabor: true,
      laborSellRate: "",
    });
    setActualLaborDraft({
      workerUserId: currentUserId,
      workDate: new Date().toISOString().slice(0, 10),
      startTime: "",
      endTime: "",
      hours: "1",
      description: "On-site work",
      sectionName: "",
      hourlyRate: "",
    });
    setNeededCopyFeedback("");
    setUsedCopyFeedback("");
    setNewActualPartName("");
    setJobScreen("main");
    setShowAssignPeople(false);
    setShowEditJob(false);
    setShowManualActualComposer(false);
    setShowInvoiceGenerator(false);
    setInvoiceQuotePreview(null);
    setInvoiceNumberOverride(null);
    setInvoiceActualsBase(null);
    setInvoiceActualsControls(DEFAULT_ACTUAL_INVOICE_CONTROLS);
    setInvoicePreviewOptions(DEFAULT_INVOICE_PREVIEW_OPTIONS);
    setEditJobDraft(null);
    setInvoiceSource("quote");
    setAssignmentSearch("");
  }, [currentUserId, selectedJobId]);

  useEffect(() => {
    const defaultWorkerId = actualsWorkerOptions[0]?.id ?? String(currentUser.user.id);
    const defaultMaterialMarkup = jobWorkspace?.pricingDefaults.materialMarkupPercent ?? 0;

    setAssemblyActualDraft((current) => ({
      ...current,
      workerUserId: current.workerUserId || defaultWorkerId,
    }));

    setActualLaborDraft((current) => ({
      ...current,
      workerUserId: current.workerUserId || defaultWorkerId,
    }));

    setUsedMaterialDraft((current) => ({
      ...current,
      markupPercent: current.markupPercent || String(defaultMaterialMarkup),
    }));
  }, [actualsWorkerOptions, currentUser.user.id, jobWorkspace?.pricingDefaults.materialMarkupPercent]);

  async function handleOpenAttachment(storagePath: string) {
    const url = await openAttachment(storagePath);
    window.open(url, "_blank", "noopener,noreferrer");
  }

  async function handleSubmitActivityNote() {
    if (!selectedJob || !activityNoteDraft.trim()) {
      return;
    }

    await addJobNote.mutateAsync({
      jobId: selectedJob.job.id,
      body: activityNoteDraft,
    });
    setActivityNoteDraft("");
  }

  async function handleAttachmentSelection(fileList: FileList | null) {
    if (!selectedJob || !fileList || fileList.length === 0) {
      return;
    }

    for (const file of Array.from(fileList)) {
      await uploadJobAttachment.mutateAsync({
        jobId: selectedJob.job.id,
        file,
      });
    }
  }

  async function handleRemoveAttachment(attachment: {
    id: string;
    storagePath: string;
    fileName: string;
  }) {
    const confirmed = await confirm({
      title: "Remove attachment?",
      description: `Remove ${attachment.fileName} from this job?`,
      confirmLabel: "Remove",
      tone: "danger",
    });
    if (!confirmed) {
      return;
    }

    await deleteJobAttachment.mutateAsync({
      attachmentId: attachment.id,
      storagePath: attachment.storagePath,
      fileName: attachment.fileName,
    });
  }

  async function renamePart(oldName: string, newName: string) {
    await renameActualPart.mutateAsync({oldName, newName});
    const move = <T extends {sectionName: string}>(draft: T): T => (draft.sectionName.trim() || "General") === oldName ? {...draft, sectionName: newName} : draft;
    setNeededMaterialDraft(move); setUsedMaterialDraft(move); setManualActualCostDraft(move);
    setAssemblyActualDraft(move); setActualLaborDraft(move);
  }
  function partRenameButton(name: string) {
    return currentUser.user.role === "owner" || currentUser.user.role === "office"
      ? <RenamePart name={name} names={actualPartOptions} disabled={renameActualPart.isPending} onRename={next => renamePart(name, next)} /> : null;
  }

  function addActualPart() {
    const normalized = addActualPartToSlice(newActualPartName);
    if (!normalized) {
      return;
    }
    setUsedMaterialDraft((current) => ({ ...current, sectionName: current.sectionName || normalized }));
    setAssemblyActualDraft((current) => ({ ...current, sectionName: current.sectionName || normalized }));
    setActualLaborDraft((current) => ({ ...current, sectionName: current.sectionName || normalized }));
    setManualActualCostDraft((current) => ({ ...current, sectionName: current.sectionName || normalized }));
    setNewActualPartName("");
  }

  function applyCatalogMaterialToDraft(
    materialId: string,
    setDraft: React.Dispatch<React.SetStateAction<JobMaterialDraft>>,
  ) {
    const material = materialCatalogById.get(materialId);
    const defaultMarkup = jobWorkspace?.pricingDefaults.materialMarkupPercent ?? 0;
    const unitCost = material?.costPrice ?? 0;

    setDraft((current) => ({
      ...current,
      materialId,
      displayName: material?.name ?? current.displayName,
      unit: material?.unit ?? current.unit,
      unitCost: unitCost ? String(unitCost) : current.unitCost,
      markupPercent: String(defaultMarkup),
      unitSell: "",
    }));
  }

  async function handleAddJobMaterial(kind: "used" | "needed") {
    if (!selectedJob) {
      return;
    }

    const draft = kind === "used" ? usedMaterialDraft : neededMaterialDraft;
    const quantity = Number(draft.quantity);
    await createJobMaterial.mutateAsync({
      jobId: selectedJob.job.id,
      catalogItemId: draft.materialId,
      kind,
      quantity,
      note: draft.note || null,
      displayName: draft.displayName || null,
      skuSnapshot: materialCatalogById.get(draft.materialId)?.sku ?? null,
      unitSnapshot: draft.unit || null,
      unitCost: draft.unitCost.trim() ? Number(draft.unitCost) : null,
      unitSell: null,
      markupPercent: null,
      sectionName: draft.sectionName || null,
    });

    if (kind === "used") {
      setUsedMaterialDraft((current) => ({ ...createEmptyJobMaterialDraft(), sectionName: current.sectionName }));
      usedMaterialSearchRef.current?.clear();
      usedMaterialSearchRef.current?.focus();
    } else {
      setNeededMaterialDraft(createEmptyJobMaterialDraft());
      neededMaterialSearchRef.current?.clear();
      neededMaterialSearchRef.current?.focus();
    }
  }

  async function handleDuplicateJobMaterial(jobMaterialId: string) {
    await duplicateJobMaterial.mutateAsync(jobMaterialId);
  }

  async function handleAddManualActualCostLine() {
    if (!selectedJob) {
      return;
    }

    const quantity = Number(manualActualCostDraft.quantity);
    const unitCost = Number(manualActualCostDraft.unitCost);
    const totalCost = Number(manualActualCostDraft.totalCost);

    await createManualActualCostLine.mutateAsync({
      jobId: selectedJob.job.id,
      category: manualActualCostDraft.category,
      description: manualActualCostDraft.description,
      quantity,
      unitCost,
      totalCost,
      note: manualActualCostDraft.note || null,
      sectionName: manualActualCostDraft.sectionName || null,
    });

    setManualActualCostDraft((current) => ({
      ...createEmptyManualActualCostDraft(),
      sectionName: current.sectionName,
    }));
  }

  async function handleRemoveManualActualCostLine(item: JobManualActualCostLine) {
    const confirmed = await confirm({
      title: "Remove cost line?",
      description: `Remove manual actual cost line "${item.description}"?`,
      confirmLabel: "Remove",
      tone: "danger",
    });
    if (!confirmed) {
      return;
    }

    await deleteManualActualCostLine.mutateAsync(String(item.id));
  }

  async function handleActualPermitSelection(selection: TsbcPermitSelection | null) {
    if (!selectedJob) return;
    if (!selection) {
      if (permitActualLine) await deleteManualActualCostLine.mutateAsync(String(permitActualLine.id));
      return;
    }

    const fee = calculateTsbcElectricalPermitFee(selection);
    const input = {
      category: "other" as const,
      description: TSBC_PERMIT_DESCRIPTION,
      quantity: 1,
      unitCost: fee,
      totalCost: fee,
      note: serializeTsbcPermitSelection(selection),
      sectionName: TSBC_PERMIT_SECTION,
    };
    if (permitActualLine) {
      await updateManualActualCostLine.mutateAsync({ id: String(permitActualLine.id), ...input });
    } else {
      await createManualActualCostLine.mutateAsync({ jobId: selectedJob.job.id, ...input });
    }
  }

  async function handleAddAssemblyToActuals() {
    if (!selectedJob || !assemblyActualDraft.assemblyId) {
      return;
    }

    await addAssemblyToActuals.mutateAsync({
      jobId: selectedJob.job.id,
      assemblyId: assemblyActualDraft.assemblyId,
      multiplier: Number(assemblyActualDraft.multiplier || 1),
      note: assemblyActualDraft.note || null,
      sectionName: assemblyActualDraft.sectionName || null,
      workDate: assemblyActualDraft.workDate,
      workerUserId: assemblyActualDraft.workerUserId || currentUserId,
      addLabor: assemblyActualDraft.addLabor,
      laborSellRate: null,
    });

    setAssemblyActualDraft((current) => ({
      ...current,
      assemblyId: "",
      multiplier: "1",
      note: "",
      sectionName: current.sectionName,
    }));
    assemblySearchRef.current?.clear();
  }

  async function handleAddActualLaborEntry() {
    if (!selectedJob) {
      return;
    }

    const derivedHours = deriveHoursFromSlot(actualLaborDraft.startTime, actualLaborDraft.endTime);
    const hours = Number(actualLaborDraft.hours || 0);
    const finalHours = derivedHours ?? hours;

    await createActualTimeEntry.mutateAsync({
      jobId: selectedJob.job.id,
      workedByUserId: actualLaborDraft.workerUserId || currentUserId,
      workDate: actualLaborDraft.workDate,
      startTime: actualLaborDraft.startTime || null,
      endTime: actualLaborDraft.endTime || null,
      hours: finalHours,
      description: actualLaborDraft.description,
      hourlyRate: null,
      sectionName: actualLaborDraft.sectionName || null,
    });

    setActualLaborDraft((current) => ({
      ...current,
      startTime: "",
      endTime: "",
      hours: "1",
      description: "On-site work",
    }));
  }

  async function handleRemoveJobMaterial(jobMaterialId: string, label: string) {
    const confirmed = await confirm({
      title: "Remove material?",
      description: `Remove ${label} from this job?`,
      confirmLabel: "Remove",
      tone: "danger",
    });
    if (!confirmed) {
      return;
    }

    await deleteJobMaterial.mutateAsync(jobMaterialId);
  }

  async function handleArchiveJob(jobId: string, label: string) {
    const confirmed = await confirm({
      title: "Archive job?",
      description: `Archive ${label}? It will disappear from the active jobs list.`,
      confirmLabel: "Archive",
      tone: "danger",
    });
    if (!confirmed) {
      return;
    }

    await archiveJob.mutateAsync(jobId);
    if (selectedJobId === jobId) {
      setSelectedJobId(null);
      setJobScreen("main");
    }
  }

  async function handleCopyJobMaterialList(
    kind: "estimated" | "used" | "needed",
    items: Array<{ catalogItemId: string | null; sku?: string | null; materialName: string; quantity: number }>,
  ) {
    const text = buildCopyListText(items);
    const setFeedback =
      kind === "estimated" ? setEstimatedCopyFeedback : kind === "used" ? setUsedCopyFeedback : setNeededCopyFeedback;

    if (!text) {
      setFeedback("Nothing to copy.");
      return;
    }

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setFeedback("Copied");
        return;
      }
    } catch {
      // Fall through to the legacy copy path below.
    }

    try {
      const copied = fallbackCopyText(text);
      setFeedback(copied ? "Copied" : "Copy failed");
    } catch {
      setFeedback("Copy failed");
    }
  }

  function openSelectedJob(jobId: string) {
    setSelectedJobId(jobId);
    setJobScreen("main");
  }

  function getAssignmentNames(assignments: typeof jobs[number]["assignments"]) {
    if (assignments.length === 0) {
      return "Nobody";
    }

    return assignments
      .map((assignment) => assignableUsers.find((user) => user.id === assignment.userId)?.label ?? "Unknown user")
      .join(", ");
  }

  async function handleRemoveAssignment(assignmentId: string, userLabel: string) {
    const confirmed = await confirm({
      title: "Remove crew member?",
      description: `Remove ${userLabel} from this job?`,
      confirmLabel: "Remove",
      tone: "danger",
    });
    if (!confirmed) {
      return;
    }

    await removeJobAssignment.mutateAsync(assignmentId);
  }

  function openInvoiceGenerator(source: InvoiceGenerationSource) {
    setInvoiceSource(source);
    setInvoiceQuotePreview(null);
    setInvoiceNumberOverride(null);
    setInvoiceActualsBase(null);
    setInvoicePreviewOptions((current) => ({
      ...DEFAULT_INVOICE_PREVIEW_OPTIONS,
      descriptionOfWork: current.descriptionOfWork,
    }));
    setShowInvoiceGenerator(true);

    if (source === "actuals" && selectedJob) {
      void loadActualsInvoiceBase.mutate({
        jobId: selectedJob.job.id,
      });
    }
  }

  function openEditJob() {
    if (!selectedJob) {
      return;
    }

    setEditJobDraft({
      title: selectedJob.job.title,
      address: [selectedJob.job.addressLine1,selectedJob.job.addressLine2,selectedJob.job.city,selectedJob.job.region,selectedJob.job.postalCode].filter(Boolean).join(", "),
      fieldName: selectedJob.job.fieldName ?? "",
      contactId: selectedJob.job.contactId,
      description: selectedJob.job.description ?? "",
      estimatedHours:
        selectedJob.job.estimatedHours === null || selectedJob.job.estimatedHours === undefined
          ? ""
          : String(selectedJob.job.estimatedHours),
      status: selectedJob.job.status,
      waitingReason: selectedJob.job.waitingReason ?? "other",
      jobTypeId: selectedJob.job.jobTypeId ?? "",
      isInternalOverhead: selectedJob.job.tags.includes("internal-overhead"),
    });
    setShowEditJob(true);
  }

  function openScheduleJob() {
    if (!selectedJob) return;
    const assignedUserId = selectedJob.assignments[0]?.userId ?? "";
    setScheduleJobDraft({
      day: localDateInputValue(),
      startTime: "08:00",
      durationHours: String(selectedJob.job.estimatedHours && selectedJob.job.estimatedHours > 0
        ? Math.min(selectedJob.job.estimatedHours, 8)
        : 8),
      userId: String(assignedUserId),
      notes: "",
    });
    setShowScheduleJob(true);
  }

  async function handleScheduleJob() {
    if (!selectedJob) return;
    const durationHours = Number(scheduleJobDraft.durationHours);
    if (!scheduleJobDraft.day || !Number.isFinite(durationHours) || durationHours <= 0) {
      setLocalFeedback({ tone: "error", text: "Choose a date and enter schedule hours greater than zero." });
      return;
    }
    await scheduleJob.mutateAsync({
      jobId: selectedJob.job.id,
      day: scheduleJobDraft.day,
      startTime: scheduleJobDraft.startTime || null,
      durationHours,
      timeBucket: "anytime",
      userId: scheduleJobDraft.userId ? scheduleJobDraft.userId as UserId : null,
      notes: scheduleJobDraft.notes.trim() || null,
    });
    setShowScheduleJob(false);
  }

  async function handleSaveJobEdits() {
    if (!selectedJob || !editJobDraft) {
      return;
    }

    const estimatedHoursValue = editJobDraft.estimatedHours.trim();
    const estimatedHours =
      estimatedHoursValue === ""
        ? null
        : Number.isFinite(Number(estimatedHoursValue))
          ? Number(estimatedHoursValue)
          : null;

    await updateJob.mutateAsync({
      jobId: selectedJob.job.id,
      title: editJobDraft.title.trim() || selectedJob.job.title,
      fieldName: editJobDraft.fieldName.trim(),
      ...(editJobDraft.address.trim() !== [selectedJob.job.addressLine1,selectedJob.job.addressLine2,selectedJob.job.city,selectedJob.job.region,selectedJob.job.postalCode].filter(Boolean).join(", ") ? {addressLine1: editJobDraft.address.trim() || null, addressLine2: null, city: null, region: null, postalCode: null} : {}),
      description: editJobDraft.description.trim(),
      contactId: editJobDraft.contactId,
      estimatedHours,
      jobTypeId: editJobDraft.jobTypeId || null,
      isInternalOverhead: editJobDraft.isInternalOverhead,
    });

    if (
      editJobDraft.status !== selectedJob.job.status ||
      (editJobDraft.status === "waiting" ? editJobDraft.waitingReason : null) !== (selectedJob.job.waitingReason ?? null)
    ) {
      await updateJobStatus.mutateAsync({
        jobId: selectedJob.job.id,
        status: editJobDraft.status,
        waitingReason: editJobDraft.status === "waiting" ? (editJobDraft.waitingReason as Job["waitingReason"]) : null,
      });
    }

    setShowEditJob(false);
  }

  function handleEditJobTypeSelectChange(value: string) {
    if (value === ADD_NEW_JOB_TYPE_VALUE) {
      setIsAddingEditJobType(true);
      setNewEditJobTypeName("");
      return;
    }
    setEditJobDraft((current) => (current ? { ...current, jobTypeId: value } : current));
  }

  async function handleConfirmNewEditJobType() {
    const normalized = newEditJobTypeName.trim();
    if (!normalized) {
      return;
    }
    const createdJobType = await createJobType.mutateAsync({ name: normalized });
    setEditJobDraft((current) => (current ? { ...current, jobTypeId: createdJobType.id } : current));
    setIsAddingEditJobType(false);
    setNewEditJobTypeName("");
  }

  const jobsListScreen = (
    <section style={{ display: "grid", gap: "16px" }}>
      <header style={{ display: "flex", gap: "16px", alignItems: "start", justifyContent: "space-between", flexWrap: "wrap" }}>
        <h1 style={titleStyle()}>Jobs</h1>
        <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              border: "1px solid #d9dfeb",
              borderRadius: "999px",
              padding: "6px 10px",
              background: queueCount > 0 ? "#fff8e8" : "#f3f8f2",
              color: queueCount > 0 ? "#8a5a00" : "#1f6b37",
              fontSize: "13px",
              fontWeight: 600,
            }}
          >
            {queueCount > 0 ? <RefreshCw size={13} aria-hidden="true" /> : <Check size={13} aria-hidden="true" />}
            {syncStatus}
          </span>
          {queueCount > 0 ? (
            <Button variant="secondary" size="sm" onClick={() => flushSync.mutate()} loading={flushSync.isPending}>
              <RefreshCw size={14} aria-hidden="true" style={{ marginRight: "6px" }} />
              {`Sync (${queueCount})`}
            </Button>
          ) : null}
          <button
            type="button"
            onClick={() => refreshWorkbench.mutate()}
            disabled={refreshWorkbench.isPending}
            aria-label="Refresh"
            title="Refresh"
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              width: "36px",
              height: "36px",
              borderRadius: "8px",
              border: "1px solid var(--color-border)",
              background: "var(--color-surface)",
              color: "var(--color-text-soft)",
              cursor: refreshWorkbench.isPending ? "default" : "pointer",
            }}
          >
            <RefreshCw
              size={16}
              aria-hidden="true"
              style={refreshWorkbench.isPending ? { animation: "workbench-spin 0.8s linear infinite" } : undefined}
            />
          </button>
          <OverflowMenu
            ariaLabel="Account menu"
            actions={[{ label: "Sign out", icon: <LogOut size={15} aria-hidden="true" />, onSelect: () => signOut() }]}
          />
        </div>
      </header>

      {localFeedback ? (
        <div
          style={feedbackStyle(localFeedback.tone)}
          role={localFeedback.tone === "error" ? "alert" : "status"}
          aria-live="polite"
        >
          {localFeedback.text}
        </div>
      ) : null}

      {feedback ? (
        <div
          style={
            feedback.tone === "info"
              ? { ...feedbackStyle("success"), color: "#1f2b3d", background: "#f5f8ff", borderColor: "#c9d8f2" }
              : feedbackStyle(feedback.tone)
          }
          role={feedback.tone === "error" ? "alert" : "status"}
          aria-live="polite"
        >
          {feedback.text}
        </div>
      ) : null}

      {activeRunningTimerDraft ? (
        <Card
          variant="elevated"
          style={{
            background: "#f5f8ff",
            color: "#1f2b3d",
            display: "flex",
            justifyContent: "space-between",
            gap: "12px",
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
            <Clock size={18} aria-hidden="true" />
            <div>
              <strong style={{ display: "block", marginBottom: "2px" }}>
                {runningTimerJob ? `${runningTimerJob.job.number} · ${runningTimerJob.job.title}` : "Timer running on another job"}
              </strong>
              <span style={{ color: "var(--color-text-soft)", fontSize: "13px", fontVariantNumeric: "tabular-nums" }}>
                {runningTimerElapsedLabel ?? "00:00:00"}
              </span>
            </div>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <Button
                variant="secondary"
                onClick={() => {
                  if (activeRunningTimerDraft.jobId) {
                    openSelectedJob(activeRunningTimerDraft.jobId);
                  }
                }}
              >
                Open job
              </Button>
            <Button variant="primary" onClick={() => void stopTimer()}>
              <Square size={14} aria-hidden="true" fill="currentColor" style={{ marginRight: "6px" }} />
              Stop
            </Button>
          </div>
        </Card>
      ) : null}

      {capabilities.canViewAllActiveTimers && activeTimers.length > 0 ? (
        <section style={cardStyle("#fff")}>
          <div style={sectionHeadingRow()}>
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <h2 style={{ margin: 0 }}>Team Timers</h2>
              <InfoHint text="Owner view of every currently running timer across the team." />
            </div>
            <span style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>{activeTimers.length}</span>
          </div>
          <div style={{ display: "grid", gap: "10px", marginTop: "12px" }}>
            {activeTimers.length === 0 ? (
              <div style={{ color: "var(--color-text-soft)" }}>No active timers right now.</div>
            ) : (
              activeTimers.map((timer) => (
                <div
                  key={timer.timerId}
                  style={{
                    border: "1px solid #e4e8f1",
                    borderRadius: "12px",
                    padding: "12px",
                    display: "grid",
                    gap: "4px",
                  }}
                >
                  <strong>{timer.userName}</strong>
                  <div style={{ fontWeight: 600, color: "var(--color-text)" }}>
                    {timer.jobNumber} · {timer.jobTitle}
                  </div>
                  <div style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>
                    Running for {formatElapsedSince(timer.startedAt, now)}
                  </div>
                  {timer.description ? (
                    <div style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>{timer.description}</div>
                  ) : null}
                </div>
              ))
            )}
          </div>
        </section>
      ) : null}

      <Modal open={showCreateJob} onClose={() => setShowCreateJob(false)} placement="bottom" title="New Job">
        <CreateJobPanel
          canCreateJob={capabilities.canCreateJob}
          contacts={contacts}
          jobTypeOptions={jobTypeOptionsQuery.data ?? []}
          defaultContactId={null}
          isPending={createJob.isPending}
          isCreatingContact={createQuickContact.isPending}
          onCreate={(input) => createJob.mutateAsync(input)}
          onCreateContact={(input) => createQuickContact.mutateAsync(input)}
          onCreateJobType={(input) => createJobType.mutateAsync(input)}
        />
      </Modal>

      {jobsQuery.isLoading ? (
        <div role="status" aria-live="polite" style={{ display: "grid", gap: "12px" }}>
          <span style={{ position: "absolute", width: "1px", height: "1px", overflow: "hidden", clip: "rect(0 0 0 0)" }}>
            Loading your visible jobs…
          </span>
          <JobListSkeletonRow />
          <JobListSkeletonRow />
        </div>
      ) : null}
      {!jobsQuery.isLoading && jobs.length === 0 ? (
        <Card variant="soft" style={{ borderStyle: "dashed", color: "var(--color-text-soft)" }}>
          <strong style={{ display: "block", color: "var(--color-text)", marginBottom: "6px" }}>No jobs are showing yet.</strong>
          {capabilities.canCreateJob
            ? "Use the + button to create your first job."
            : "You will see jobs here once you are assigned to them."}
        </Card>
      ) : null}

      {jobs.length > 0 ? (
        <section
          style={{
            display: "grid",
            gap: "10px",
            paddingBottom: "14px",
            borderBottom: "1px solid #e4e8f1",
          }}
        >
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <span style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>{searchFilteredJobs.length} shown</span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "10px" }}>
            <label style={{ position: "relative", display: "flex", alignItems: "center", minWidth: 0 }}>
              <span style={{ position: "absolute", width: "1px", height: "1px", overflow: "hidden", clip: "rect(0 0 0 0)" }}>
                Search jobs
              </span>
              <Search size={16} aria-hidden="true" style={{ position: "absolute", left: "12px", color: "var(--color-text-soft)" }} />
              <input
                value={jobSearch}
                onChange={(event) => setJobSearch(event.target.value)}
                placeholder="Search jobs, customers, addresses…"
                style={{ minHeight: "44px", borderRadius: "12px", padding: "10px 12px 10px 36px", fontSize: "16px", width: "100%" }}
              />
            </label>
            <label style={{ position: "relative", display: "flex", alignItems: "center", minWidth: 0 }}>
              <span style={{ position: "absolute", width: "1px", height: "1px", overflow: "hidden", clip: "rect(0 0 0 0)" }}>
                Job status
              </span>
              <SlidersHorizontal size={15} aria-hidden="true" style={{ position: "absolute", left: "12px", color: "var(--color-text-soft)" }} />
              <select
                value={jobStatusFilter}
                onChange={(event) => setJobStatusFilter(event.target.value as "all" | JobStatus)}
                style={{ minHeight: "44px", borderRadius: "12px", padding: "10px 12px 10px 36px", width: "100%" }}
              >
                <option value="all">All statuses</option>
                {JOB_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {getJobStatusLabel(status)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </section>
      ) : null}

      <div className="job-organizer job-chips" aria-label="Focus jobs">
        {([["all","All active"],["tasks","Open tasks"],["materials","Materials to pick up"],["billing","Ready for billing"]] as const).map(([value,label]) =>
          <button type="button" key={value} aria-pressed={jobFocus===value} onClick={()=>setJobFocus(value)}>{label}</button>)}
      </div>
      {canGenerateInvoices ? (
        <section style={{ ...cardStyle("#fff"), display: "grid", gap: "14px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", alignItems: "center", flexWrap: "wrap" }}>
            <div>
              <h2 style={{ margin: 0, fontSize: "18px" }}>Company activity &amp; paperwork</h2>
              <div style={{ color: "var(--color-text-soft)", fontSize: "13px", marginTop: "4px" }}>Employee time and recorded activity across every visible job.</div>
            </div>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              <Button variant={activitySummaryDays === 7 ? "primary" : "secondary"} size="sm" onClick={() => setActivitySummaryDays(7)}>Last 7 days</Button>
              <Button variant={activitySummaryDays === 30 ? "primary" : "secondary"} size="sm" onClick={() => setActivitySummaryDays(30)}>Last 30 days</Button>
              <Button variant="ghost" size="sm" onClick={() => setShowCompanyActivity((value) => !value)}>{showCompanyActivity ? "Hide" : "Show"}</Button>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "10px" }}>
            <div style={{ ...cardStyle("#fafcff"), padding: "12px" }}><div style={{ color: "var(--color-text-soft)", fontSize: "12px" }}>Total employee time</div><strong style={{ fontSize: "20px" }}>{companyActivitySummary.totalHours.toFixed(2)}h</strong></div>
            <div style={{ ...cardStyle("#fafcff"), padding: "12px" }}><div style={{ color: "var(--color-text-soft)", fontSize: "12px" }}>Time entries</div><strong style={{ fontSize: "20px" }}>{companyActivitySummary.totalEntries}</strong></div>
            <div style={{ ...cardStyle("#fafcff"), padding: "12px" }}><div style={{ color: "var(--color-text-soft)", fontSize: "12px" }}>Jobs with activity/flags</div><strong style={{ fontSize: "20px" }}>{companyActivitySummary.jobRows.length}</strong></div>
          </div>

          {showCompanyActivity ? (
            <div style={{ display: "grid", gap: "16px" }}>
              <div>
                <h3 style={{ margin: "0 0 10px" }}>Hours by employee</h3>
                {companyActivitySummary.employees.length === 0 ? (
                  <Card variant="soft" style={{ borderStyle: "dashed", color: "var(--color-text-soft)" }}>No employee time was recorded in this period.</Card>
                ) : (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "10px" }}>
                    {companyActivitySummary.employees.map((employee) => (
                      <div key={employee.userId} style={{ ...cardStyle("#fafcff"), padding: "12px", display: "grid", gap: "8px" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: "10px" }}><strong>{employee.label}</strong><strong>{employee.hours.toFixed(2)}h</strong></div>
                        <div style={{ color: "var(--color-text-soft)", fontSize: "12px" }}>{employee.entries} entr{employee.entries === 1 ? "y" : "ies"}</div>
                        <div style={{ display: "grid", gap: "4px", fontSize: "13px" }}>
                          {employee.jobs.map((job) => <div key={job.label} style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}><span style={{ overflowWrap: "anywhere" }}>{job.label}</span><strong>{job.hours.toFixed(2)}h</strong></div>)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h3 style={{ margin: "0 0 10px" }}>Jobs needing a paperwork look</h3>
                {companyActivitySummary.jobRows.length === 0 ? (
                  <Card variant="soft" style={{ borderStyle: "dashed", color: "var(--color-text-soft)" }}>No recorded job activity or paperwork flags in this period.</Card>
                ) : (
                  <div style={{ display: "grid", gap: "8px" }}>
                    {companyActivitySummary.jobRows.map((row) => (
                      <button
                        key={row.item.job.id}
                        type="button"
                        onClick={() => openSelectedJob(row.item.job.id)}
                        style={{ border: "1px solid #d9dfeb", borderRadius: "12px", background: "#fff", color: "inherit", padding: "12px", textAlign: "left", display: "grid", gap: "7px", cursor: "pointer" }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" }}>
                          <span><strong>{row.item.job.number} · {row.item.job.title}</strong>{row.item.contactName ? <span style={{ color: "var(--color-text-soft)" }}> · {row.item.contactName}</span> : null}</span>
                          <span style={{ color: "var(--color-text-soft)", fontSize: "12px" }}>{row.lastActivityAt ? `Last update ${formatDateTimeLabel(row.lastActivityAt)}` : getWorkbenchJobPhaseLabel(row.item.job)}</span>
                        </div>
                        <div style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>
                          {row.hours.toFixed(2)}h / {row.timeEntries} time entries{row.workerNames.length ? ` · ${row.workerNames.join(", ")}` : ""}
                        </div>
                        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", fontSize: "12px" }}>
                          <span>{row.materialCount} materials</span><span>{row.costCount} costs</span><span>{row.noteCount} notes</span><span>{row.uploadCount} uploads</span><span>{row.taskCount} task updates</span><span>{row.invoiceCount} invoices</span>{row.permitCount > 0 ? <span>{row.permitCount} permit updates</span> : null}
                        </div>
                        {row.needsBilling ? <span style={badgeStyle("#eef4ff", "#163fcb")}>Review for invoicing</span> : null}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </section>
      ) : null}
      {activeJobs.length > 0 ? (
        <section style={{ display: "grid", gap: "12px" }}>
          <div style={sectionHeadingRow()}>
            <h2 style={{ margin: 0, fontSize: "18px" }}>Active Jobs</h2>
            <span style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>{activeJobs.length}</span>
          </div>
          <div style={{ display: "grid", gap: "12px" }}>
            {activeJobs.map((item) => (
              <JobListRowCard
                key={item.job.id}
                item={item}
                badge={{ background: "#f0f5f4", color: "#173b36", label: getWorkbenchJobPhaseLabel(item.job) }}
                onOpen={() => openSelectedJob(item.job.id)}
              />
            ))}
          </div>
        </section>
      ) : searchFilteredJobs.length > 0 ? (
        <Card variant="soft" style={{ borderStyle: "dashed", color: "var(--color-text-soft)" }}>
          No active jobs match this view. Choose All active to see the full list.
        </Card>
      ) : jobs.length > 0 ? (
        <Card variant="soft" style={{ borderStyle: "dashed", color: "var(--color-text-soft)" }}>
          No jobs matched that search.
        </Card>
      ) : null}

      {hiddenJobs.length > 0 ? (
        <section style={{ display: "grid", gap: "12px" }}>
          <button
            type="button"
            onClick={() => setShowHiddenJobs((current) => !current)}
            aria-expanded={showHiddenJobs}
            style={{
              ...cardStyle("#fafcff"),
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              width: "100%",
              textAlign: "left",
            }}
          >
            <span>
              <strong style={{ display: "block" }}>Invoiced / Closed</strong>
              <span style={{ color: "var(--color-text-soft)", fontSize: "14px" }}>
                {hiddenJobs.length} job{hiddenJobs.length === 1 ? "" : "s"}
              </span>
            </span>
            <ChevronDown
              size={18}
              aria-hidden="true"
              style={{
                color: "var(--color-text-soft)",
                transition: "transform var(--duration-fast) var(--ease-standard)",
                transform: showHiddenJobs ? "rotate(180deg)" : "none",
              }}
            />
          </button>

          {showHiddenJobs || jobSearch.trim() || jobStatusFilter !== "all" ? (
            <div style={{ display: "grid", gap: "12px" }}>
              {hiddenJobs.map((item) => (
                <JobListRowCard
                  key={item.job.id}
                  item={item}
                  badge={{ background: "#f5f1ef", color: "#5f4332", label: getJobStatusLabel(item.job.status) }}
                  onOpen={() => openSelectedJob(item.job.id)}
                />
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      {capabilities.canCreateJob ? (
        <button
          type="button"
          onClick={() => setShowCreateJob(true)}
          style={floatingButtonStyle()}
          aria-label="New job"
          title="New job"
        >
          <Plus size={22} aria-hidden="true" />
        </button>
      ) : null}
    </section>
  );

  const attachmentsScreen = selectedJob ? (
    <div style={{ display: "grid", gap: "16px" }}>
      <div style={sectionHeadingRow()}>
        <h3 style={{ margin: 0, display: "flex", alignItems: "center", gap: "8px" }}>
          <Paperclip size={16} aria-hidden="true" style={{ color: "var(--color-text-soft)" }} />
          Attachments
          <span style={{ color: "var(--color-text-soft)", fontWeight: 400, fontSize: "14px" }}>
            {jobWorkspace?.attachments.length ?? 0}
          </span>
        </h3>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <Button variant="ghost" size="sm" onClick={() => setJobScreen("main")}>
            <ChevronLeft size={16} aria-hidden="true" style={{ marginRight: "2px" }} />
            Job
          </Button>
          <Button variant="secondary" onClick={() => attachmentInputRef.current?.click()} loading={uploadJobAttachment.isPending}>
            <Upload size={14} aria-hidden="true" style={{ marginRight: "6px" }} />
            Upload
          </Button>
        </div>
      </div>

      {jobWorkspaceQuery.isLoading ? (
        <div
          role="status"
          aria-live="polite"
          style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "12px" }}
        >
          <span style={{ position: "absolute", width: "1px", height: "1px", overflow: "hidden", clip: "rect(0 0 0 0)" }}>
            Loading attachments…
          </span>
          <SkeletonBlock height="150px" />
          <SkeletonBlock height="150px" />
          <SkeletonBlock height="150px" />
        </div>
      ) : null}
      {!jobWorkspaceQuery.isLoading && (jobWorkspace?.attachments.length ?? 0) === 0 ? (
        <Card variant="soft" style={{ borderStyle: "dashed", color: "var(--color-text-soft)" }}>
          No attachments yet. Photos, PDFs, load calcs, and docs will show here.
        </Card>
      ) : null}

      {(jobWorkspace?.attachments ?? []).length > 0 ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "12px" }}>
          {(jobWorkspace?.attachments ?? []).map((attachment) => {
            const isPhoto = attachment.mimeType.startsWith("image/");
            const previewUrl = attachmentPreviewUrls[attachment.storagePath];

            return (
              <div
                key={attachment.id}
                style={{
                  ...cardStyle("#fff"),
                  display: "grid",
                  gap: "10px",
                }}
              >
                <button
                  type="button"
                  onClick={() => void handleOpenAttachment(attachment.storagePath)}
                  style={{
                    border: 0,
                    background: "transparent",
                    padding: 0,
                    margin: 0,
                    textAlign: "left",
                    display: "grid",
                    gap: "10px",
                  }}
                >
                  {isPhoto ? (
                    previewUrl ? (
                      <img
                        src={previewUrl}
                        alt={attachment.fileName}
                        style={{ width: "100%", aspectRatio: "4 / 3", objectFit: "cover", borderRadius: "12px", background: "#eef3fb" }}
                      />
                    ) : (
                      <div style={{ width: "100%", aspectRatio: "4 / 3", borderRadius: "12px", background: "#eef3fb", display: "grid", placeItems: "center", color: "var(--color-text-soft)" }}>
                        Loading photo…
                      </div>
                    )
                  ) : (
                    <div style={{ width: "100%", aspectRatio: "4 / 3", borderRadius: "12px", background: "#f8fafc", display: "grid", placeItems: "center", color: "var(--color-text-soft)", fontWeight: 700 }}>
                      {attachment.mimeType.includes("pdf") ? "PDF" : attachment.mimeType.includes("html") ? "HTML" : "FILE"}
                    </div>
                  )}
                  <div>
                    <strong style={{ display: "block" }}>{attachment.fileName}</strong>
                    <div style={{ color: "var(--color-text-soft)", fontSize: "13px", marginTop: "4px" }}>
                      {attachment.sizeBytes > 0 ? `${Math.max(1, Math.round(attachment.sizeBytes / 1024))} KB · ` : ""}
                      {formatDateTimeLabel(attachment.createdAt)}
                    </div>
                  </div>
                </button>
                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleRemoveAttachment(attachment)}
                    loading={deleteJobAttachment.isPending}
                  >
                    Remove
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  ) : null;

  const actualsScreen = selectedJob ? (
    <div style={{ display: "grid", gap: "16px" }}>
      {localFeedback ? (
        <div
          style={feedbackStyle(localFeedback.tone)}
          role={localFeedback.tone === "error" ? "alert" : "status"}
          aria-live="polite"
        >
          {localFeedback.text}
        </div>
      ) : null}

      <div style={sectionHeadingRow()}>
        <h3 style={{ margin: 0 }}>Actuals</h3>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <Button variant="secondary" size="sm" onClick={() => setShowManualActualComposer(true)}>
            <Plus size={14} aria-hidden="true" style={{ marginRight: "6px" }} />
            Manual cost
          </Button>
          {canGenerateInvoices ? (
            <Button variant="primary" onClick={() => openInvoiceGenerator("actuals")}>
              <Calculator size={14} aria-hidden="true" style={{ marginRight: "6px" }} />
              Generate invoice
            </Button>
          ) : null}
          <Button variant="ghost" size="sm" onClick={() => setJobScreen("main")}>
            <ChevronLeft size={16} aria-hidden="true" style={{ marginRight: "2px" }} />
            Job
          </Button>
        </div>
      </div>

      <section style={{ ...cardStyle("#f8fafc"), borderColor: "#c7d2fe" }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", alignItems: "center", flexWrap: "wrap" }}>
          <div>
            <h3 style={{ margin: 0 }}>TSBC permit actual</h3>
            <div style={{ color: "var(--color-text-soft)", fontSize: "13px", marginTop: "4px" }}>Track the fee actually incurred in job cost and actuals invoicing.</div>
          </div>
          <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", fontWeight: 700 }}>
            <input
              type="checkbox"
              checked={Boolean(permitActualSelection)}
              disabled={createManualActualCostLine.isPending || updateManualActualCostLine.isPending || deleteManualActualCostLine.isPending}
              onChange={(event) => void handleActualPermitSelection(event.target.checked
                ? quotedPermitSelection ?? { type: "other", declaredValue: 0, scheduleYear: currentTsbcFeeScheduleYear() }
                : null)}
            />
            {permitActualSelection ? "Included" : "Not included"}
          </label>
        </div>
        {permitActualSelection ? (
          <div style={{ display: "grid", gap: "10px", marginTop: "12px" }}>
            <div style={{ display: "grid", gridTemplateColumns: isMobileLayout ? "1fr" : "minmax(260px, 2fr) minmax(140px, 1fr)", gap: "10px" }}>
              <label style={{ display: "grid", gap: "6px" }}>
                <span>Permit type</span>
                <select
                  value={permitActualSelection.type}
                  disabled={updateManualActualCostLine.isPending}
                  onChange={(event) => void handleActualPermitSelection({ ...permitActualSelection, type: event.target.value as TsbcPermitSelection["type"] })}
                >
                  {TSBC_PERMIT_TYPE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </label>
              <label style={{ display: "grid", gap: "6px" }}>
                <span>Fee schedule</span>
                <select
                  value={permitActualSelection.scheduleYear}
                  disabled={updateManualActualCostLine.isPending}
                  onChange={(event) => void handleActualPermitSelection({ ...permitActualSelection, scheduleYear: Number(event.target.value) as TsbcPermitSelection["scheduleYear"] })}
                >
                  <option value={2026}>2026</option><option value={2027}>2027</option>
                </select>
              </label>
            </div>
            {TSBC_PERMIT_TYPE_OPTIONS.find((option) => option.value === permitActualSelection.type)?.usesDeclaredValue ? (
              <label key={`${permitActualLine?.id}:${permitActualSelection.declaredValue}`} style={{ display: "grid", gap: "6px", maxWidth: "320px" }}>
                <span>Final declared electrical job value</span>
                <input
                  type="number" min="0" step="1" defaultValue={permitActualSelection.declaredValue}
                  disabled={updateManualActualCostLine.isPending}
                  onBlur={(event) => void handleActualPermitSelection({ ...permitActualSelection, declaredValue: Math.max(0, Number(event.target.value) || 0) })}
                />
              </label>
            ) : null}
            <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" }}>
              <span style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>Update this if the final scope/value changes so the actual cost and paperwork cue stay accurate.</span>
              <strong style={{ fontSize: "20px" }}>${calculateTsbcElectricalPermitFee(permitActualSelection).toFixed(2)}</strong>
            </div>
          </div>
        ) : null}
      </section>

      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "20px",
          padding: "2px 2px 14px",
          borderBottom: "1px solid #e4e8f1",
        }}
      >
        <div>
          <div style={{ color: "var(--color-text-soft)", fontSize: "12px" }}>Estimated Materials</div>
          <strong style={{ fontSize: "18px" }}>{estimatedMaterialsSummary.length}</strong>
        </div>
        <div>
          <div style={{ color: "var(--color-text-soft)", fontSize: "12px" }}>Materials Needed</div>
          <strong style={{ fontSize: "18px" }}>{neededMaterialsSummary.length}</strong>
        </div>
        <div>
          <div style={{ color: "var(--color-text-soft)", fontSize: "12px" }}>Actual Material Lines</div>
          <strong style={{ fontSize: "18px" }}>{(jobWorkspace?.usedMaterials ?? []).length}</strong>
        </div>
        <div>
          <div style={{ color: "var(--color-text-soft)", fontSize: "12px" }}>Actual Labour Entries</div>
          <strong style={{ fontSize: "18px" }}>{(jobWorkspace?.timeEntries ?? []).length}</strong>
        </div>
        <div>
          <div style={{ color: "var(--color-text-soft)", fontSize: "12px" }}>Manual Actual Lines</div>
          <strong style={{ fontSize: "18px" }}>{(jobWorkspace?.manualActualCostLines ?? []).length}</strong>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px" }}>
        <div style={cardStyle("#fff")}>
          <div style={sectionHeadingRow()}>
            <h3 style={{ margin: 0 }}>Estimated Materials</h3>
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                void handleCopyJobMaterialList(
                  "estimated",
                  estimatedMaterialLines.map((item) => ({
                    catalogItemId: item.catalogItemId,
                    sku: item.sku,
                    materialName: item.description,
                    quantity: item.quantity,
                  })),
                )
              }
            >
              <Copy size={13} aria-hidden="true" style={{ marginRight: "5px" }} />
              Copy
            </Button>
          </div>
          {estimatedCopyFeedback ? <div style={{ color: "var(--color-text-soft)", fontSize: "13px", marginTop: "8px" }}>{estimatedCopyFeedback}</div> : null}
          <div style={{ marginTop: "12px" }}>
            {estimatedMaterialsSummary.length === 0 ? (
              <Card variant="soft" style={{ borderStyle: "dashed", color: "var(--color-text-soft)" }}>No quoted material estimate was carried onto this job.</Card>
            ) : (
              <div style={{ display: "grid", gap: "8px" }}>
                {estimatedMaterialsSummary.map((item) => (
                  <div key={`estimated-${item.key}`} style={{ display: "grid", gap: "2px" }}>
                    <strong>{item.description}</strong>
                    <div style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>
                      {item.sectionName ? `${item.sectionName} · ` : ""}
                      {item.sku ? `${item.sku} · ` : ""}
                      {item.quantity} {item.unit}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div style={cardStyle("#fff")}>
          <div style={sectionHeadingRow()}>
            <h3 style={{ margin: 0 }}>Materials Needed</h3>
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                void handleCopyJobMaterialList(
                  "needed",
                  neededMaterialDisplayItems.map((item) => ({
                    catalogItemId: item.catalogItemId,
                    sku: item.materialSku,
                    materialName: item.materialName,
                    quantity: item.quantity,
                  })),
                )
              }
            >
              <Copy size={13} aria-hidden="true" style={{ marginRight: "5px" }} />
              Copy
            </Button>
          </div>
          {neededCopyFeedback ? <div style={{ color: "var(--color-text-soft)", fontSize: "13px", marginTop: "8px" }}>{neededCopyFeedback}</div> : null}
          <div style={{ marginTop: "12px" }}>
            {neededMaterialsSummary.length === 0 ? (
              <Card variant="soft" style={{ borderStyle: "dashed", color: "var(--color-text-soft)" }}>No operational materials list yet.</Card>
            ) : (
              <div style={{ display: "grid", gap: "8px" }}>
                {neededMaterialsSummary.map((item) => (
                  <div key={`needed-${item.key}`} style={{ display: "grid", gap: "2px" }}>
                    <strong>{item.description}</strong>
                    <div style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>
                      {item.sectionName ? `${item.sectionName} · ` : ""}
                      {item.sku ? `${item.sku} · ` : ""}
                      {item.quantity} {item.unit}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <section style={cardStyle("#fff")}>
        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <h3 style={{ margin: 0 }}>Assemblies</h3>
          <InfoHint text="Add repeatable bundles like rough-ins and fixture installs — you can still edit the resulting material lines afterward." />
        </div>

        <div style={{ display: "grid", gap: "12px", marginTop: "12px" }}>
          <AssemblySearchSelect
            ref={assemblySearchRef}
            assemblies={jobWorkspace?.assemblyOptions ?? []}
            selectedAssemblyId={assemblyActualDraft.assemblyId}
            isPending={addAssemblyToActuals.isPending}
            onSelect={(assemblyId) => setAssemblyActualDraft((current) => ({ ...current, assemblyId }))}
          />

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: "8px" }}>
            <select
              value={assemblyActualDraft.sectionName}
              onChange={(event) => setAssemblyActualDraft((current) => ({ ...current, sectionName: event.target.value }))}
            >
              {actualPartOptions.map((partName) => (
                <option key={partName} value={partName === "General" ? "" : partName}>
                  {partName}
                </option>
              ))}
            </select>
            <input
              value={assemblyActualDraft.multiplier}
              onChange={(event) => setAssemblyActualDraft((current) => ({ ...current, multiplier: event.target.value }))}
              inputMode="decimal"
              placeholder="Count / multiplier"
            />
            <select
              value={assemblyActualDraft.workerUserId}
              onChange={(event) => setAssemblyActualDraft((current) => ({ ...current, workerUserId: event.target.value }))}
            >
              {actualsWorkerOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={assemblyActualDraft.workDate}
              onChange={(event) => setAssemblyActualDraft((current) => ({ ...current, workDate: event.target.value }))}
            />
          </div>

          <label style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
            <input
              type="checkbox"
              checked={assemblyActualDraft.addLabor}
              onChange={(event) => setAssemblyActualDraft((current) => ({ ...current, addLabor: event.target.checked }))}
            />
            <span>Also add the assembly labour hours as an actual labour entry</span>
          </label>

          <input
            value={assemblyActualDraft.note}
            onChange={(event) => setAssemblyActualDraft((current) => ({ ...current, note: event.target.value }))}
            placeholder="Optional install note"
          />

          {selectedAssembly ? (
            <div style={{ ...cardStyle("#fafcff"), padding: "14px", display: "grid", gap: "10px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" }}>
                <div>
                  <strong>{selectedAssembly.name}</strong>
                  <div style={{ color: "var(--color-text-soft)", fontSize: "13px", marginTop: "4px" }}>
                    {selectedAssembly.items.length} materials · {selectedAssembly.defaultLaborHours.toFixed(2)} labour hrs each
                  </div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>At current multiplier</div>
                  <strong>{formatMoney(selectedAssemblyMaterialCost)} materials · {selectedAssemblyLaborHours.toFixed(2)} labour hrs</strong>
                </div>
              </div>
              <div style={{ display: "grid", gap: "6px" }}>
                {selectedAssembly.items.map((item) => (
                  <div key={item.id} style={{ display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" }}>
                    <span>{item.materialName}</span>
                    <span style={{ color: "var(--color-text-soft)" }}>
                      {roundMoney(item.quantity * (Number.isFinite(selectedAssemblyMultiplier) ? selectedAssemblyMultiplier : 1))} {item.materialUnit}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div>
            <Button
              variant="secondary"
              onClick={() => void handleAddAssemblyToActuals()}
              disabled={!assemblyActualDraft.assemblyId}
              loading={addAssemblyToActuals.isPending}
            >
              Add Assembly to Actuals
            </Button>
          </div>
        </div>
      </section>

      <section style={cardStyle("#fff")}>
        <div style={sectionHeadingRow()}>
          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <h3 style={{ margin: 0 }}>Materials Used</h3>
            <InfoHint text="Sell-side pricing is set later in Generate Invoice — this is just real cost." />
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              void handleCopyJobMaterialList(
                "used",
                (jobWorkspace?.usedMaterials ?? []).map((item) => ({
                  catalogItemId: item.catalogItemId,
                  sku: item.materialSku,
                  materialName: item.displayName ?? item.materialName,
                  quantity: item.quantity,
                })),
              )
            }
          >
            <Copy size={13} aria-hidden="true" style={{ marginRight: "5px" }} />
            Copy
          </Button>
        </div>

        <div style={{ display: "grid", gap: "12px", marginTop: "12px" }}>
          {usedCopyFeedback ? <div style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>{usedCopyFeedback}</div> : null}
          <MaterialSearchSelect
            ref={usedMaterialSearchRef}
            catalogItems={(jobWorkspace?.materialCatalogOptions ?? []).map((item) => ({
              id: item.id,
              orgId: selectedJob.job.orgId,
              name: item.name,
              sku: item.sku,
              aliases: item.aliases,
              unit: item.unit,
              costPrice: item.costPrice,
              unitPrice: item.unitPrice,
              category: item.category,
              notes: item.notes,
              isActive: true,
              createdBy: null,
              createdAt: "",
              updatedAt: "",
              deletedAt: null,
            }))}
            selectedMaterialId={usedMaterialDraft.materialId}
            isPending={createJobMaterial.isPending}
            onSelect={(materialId) => applyCatalogMaterialToDraft(materialId, setUsedMaterialDraft)}
          />

          <div
            style={{
              display: "grid",
              gridTemplateColumns: isMobileLayout ? "1fr" : "minmax(160px, 1fr) minmax(180px, 2fr) repeat(3, minmax(92px, 1fr))",
              gap: "8px",
              minWidth: 0,
            }}
          >
            <select
              value={usedMaterialDraft.sectionName}
              onChange={(event) => setUsedMaterialDraft((current) => ({ ...current, sectionName: event.target.value }))}
            >
              {actualPartOptions.map((partName) => (
                <option key={partName} value={partName === "General" ? "" : partName}>
                  {partName}
                </option>
              ))}
            </select>
            <input
              value={usedMaterialDraft.displayName}
              onChange={(event) => setUsedMaterialDraft((current) => ({ ...current, displayName: event.target.value }))}
              placeholder="Material name"
            />
            <input
              value={usedMaterialDraft.quantity}
              onChange={(event) => setUsedMaterialDraft((current) => ({ ...current, quantity: event.target.value }))}
              inputMode="decimal"
              placeholder="Qty"
            />
            <input
              value={usedMaterialDraft.unit}
              onChange={(event) => setUsedMaterialDraft((current) => ({ ...current, unit: event.target.value }))}
              placeholder="Unit"
            />
            <input
              value={usedMaterialDraft.unitCost}
              onChange={(event) => setUsedMaterialDraft((current) => ({ ...current, unitCost: event.target.value }))}
              inputMode="decimal"
              placeholder="Unit cost"
            />
          </div>

          <input
            value={usedMaterialDraft.note}
            onChange={(event) => setUsedMaterialDraft((current) => ({ ...current, note: event.target.value }))}
            placeholder="Install note / room / panel / circuit detail"
          />

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "10px" }}>
            <div style={{ ...cardStyle("#fafcff"), padding: "12px" }}>
              <div style={{ color: "var(--color-text-soft)", fontSize: "12px" }}>Extended Cost</div>
              <strong>
                {formatMoney(roundMoney((Number(usedMaterialDraft.quantity) || 0) * (Number(usedMaterialDraft.unitCost) || 0)))}
              </strong>
            </div>
            <div style={{ ...cardStyle("#fafcff"), padding: "12px" }}>
              <div style={{ color: "var(--color-text-soft)", fontSize: "12px" }}>Sell Price</div>
              <strong>Generate in invoice</strong>
            </div>
          </div>

          <div>
            <Button
              variant="secondary"
              disabled={!usedMaterialDraft.materialId || !usedMaterialDraft.displayName.trim() || Number(usedMaterialDraft.quantity) <= 0}
              loading={createJobMaterial.isPending}
              onClick={() => void handleAddJobMaterial("used")}
            >
              Add Material Actual
            </Button>
          </div>

          {(jobWorkspace?.usedMaterials ?? []).length === 0 ? (
            <Card variant="soft" style={{ borderStyle: "dashed", color: "var(--color-text-soft)" }}>No actual materials logged yet.</Card>
          ) : (
            <div style={{ display: "grid", gap: "10px" }}>
              {usedMaterialsByPart.map((section) =>
                section.materials.length === 0 ? null : (
                  <div key={section.name} style={partGroupStyle()}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" }}>
                      <strong>{section.name}</strong>
                      <strong>{formatMoney(section.materials.reduce((total, item) => total + roundMoney(item.quantity * (item.unitCost ?? item.currentCatalogCost ?? 0)), 0))}</strong>
                      {canGenerateInvoices && selectedJob && <SavePartAssemblyButton key={`${selectedJob.job.id}:${section.name}`} jobId={String(selectedJob.job.id)} partName={section.name} materials={section.materials} />}
                    </div>
                    {section.materials.map((item) => (
                      <ActualMaterialEditorCard
                        key={item.id}
                        item={item}
                        isSaving={updateJobMaterial.isPending}
                        isDeleting={deleteJobMaterial.isPending}
                        isDuplicating={duplicateJobMaterial.isPending}
                        actualPartOptions={actualPartOptions}
                        onSave={(input) => updateJobMaterial.mutate(input)}
                        onDelete={() => void handleRemoveJobMaterial(item.id, item.displayName ?? item.materialName)}
                        onDuplicate={() => void handleDuplicateJobMaterial(item.id)}
                      />
                    ))}
                  </div>
                ),
              )}
            </div>
          )}
        </div>
      </section>

      <section style={cardStyle("#fff")}>
        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <h3 style={{ margin: 0 }}>Labour Actuals</h3>
          <InfoHint text="Sell-side labour billing is set later in Generate Invoice — this is just real hours and cost." />
        </div>

        <div style={{ display: "grid", gap: "12px", marginTop: "12px" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: "8px" }}>
            <select
              value={actualLaborDraft.sectionName}
              onChange={(event) => setActualLaborDraft((current) => ({ ...current, sectionName: event.target.value }))}
            >
              {actualPartOptions.map((partName) => (
                <option key={partName} value={partName === "General" ? "" : partName}>
                  {partName}
                </option>
              ))}
            </select>
            <select
              value={actualLaborDraft.workerUserId}
              onChange={(event) => setActualLaborDraft((current) => ({ ...current, workerUserId: event.target.value }))}
            >
              {actualsWorkerOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={actualLaborDraft.workDate}
              onChange={(event) => setActualLaborDraft((current) => ({ ...current, workDate: event.target.value }))}
            />
            <input
              type="time"
              value={actualLaborDraft.startTime}
              onChange={(event) => setActualLaborDraft((current) => ({ ...current, startTime: event.target.value }))}
            />
            <input
              type="time"
              value={actualLaborDraft.endTime}
              onChange={(event) => setActualLaborDraft((current) => ({ ...current, endTime: event.target.value }))}
            />
            <input
              value={actualLaborDraft.hours}
              onChange={(event) => setActualLaborDraft((current) => ({ ...current, hours: event.target.value }))}
              inputMode="decimal"
              placeholder="Hours"
            />
          </div>

          <input
            value={actualLaborDraft.description}
            onChange={(event) => setActualLaborDraft((current) => ({ ...current, description: event.target.value }))}
            placeholder="Description of work"
          />

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "10px" }}>
            <div style={{ ...cardStyle("#fafcff"), padding: "12px" }}>
              <div style={{ color: "var(--color-text-soft)", fontSize: "12px" }}>Hours Used</div>
              <strong>{((actualLaborHoursFromSlot ?? Number(actualLaborDraft.hours)) || 0).toFixed(2)}h</strong>
            </div>
            <div style={{ ...cardStyle("#fafcff"), padding: "12px" }}>
              <div style={{ color: "var(--color-text-soft)", fontSize: "12px" }}>Sell Price</div>
              <strong>Generate in invoice</strong>
            </div>
          </div>

          <div>
            <Button
              variant="secondary"
              onClick={() => void handleAddActualLaborEntry()}
              disabled={!(actualLaborHoursFromSlot ?? Number(actualLaborDraft.hours)) || !actualLaborDraft.description.trim()}
              loading={createActualTimeEntry.isPending}
            >
              Add Labour Entry
            </Button>
          </div>

          {(jobWorkspace?.timeEntries ?? []).length === 0 ? (
            <Card variant="soft" style={{ borderStyle: "dashed", color: "var(--color-text-soft)" }}>No labour entries logged yet.</Card>
          ) : (
            <div style={{ display: "grid", gap: "10px" }}>
              {labourByPart.map((section) =>
                section.entries.length === 0 ? null : (
                  <div key={section.name} style={partGroupStyle()}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" }}>
                      <strong>{section.name}</strong>
                      <strong>{section.entries.reduce((total, entry) => total + entry.hours, 0).toFixed(2)}h</strong>
                    </div>
                    <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: "10px" }}>
                      {section.entries.map((entry) => (
                        <EditableTimeEntryItem
                          key={entry.id}
                          entry={entry}
                          workedByLabel={userLabelsById.get(String(entry.userId)) ?? "Unknown user"}
                          enteredByLabel={userLabelsById.get(String(entry.createdBy)) ?? userLabelsById.get(String(entry.userId)) ?? "Unknown user"}
                          canEdit={selectedJob.permissions.canEditTimeEntries}
                          canDelete={selectedJob.permissions.canDeleteTimeEntries}
                          isSaving={updateTimeEntry.isPending}
                          isDeleting={deleteTimeEntry.isPending}
                          actualPartOptions={actualPartOptions}
                          onSave={async (input) => {
                            await updateTimeEntry.mutateAsync({
                              entryId: entry.id,
                              ...input,
                            });
                          }}
                          onDelete={() => deleteTimeEntry.mutate(entry)}
                        />
                      ))}
                    </ul>
                  </div>
                ),
              )}
            </div>
          )}
        </div>
      </section>

      <div style={{ marginTop: "4px", paddingTop: "16px", borderTop: "1px solid #e4e8f1" }}>
        <span style={{ color: "var(--color-text-soft)", fontSize: "12px", textTransform: "uppercase", letterSpacing: "0.06em" }}>
          Invoicing &amp; job setup
        </span>
      </div>

      <section style={cardStyle("#fff")}>
        <h3 style={{ margin: 0 }}>Saved Invoices</h3>
        <div style={{ display: "grid", gap: "10px", marginTop: "12px" }}>
          {(jobWorkspace?.invoices ?? []).length === 0 ? (
            <Card variant="soft" style={{ borderStyle: "dashed", color: "var(--color-text-soft)" }}>No invoices saved for this job yet.</Card>
          ) : (
            (jobWorkspace?.invoices ?? []).map((invoice) => (
              <button
                key={invoice.id}
                type="button"
                onClick={() => setSelectedSavedInvoice(invoice)}
                style={{
                  border: "1px solid #d9dfeb",
                  borderRadius: "14px",
                  padding: "12px",
                  background: "#fff",
                  color: "inherit",
                  textAlign: "left",
                  display: "flex",
                  justifyContent: "space-between",
                  gap: "12px",
                  alignItems: "center",
                  flexWrap: "wrap",
                  cursor: "pointer",
                }}
              >
                <span>
                  <strong style={{ display: "block" }}>{invoice.number}</strong>
                  <span style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>
                    {new Date(invoice.createdAt).toLocaleDateString()} · {invoice.lines.length} line{invoice.lines.length === 1 ? "" : "s"} · {invoice.status.replaceAll("_", " ")}
                  </span>
                </span>
                <strong>{formatMoney(invoice.total)}</strong>
              </button>
            ))
          )}
        </div>
      </section>

      <section style={cardStyle("#fff")}>
        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <h3 style={{ margin: 0 }}>Job parts</h3>
          <InfoHint text="Group actual materials and labour by part of the job, then invoice any combination of parts." />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "10px", marginTop: "12px", alignItems: "end" }}>
          <label style={{ display: "grid", gap: "6px" }}>
            <span>Job part name</span>
            <input
              value={newActualPartName}
              onChange={(event) => setNewActualPartName(event.target.value)}
              placeholder="Service, Rough-in, Finish..."
            />
          </label>
          <Button variant="secondary" onClick={addActualPart} disabled={!newActualPartName.trim()}>
            Add job part
          </Button>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "12px" }}>
          {actualPartOptions.map((partName) => (
            <span key={partName} style={{display:"inline-flex",gap:8,alignItems:"center"}}><span style={badgeStyle("#eef2ff", "#163fcb")}>{partName}</span>{partRenameButton(partName)}</span>
          ))}
        </div>
      </section>
    </div>
  ) : null;

  const mainJobScreen = selectedJob ? (
    <div style={{ display: "grid", gap: "16px" }}>
      <div
        style={{
          position: "sticky",
          top: "12px",
          zIndex: 10,
          ...cardStyle("#fff"),
          boxShadow: "0 10px 24px rgba(23, 32, 51, 0.06)",
          display: "grid",
          gap: "14px",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", alignItems: "start", flexWrap: "wrap", minWidth: 0 }}>
          <div style={{ display: "grid", gap: "4px", minWidth: 0, flex: "1 1 240px" }}>
            <Button variant="ghost" size="sm" onClick={() => setSelectedJobId(null)} style={{ justifySelf: "start", paddingLeft: 0 }}>
              <ChevronLeft size={16} aria-hidden="true" style={{ marginRight: "2px" }} />
              Jobs
            </Button>
            <div style={{ color: "var(--color-text-soft)", fontSize: "13px", fontWeight: 700 }}>{selectedJob.job.number}</div>
            {selectedJob.job.tags.includes("internal-overhead") ? (
              <div style={{ color: "#7a4d00", fontSize: "13px", fontWeight: 800 }}>Pinned · Internal / Overhead</div>
            ) : null}
            <h1 style={{ margin: 0, fontSize: "28px", overflowWrap: "anywhere" }}>{selectedJob.job.title}</h1>
            {selectedJob.job.fieldName ? (
              <div style={{ color: "#0a4f45", fontSize: "14px", fontWeight: 700, overflowWrap: "anywhere" }}>
                {selectedJob.job.fieldName}
              </div>
            ) : null}
            {selectedJob.contactName ? (
              <div style={{ color: "var(--color-text)", fontSize: "16px", fontWeight: 600, overflowWrap: "anywhere" }}>
                {selectedJob.contactName}
              </div>
            ) : null}
            {selectedJob.contactSubtitle ? (
              <div style={{ color: "var(--color-text-soft)", fontSize: "13px", overflowWrap: "anywhere" }}>{selectedJob.contactSubtitle}</div>
            ) : null}
          </div>
          <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
            {canUpdateJobStatus && !selectedJob.job.tags.includes("internal-overhead") ? (
              <Button variant="primary" size="sm" onClick={openScheduleJob}>
                <CalendarDays size={16} aria-hidden="true" />
                Schedule Job
              </Button>
            ) : null}
            <div
              style={{
                border: "1px solid #d9dfeb",
                borderRadius: "999px",
                padding: "8px 12px",
                background: "#f8fafc",
                fontWeight: 700,
              }}
            >
              {getWorkbenchJobPhaseLabel(selectedJob.job)}
              {selectedJob.job.waitingReason ? ` · ${getWorkbenchWaitingReasonLabel(selectedJob.job.waitingReason)}` : ""}
            </div>
          </div>
        </div>

        {(() => {
          const jobType = (jobWorkspace?.jobTypeOptions ?? []).find((option) => option.id === selectedJob.job.jobTypeId);
          return jobType?.notes ? (
            <div
              style={{
                border: "1px solid #d9dfeb",
                borderRadius: "12px",
                padding: "12px 14px",
                background: "#fffbea",
              }}
            >
              <strong style={{ display: "block", marginBottom: "4px" }}>{jobType.name} notes</strong>
              <div style={{ color: "var(--color-text-soft)", whiteSpace: "pre-wrap" }}>{jobType.notes}</div>
            </div>
          ) : null;
        })()}

        {canUpdateJobStatus ? (
          <div
            style={{
              display: "flex",
              gap: "10px",
              flexWrap: "wrap",
              alignItems: "end",
              background: "var(--color-surface-alt)",
              borderRadius: "12px",
              padding: "10px 12px",
            }}
          >
            <label style={{ display: "grid", gap: "6px" }}>
              <span style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>Job Status</span>
              <select
                value={selectedJob.job.status}
                onChange={(event) =>
                  void updateJobStatus.mutateAsync({
                    jobId: selectedJob.job.id,
                    status: event.target.value as JobStatus,
                    waitingReason: event.target.value === "waiting" ? (selectedJob.job.waitingReason ?? "other") : null,
                  })
                }
                disabled={updateJobStatus.isPending}
                style={{ minHeight: "44px", borderRadius: "12px", padding: "10px 12px" }}
              >
                {allowedSelectedJobStatusOptions.map((status) => (
                  <option key={status} value={status}>
                    {getJobStatusLabel(status)}
                  </option>
                ))}
              </select>
            </label>
            {selectedJob.job.status === "waiting" ? (
              <label style={{ display: "grid", gap: "6px" }}>
                <span style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>Waiting Reason</span>
                <select
                  value={selectedJob.job.waitingReason ?? "other"}
                  onChange={(event) =>
                    void updateJobStatus.mutateAsync({
                      jobId: selectedJob.job.id,
                      status: "waiting",
                      waitingReason: event.target.value as (typeof JOB_WAITING_REASONS)[number],
                    })
                  }
                  disabled={updateJobStatus.isPending}
                  style={{ minHeight: "44px", borderRadius: "12px", padding: "10px 12px" }}
                >
                  {JOB_WAITING_REASONS.map((reason) => (
                    <option key={reason} value={reason}>
                      {getWorkbenchWaitingReasonLabel(reason)}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>
        ) : null}

        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
          <Button
            variant="primary"
            onClick={() => {
              if (selectedJobTimerIsRunning) {
                void stopTimer();
              } else {
                void startTimer(selectedJob.job.id);
              }
            }}
            disabled={!selectedJobTimerIsRunning && startWorkDisabled}
          >
            {selectedJobTimerIsRunning ? (
              <>
                <Square size={14} aria-hidden="true" fill="currentColor" style={{ marginRight: "6px" }} />
                <span style={{ fontVariantNumeric: "tabular-nums" }}>{runningTimerElapsedLabel ?? "00:00:00"}</span>
              </>
            ) : (
              <>
                <Play size={14} aria-hidden="true" fill="currentColor" style={{ marginRight: "6px" }} />
                Start
              </>
            )}
          </Button>
          <Button
            variant="secondary"
            title="Add a field note"
            onClick={() => {
              window.setTimeout(() => {
                activityNoteRef.current?.focus();
                activityNoteRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
              }, 0);
            }}
          >
            <StickyNote size={14} aria-hidden="true" style={{ marginRight: "6px" }} />
            Note
          </Button>
          <Button
            variant="secondary"
            title="Attach a photo or document"
            onClick={() => attachmentInputRef.current?.click()}
          >
            <Paperclip size={14} aria-hidden="true" style={{ marginRight: "6px" }} />
            Attach
          </Button>
          {canArchiveJobs ? (
            <button
              type="button"
              onClick={openEditJob}
              aria-label="Edit job"
              title="Edit job"
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: "36px",
                height: "36px",
                borderRadius: "8px",
                border: "1px solid var(--color-border)",
                background: "var(--color-surface)",
                color: "var(--color-text-soft)",
                cursor: "pointer",
              }}
            >
              <Pencil size={15} aria-hidden="true" />
            </button>
          ) : null}
          <span style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginLeft: "auto" }}>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setJobScreen("attachments")}
              aria-label={`Attachments (${jobWorkspace?.attachments.length ?? 0})`}
              title="Attachments"
            >
              <Paperclip size={14} aria-hidden="true" style={{ marginRight: "5px" }} />
              {jobWorkspace?.attachments.length ?? 0}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setJobScreen("actuals")} title="Actuals">
              <Calculator size={14} aria-hidden="true" style={{ marginRight: "5px" }} />
              Actuals
            </Button>
          </span>
        </div>
      </div>

      <JobQuotePlan materials={estimatedMaterialLines} labour={jobWorkspace?.estimatedLabor ?? selectedJob.job.estimateSnapshot?.laborLines ?? []} hours={selectedJob.job.estimatedHours ?? selectedJob.job.estimateSnapshot?.laborHours ?? 0} />
      <JobTaskBoard key={selectedJob.job.id} jobId={selectedJob.job.id}
        items={selectedJob.actionItems} parts={actualPartOptions} currentUser={currentUser.user}
        crew={actualsWorkerOptions} canCreate={selectedJob.permissions.canCreateActionItem}
        onCreate={(input) => createActionItem.mutateAsync({ ...input, jobId: selectedJob.job.id })}
        onComplete={(item) => resolveActionItem.mutateAsync(item)} />
      <section className="job-organizer" aria-label="Job parts overview">
        <h2>Job parts</h2><p>Keep materials and time with the part of the job they belong to.</p>
        <form onSubmit={(event) => { event.preventDefault(); addActualPart(); }} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end", marginBottom: 16 }}>
          <label style={{ display: "grid", gap: 6, flex: "1 1 200px" }}>
            <span>Job part name</span>
            <input value={newActualPartName} onChange={(event) => setNewActualPartName(event.target.value)} placeholder="e.g. Service, Suite, Garage" style={{ minHeight: 44 }} />
          </label>
          <Button type="submit" disabled={!newActualPartName.trim()} style={{ minHeight: 44 }}>+ Add job part</Button>
        </form>

        <div className="job-parts-grid">{actualPartOptions.map(part => {
          const materialCount = (jobWorkspace?.usedMaterials ?? []).filter(row => (row.sectionName?.trim() || "General") === part).length;
          const entries = (jobWorkspace?.timeEntries ?? []).filter(row => (row.sectionName?.trim() || "General") === part && row.status !== "rejected");
          return <div className="job-part-card" key={part}><strong>{part}</strong> {partRenameButton(part)}<p>{estimatedMaterialLines.filter(row => (row.sectionName?.trim() || "General") === part).length} planned material lines · {(jobWorkspace?.estimatedLabor ?? []).filter(row => (row.sectionName?.trim() || "General") === part).reduce((total, row) => total + row.quantity, 0)} planned hours</p><p>Actual: {materialCount} material entries · {entries.length} time entries</p>
            <button type="button" onClick={() => setJobScreen("actuals")}>View materials & time</button></div>;
        })}</div>
      </section>
      <section style={{ ...cardStyle("#fafcff"), minWidth: 0 }}>
        <h3 style={{ marginTop: 0, marginBottom: "12px" }}>Overview</h3>
        <div style={{ display: "grid", gap: "10px", marginBottom: "16px" }}>
          <div style={sectionHeadingRow()}>
            <div>
              <div style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>Assigned Crew</div>
              <strong>{selectedJob.assignments.length > 0 ? getAssignmentNames(selectedJob.assignments) : "Nobody assigned yet"}</strong>
            </div>
            {canManageAssignments ? (
              <Button variant="secondary" size="sm" onClick={() => setShowAssignPeople(true)}>
                <UserPlus size={14} aria-hidden="true" style={{ marginRight: "6px" }} />
                Add
              </Button>
            ) : null}
          </div>
          {selectedJob.assignments.length > 0 ? (
            <AssignmentChipList
              assignments={selectedJob.assignments}
              getUserLabel={(userId) => assignableUsers.find((user) => user.id === userId)?.label ?? "Unknown user"}
              canManage={canManageAssignments}
              isRemoving={removeJobAssignment.isPending}
              onRemove={(assignmentId, userLabel) => void handleRemoveAssignment(assignmentId, userLabel)}
              emptyLabel="Nobody assigned yet."
            />
          ) : null}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "12px" }}>
          <div>
            <div style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>Customer / Contact</div>
            <strong>{jobWorkspace?.contactName ?? "No contact linked"}</strong>
            {jobWorkspace?.contactSubtitle ? <div style={{ color: "var(--color-text-soft)", fontSize: "13px", marginTop: "4px" }}>{jobWorkspace.contactSubtitle}</div> : null}
          </div>
          <div>
            <div style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>Linked Quote</div>
            <strong>{jobWorkspace?.linkedQuote ? jobWorkspace.linkedQuote.number : "No linked quote"}</strong>
          </div>
          <div>
            <div style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>Next Scheduled Work</div>
            <strong>
              {jobWorkspace?.nextScheduledWork
                ? formatNextScheduledLabel(jobWorkspace.nextScheduledWork.startAt, jobWorkspace.nextScheduledWork.endAt)
                : "Nothing scheduled"}
            </strong>
          </div>
          <div>
            <div style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>Estimated Hours</div>
            <strong>{selectedJob.job.estimatedHours ? `${selectedJob.job.estimatedHours.toFixed(2)}h` : "Not set"}</strong>
          </div>
        </div>
        {selectedJob.job.description ? (
          <div style={{ marginTop: "12px", color: "var(--color-text-muted)" }}>{selectedJob.job.description}</div>
        ) : null}
      </section>

      <section style={{ ...cardStyle("#fff"), minWidth: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", alignItems: "center", flexWrap: "wrap" }}>
          <div>
            <h3 style={{ margin: 0 }}>Paperwork summary</h3>
            <div style={{ color: "var(--color-text-soft)", fontSize: "13px", marginTop: "4px" }}>Recent job activity at a glance.</div>
          </div>
          <div style={{ display: "flex", gap: "6px" }}>
            <Button variant={activitySummaryDays === 7 ? "primary" : "secondary"} size="sm" onClick={() => setActivitySummaryDays(7)}>7 days</Button>
            <Button variant={activitySummaryDays === 30 ? "primary" : "secondary"} size="sm" onClick={() => setActivitySummaryDays(30)}>30 days</Button>
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(125px, 1fr))", gap: "10px", marginTop: "14px" }}>
          {[
            ["Time", `${activitySummary.hours.toFixed(2)}h · ${activitySummary.timeEntries} entries`],
            ["Materials", `${activitySummary.materials} logged`],
            ["Other costs", `${activitySummary.costs} changed`],
            ["Notes", String(activitySummary.notes)],
            ["Uploads", String(activitySummary.uploads)],
            ["Invoices", String(activitySummary.invoices)],
          ].map(([label, value]) => (
            <div key={label} style={{ ...cardStyle("#fafcff"), padding: "11px" }}>
              <div style={{ color: "var(--color-text-soft)", fontSize: "12px" }}>{label}</div>
              <strong>{value}</strong>
            </div>
          ))}
        </div>
        <div style={{ display: "grid", gap: "6px", marginTop: "12px", fontSize: "13px" }}>
          <div><strong>Last update:</strong> {activitySummary.lastActivityAt ? formatDateTimeLabel(activitySummary.lastActivityAt) : "No recorded activity"}</div>
          {permitActualSelection && quotedPermitSelection && (permitActualSelection.type !== quotedPermitSelection.type || permitActualSelection.declaredValue !== quotedPermitSelection.declaredValue) ? (
            <div style={{ color: "#9a3412" }}><strong>Permit review:</strong> Actual permit scope/value differs from the quote; confirm the active TSBC permit reflects the final work.</div>
          ) : null}
          {!(permitActualSelection && quotedPermitSelection && (permitActualSelection.type !== quotedPermitSelection.type || permitActualSelection.declaredValue !== quotedPermitSelection.declaredValue)) ? (
            <div style={{ color: "#166534" }}>No specific paperwork exception is flagged from the recorded data.</div>
          ) : null}
        </div>
      </section>

      <section style={{ ...cardStyle("#fff"), minWidth: 0 }}>
        <h3 style={{ margin: 0 }}>Activity</h3>

        <div style={{ display: "grid", gap: "12px", marginTop: "12px" }}>
          <textarea
            ref={activityNoteRef}
            value={activityNoteDraft}
            onChange={(event) => setActivityNoteDraft(event.target.value)}
            rows={4}
            placeholder="Add a field note, customer update, or job reminder"
            style={{ width: "100%", resize: "vertical" }}
          />
          <div>
            <Button variant="primary" onClick={() => void handleSubmitActivityNote()} disabled={!activityNoteDraft.trim()} loading={addJobNote.isPending}>
              <StickyNote size={14} aria-hidden="true" style={{ marginRight: "6px" }} />
              Add Note
            </Button>
          </div>
        </div>

        <div style={{ display: "grid", gap: "12px", marginTop: "16px" }}>
          {jobWorkspaceQuery.isLoading ? (
            <div role="status" aria-live="polite" style={{ display: "grid", gap: "8px" }}>
              <span style={{ position: "absolute", width: "1px", height: "1px", overflow: "hidden", clip: "rect(0 0 0 0)" }}>
                Loading activity…
              </span>
              <SkeletonBlock height="52px" />
            </div>
          ) : null}
          {(jobWorkspace?.activity.length ?? 0)>6 && <button type="button" onClick={()=>setShowAllActivity(value=>!value)}>{showAllActivity?"Show recent activity":`Show all ${jobWorkspace?.activity.length} updates`}</button>}
          {!jobWorkspaceQuery.isLoading && (jobWorkspace?.activity.length ?? 0) === 0 ? (
            <Card variant="soft" style={{ borderStyle: "dashed", color: "var(--color-text-soft)" }}>
              No activity yet. Notes and uploads will start building the job history here.
            </Card>
          ) : null}
          {(jobWorkspace?.activity ?? []).slice(0,showAllActivity?undefined:6).map((entry) => (
            <div key={entry.id} style={{ ...cardStyle("#fafcff"), padding: "14px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", alignItems: "start", flexWrap: "wrap" }}>
                <div>
                  <strong>{entry.title}</strong>
                  <div style={{ color: "var(--color-text-soft)", fontSize: "13px", marginTop: "4px" }}>{formatDateTimeLabel(entry.createdAt)}</div>
                </div>
                <span style={{ color: "var(--color-text-soft)", fontSize: "12px", textTransform: "uppercase", letterSpacing: "0.08em" }}>
                  {entry.type.replace("_", " ")}
                </span>
              </div>
              {entry.body ? <div style={{ marginTop: "10px", color: "var(--color-text-muted)", whiteSpace: "pre-wrap" }}>{entry.body}</div> : null}
            </div>
          ))}
        </div>
      </section>

      <details style={{ ...cardStyle("#fff"), minWidth: 0 }}>
        <summary style={{ cursor: "pointer", fontWeight: 700, padding: "8px 0" }}>Materials needed · {(jobWorkspace?.neededMaterials ?? []).length} to pick up</summary>
        <div style={sectionHeadingRow()}>
          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <h3 style={{ margin: 0 }}>Materials Needed</h3>
            <InfoHint text="A grab list for the field — kept separate from actual materials used." />
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              void handleCopyJobMaterialList(
                "needed",
                neededMaterialDisplayItems.filter((item) => item.isPersisted).map((item) => ({
                  catalogItemId: item.catalogItemId,
                  materialName: item.materialName,
                  quantity: item.quantity,
                })),
              )
            }
          >
            <Copy size={13} aria-hidden="true" style={{ marginRight: "5px" }} />
            Copy
          </Button>
        </div>

        <div style={{ display: "grid", gap: "12px", marginTop: "12px" }}>
          {neededCopyFeedback ? <div style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>{neededCopyFeedback}</div> : null}
          <MaterialSearchSelect
            ref={neededMaterialSearchRef}
            catalogItems={(jobWorkspace?.materialCatalogOptions ?? []).map((item) => ({
              id: item.id,
              orgId: selectedJob.job.orgId,
              name: item.name,
              sku: item.sku,
              aliases: item.aliases,
              unit: item.unit,
              costPrice: item.costPrice,
              unitPrice: item.unitPrice,
              category: item.category,
              notes: item.notes,
              isActive: true,
              createdBy: null,
              createdAt: "",
              updatedAt: "",
              deletedAt: null,
            }))}
            selectedMaterialId={neededMaterialDraft.materialId}
            isPending={createJobMaterial.isPending}
            onSelect={(materialId) => applyCatalogMaterialToDraft(materialId, setNeededMaterialDraft)}
          />
          <div
            style={{
              display: "grid",
              gridTemplateColumns: isMobileLayout ? "1fr" : "110px 1fr auto",
              gap: "8px",
              alignItems: "start",
              minWidth: 0,
            }}
          >
            <input
              value={neededMaterialDraft.quantity}
              onChange={(event) => setNeededMaterialDraft((current) => ({ ...current, quantity: event.target.value }))}
              inputMode="decimal"
              placeholder="Qty"
            />
            <input
              value={neededMaterialDraft.note}
              onChange={(event) => setNeededMaterialDraft((current) => ({ ...current, note: event.target.value }))}
              placeholder="Optional note"
            />
            <Button
              variant="secondary"
              size="sm"
              disabled={!neededMaterialDraft.materialId || !neededMaterialDraft.quantity}
              loading={createJobMaterial.isPending}
              onClick={() => void handleAddJobMaterial("needed")}
            >
              Add
            </Button>
          </div>

          <p style={{ margin: 0, color: "var(--color-text-soft)", fontSize: 13 }}>Tap Picked up to clear one item from this list. This does not add it to materials used.</p>
          {(jobWorkspace?.neededMaterials ?? []).length === 0 ? (
            <Card variant="soft" style={{ borderStyle: "dashed", color: "var(--color-text-soft)" }}>All clear — no materials waiting for pickup.</Card>
          ) : (
            <div style={{ display: "grid", gap: "10px" }}>
              {neededMaterialDisplayItems.filter((item) => item.isPersisted).map((item) => (
                <div key={item.key} style={{ ...cardStyle("#fafcff"), padding: "12px", display: "grid", gap: "8px", minWidth: 0 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", alignItems: "start", flexWrap: "wrap", minWidth: 0 }}>
                    <div>
                      <strong style={{ overflowWrap: "anywhere" }}>{item.materialName}</strong>
                      <div style={{ color: "var(--color-text-soft)", fontSize: "13px", marginTop: "4px" }}>
                        {item.sectionName ? `${item.sectionName} · ` : ""}
                        {item.materialSku ? `${item.materialSku} · ` : ""}
                        {item.quantity} {item.materialUnit}
                      </div>
                      {!item.isPersisted ? (
                        <div style={{ color: "var(--color-text-soft)", fontSize: "12px", marginTop: "4px" }}>
                          From quote estimate
                        </div>
                      ) : null}
                    </div>
                    {item.isPersisted && item.id ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => markMaterialPickedUp.mutate(item.id as string)}
                        disabled={markMaterialPickedUp.isPending || updateJobMaterial.isPending}
                        loading={markMaterialPickedUp.isPending && markMaterialPickedUp.variables === item.id}
                        style={{ minHeight: 44 }}
                        aria-label={`Mark ${item.materialName} picked up`}
                      >
                        ✓ Picked up
                      </Button>
                    ) : null}
                  </div>
                  {item.isPersisted && item.id ? (
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: isMobileLayout ? "1fr" : "110px 1fr auto",
                        gap: "8px",
                        minWidth: 0,
                      }}
                    >
                      <input
                        defaultValue={String(item.quantity)}
                        inputMode="decimal"
                        onBlur={(event) => {
                          const nextQuantity = Number(event.target.value);
                          if (
                            item.catalogItemId &&
                            Number.isFinite(nextQuantity) &&
                            nextQuantity > 0 &&
                            nextQuantity !== item.quantity
                          ) {
                            updateJobMaterial.mutate({
                              jobMaterialId: item.id as string,
                              catalogItemId: item.catalogItemId,
                              quantity: nextQuantity,
                              note: item.note,
                            });
                          }
                        }}
                      />
                      <input
                        defaultValue={item.note ?? ""}
                        placeholder="Optional note"
                        onBlur={(event) => {
                          if (item.catalogItemId && (event.target.value || "") !== (item.note ?? "")) {
                            updateJobMaterial.mutate({
                              jobMaterialId: item.id as string,
                              catalogItemId: item.catalogItemId,
                              quantity: item.quantity,
                              note: event.target.value || null,
                            });
                          }
                        }}
                      />
                      <span style={{ color: "var(--color-text-soft)", fontSize: "13px", alignSelf: "center" }}>{item.materialUnit}</span>
                    </div>
                  ) : item.note ? (
                    <div style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>{item.note}</div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
          {estimatedMaterialLines.length > 0 && <details>
            <summary style={{ cursor: "pointer", padding: "12px 0" }}>Quote estimate · reference only ({estimatedMaterialLines.length})</summary>
            <p>These are planned quantities, not outstanding pickup requests.</p>
            {estimatedMaterialLines.map((line, index) => <div key={index} style={{ padding: "8px 0" }}>{line.description} · {line.quantity} {line.unit}</div>)}
          </details>}
        </div>
      </details>

      {selectedJob && currentUser && (currentUser.user.role === "owner" || currentUser.user.role === "office") && <section style={{...cardStyle("#fff"),minWidth:0}}>
        <JobOverheadsPanel key={selectedJob.job.id} orgId={currentUser.user.orgId} row={{
          jobId:selectedJob.job.id,jobNumber:selectedJob.job.number,title:selectedJob.job.title,status:selectedJob.job.status,
          isArchived:!!selectedJob.job.deletedAt,jobTypeId:selectedJob.job.jobTypeId??null,jobTypeName:null,performance:jobWorkspace?.performance??null,
          address:[selectedJob.job.addressLine1,selectedJob.job.addressLine2,selectedJob.job.city,selectedJob.job.region,selectedJob.job.postalCode].filter(Boolean).join(', '),
          workedDays:(jobWorkspace?.timeEntries??[]).filter(e=>e.status!=='rejected'&&e.hours>0).map(e=>e.workDate),
          recordedMileage:(jobWorkspace?.manualActualCostLines??[]).filter(e=>e.category==='mileage').reduce((sum,e)=>sum+e.totalCost,0),
          hasRecordedMileage:(jobWorkspace?.manualActualCostLines??[]).some(e=>e.category==='mileage')
        }}/>
      </section>}

      <section ref={manualActualSectionRef} style={{ ...cardStyle("#fff"), minWidth: 0 }}>
        <div style={sectionHeadingRow()}>
          <div style={{ minWidth: 0, display: "flex", alignItems: "center", gap: "6px" }}>
            <h3 style={{ margin: 0 }}>Manual Actual Costs</h3>
            <InfoHint text="Direct costs entered here stay separate from materials and labour imports, but still roll into job cost totals." />
          </div>
          {!showManualActualComposer ? (
            <Button variant="secondary" size="sm" onClick={() => setShowManualActualComposer(true)}>
              <Plus size={14} aria-hidden="true" style={{ marginRight: "6px" }} />
              Add line
            </Button>
          ) : null}
        </div>

        <div style={{ display: "grid", gap: "12px", marginTop: "12px" }}>
          {showManualActualComposer ? (
            <div ref={manualActualComposerCardRef} style={{ display: "grid", gap: "12px", minWidth: 0 }}>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: isMobileLayout ? "1fr" : "minmax(140px, 1fr) minmax(220px, 2fr)",
                  gap: "8px",
                  minWidth: 0,
                }}
              >
                <label style={{ display: "grid", gap: "6px", minWidth: 0 }}>
                  <span style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>Category</span>
                  <select
                    value={manualActualCostDraft.category}
                    onChange={(event) => setManualActualCostDraft((current) => {
                      const category = event.target.value as JobManualActualCategory;
                      return {
                        ...current,
                        category,
                        description: category === "mileage" && !current.description.trim() ? "Job mileage" : current.description,
                      };
                    })}
                    style={{ minWidth: 0 }}
                  >
                    <option value="labor">Labour</option>
                    <option value="material">Material</option>
                    <option value="mileage">Mileage</option>
                    <option value="equipment">Equipment</option>
                    <option value="subcontractor">Subcontractor</option>
                    <option value="other">Other</option>
                  </select>
                </label>
                <label style={{ display: "grid", gap: "6px", minWidth: 0 }}>
                  <span style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>Description</span>
                  <input
                    ref={manualActualDescriptionRef}
                    value={manualActualCostDraft.description}
                    onChange={(event) => setManualActualCostDraft((current) => ({ ...current, description: event.target.value }))}
                    placeholder="Description"
                    style={{ minWidth: 0 }}
                  />
                </label>
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: isMobileLayout ? "1fr" : "repeat(auto-fit, minmax(120px, 1fr))",
                  gap: "8px",
                  minWidth: 0,
                }}
              >
                <label style={{ display: "grid", gap: "6px", minWidth: 0 }}>
                  <span style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>Part</span>
                  <select
                    value={manualActualCostDraft.sectionName}
                    onChange={(event) => setManualActualCostDraft((current) => ({ ...current, sectionName: event.target.value }))}
                    style={{ minWidth: 0 }}
                  >
                    {actualPartOptions.map((partName) => (
                      <option key={partName} value={partName === "General" ? "" : partName}>
                        {partName}
                      </option>
                    ))}
                  </select>
                </label>
                <label style={{ display: "grid", gap: "6px", minWidth: 0 }}>
                  <span style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>
                    {manualActualCostDraft.category === "mileage" ? "Kilometres" : "Quantity"}
                  </span>
                  <input
                    value={manualActualCostDraft.quantity}
                    onChange={(event) =>
                      setManualActualCostDraft((current) => {
                        const nextQuantity = event.target.value;
                        const nextQuantityNumber = Number(nextQuantity) || 0;
                        const unitCostNumber = Number(current.unitCost) || 0;
                        return {
                          ...current,
                          quantity: nextQuantity,
                          totalCost: String(roundMoney(nextQuantityNumber * unitCostNumber)),
                        };
                      })
                    }
                    inputMode="decimal"
                    placeholder={manualActualCostDraft.category === "mileage" ? "Kilometres" : "Qty"}
                    style={{ minWidth: 0 }}
                  />
                </label>
                <label style={{ display: "grid", gap: "6px", minWidth: 0 }}>
                  <span style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>
                    {manualActualCostDraft.category === "mileage" ? "Rate per km" : "Unit Cost"}
                  </span>
                  <input
                    value={manualActualCostDraft.unitCost}
                    onChange={(event) =>
                      setManualActualCostDraft((current) => {
                        const nextUnitCost = event.target.value;
                        const nextUnitCostNumber = Number(nextUnitCost) || 0;
                        const quantityNumber = Number(current.quantity) || 0;
                        return {
                          ...current,
                          unitCost: nextUnitCost,
                          totalCost: String(roundMoney(quantityNumber * nextUnitCostNumber)),
                        };
                      })
                    }
                    inputMode="decimal"
                    placeholder={manualActualCostDraft.category === "mileage" ? "$/km" : "Unit cost"}
                    style={{ minWidth: 0 }}
                  />
                </label>
                <label style={{ display: "grid", gap: "6px", minWidth: 0 }}>
                  <span style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>Total Cost</span>
                  <input
                    value={manualActualCostDraft.totalCost}
                    onChange={(event) =>
                      setManualActualCostDraft((current) => {
                        const nextTotalCost = event.target.value;
                        const nextTotalNumber = Number(nextTotalCost) || 0;
                        const quantityNumber = Number(current.quantity) || 0;
                        return {
                          ...current,
                          totalCost: nextTotalCost,
                          unitCost: quantityNumber > 0 ? String(roundMoney(nextTotalNumber / quantityNumber)) : current.unitCost,
                        };
                      })
                    }
                    inputMode="decimal"
                    placeholder="Total cost"
                    style={{ minWidth: 0 }}
                  />
                </label>
              </div>

              <label style={{ display: "grid", gap: "6px", minWidth: 0 }}>
                <span style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>Note</span>
                <input
                  value={manualActualCostDraft.note}
                  onChange={(event) => setManualActualCostDraft((current) => ({ ...current, note: event.target.value }))}
                  placeholder="Optional note"
                  style={{ minWidth: 0 }}
                />
              </label>

              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <Button
                  variant="primary"
                  onClick={() => void handleAddManualActualCostLine()}
                  disabled={
                    !manualActualCostDraft.description.trim() ||
                    Number(manualActualCostDraft.quantity) < 0 ||
                    Number(manualActualCostDraft.unitCost) < 0 ||
                    Number(manualActualCostDraft.totalCost) < 0
                  }
                  loading={createManualActualCostLine.isPending}
                >
                  Save Manual Actual Line
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setManualActualCostDraft(createEmptyManualActualCostDraft());
                    setShowManualActualComposer(false);
                  }}
                  disabled={createManualActualCostLine.isPending}
                >
                  Cancel
                </Button>
              </div>
            </div>
          ) : null}

          {(jobWorkspace?.manualActualCostLines ?? []).length === 0 ? (
            <Card variant="soft" style={{ borderStyle: "dashed", color: "var(--color-text-soft)" }}>
              No manual cost lines yet.
            </Card>
          ) : (
            <div style={{ display: "grid", gap: "10px" }}>
              {manualActualCostsByPart.map((section) =>
                section.lines.length === 0 ? null : (
                  <div key={section.name} style={partGroupStyle()}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" }}>
                      <strong>{section.name}</strong>
                      <strong>{formatMoney(section.lines.reduce((total, line) => total + line.totalCost, 0))}</strong>
                    </div>
                    {section.lines.map((item) => (
                      <ManualActualCostEditorCard
                        key={item.id}
                        item={item}
                        isSaving={updateManualActualCostLine.isPending}
                        isDeleting={deleteManualActualCostLine.isPending}
                        actualPartOptions={actualPartOptions}
                        onSave={(input) => updateManualActualCostLine.mutate(input)}
                        onDelete={() => void handleRemoveManualActualCostLine(item)}
                      />
                    ))}
                  </div>
                ),
              )}
            </div>
          )}
        </div>
      </section>

      <section style={cardStyle("#fff")}>
        <h3 style={{ margin: 0, display: "flex", alignItems: "center", gap: "8px" }}>
          <Clock size={16} aria-hidden="true" style={{ color: "var(--color-text-soft)" }} />
          Timer
        </h3>

        <div style={{ display: "grid", gap: "16px", marginTop: "12px" }}>
          <TimeTrackerPanel
            selectedJobId={selectedJob.job.id}
            canCreateTimeEntry={selectedJob.permissions.canCreateTimeEntry}
            availableJobs={jobs.map((item) => ({
              id: item.job.id,
              label: `${item.job.number} · ${item.job.title}`,
              canTrack: item.permissions.canCreateTimeEntry,
            }))}
            availableWorkers={(() => {
              const options = selectedJob.assignments.map((assignment) => ({
                id: String(assignment.userId),
                label: userLabelsById.get(String(assignment.userId)) ?? "Unknown user",
              }));

              const currentUserOption = {
                id: String(currentUser.user.id),
                label: currentUser.user.fullName,
              };

              return options.some((option) => option.id === currentUserOption.id)
                ? options
                : [currentUserOption, ...options];
            })()}
            draft={panelDraft}
            activeRunningTimerDraft={activeRunningTimerDraft}
            isSaving={isSavingTimeEntryDraft}
            runningJobLabel={runningTimerJob ? `${runningTimerJob.job.number} · ${runningTimerJob.job.title}` : null}
            actualPartOptions={actualPartOptions}
            onAddPart={addActualPartToSlice}
            onStart={startTimer}
            onStartManual={startManualEntry}
            onUpdateDraft={
              panelDraft?.activeTimerId && activeRunningTimerDraft?.jobId === selectedJob.job.id
                ? updateActiveRunningTimerDraft
                : updateTimeEntryDraft
            }
            onStop={stopTimer}
            onSave={saveTimeEntryDraft}
            onDiscard={discardTimeEntryDraft}
            onGoToRunningJob={() => {
              if (activeRunningTimerDraft?.jobId) {
                openSelectedJob(activeRunningTimerDraft.jobId);
              }
            }}
          />

          <div style={{ display: "grid", gap: "10px" }}>
            <h4 style={{ margin: 0 }}>Recent Entries</h4>
            {selectedJob.timeEntries.length === 0 ? (
              <Card variant="soft" style={{ borderStyle: "dashed", color: "var(--color-text-soft)" }}>No time entries yet.</Card>
            ) : (
              <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
                {selectedJob.timeEntries.slice(0, 5).map((entry) => (
                  <EditableTimeEntryItem
                    key={entry.id}
                    entry={entry}
                    workedByLabel={userLabelsById.get(String(entry.userId)) ?? "Unknown user"}
                    enteredByLabel={userLabelsById.get(String(entry.createdBy)) ?? userLabelsById.get(String(entry.userId)) ?? "Unknown user"}
                    canEdit={selectedJob.permissions.canEditTimeEntries}
                    canDelete={selectedJob.permissions.canDeleteTimeEntries}
                    isSaving={updateTimeEntry.isPending}
                    isDeleting={deleteTimeEntry.isPending}
                    actualPartOptions={actualPartOptions}
                    onSave={async (input) => {
                      await updateTimeEntry.mutateAsync({
                        entryId: entry.id,
                        ...input,
                      });
                    }}
                    onDelete={() => deleteTimeEntry.mutate(entry)}
                  />
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      {canManageAssignments ? (
        <Modal
          open={showAssignPeople}
          onClose={() => setShowAssignPeople(false)}
          placement="bottom"
          title="Add Person"
        >
            <label style={{ position: "relative", display: "flex", alignItems: "center" }}>
              <span style={{ position: "absolute", width: "1px", height: "1px", overflow: "hidden", clip: "rect(0 0 0 0)" }}>
                Search by name
              </span>
              <Search size={16} aria-hidden="true" style={{ position: "absolute", left: "12px", color: "var(--color-text-soft)" }} />
              <input
                value={assignmentSearch}
                onChange={(event) => setAssignmentSearch(event.target.value)}
                placeholder="Search by name"
                style={{ fontSize: "16px", width: "100%", paddingLeft: "36px" }}
              />
            </label>

            <div style={{ display: "grid", gap: "8px" }}>
              {filteredAssignableUsers.length === 0 ? (
                <div style={{ color: "var(--color-text-soft)" }}>No matching users.</div>
              ) : (
                filteredAssignableUsers.map((user) => {
                  const alreadyAssigned = selectedAssignedUserIds.has(user.id);

                  return (
                    <button
                      key={user.id}
                      type="button"
                      onClick={() => {
                        if (alreadyAssigned || !selectedJob) {
                          return;
                        }

                        void assignJob.mutateAsync({ jobId: selectedJob.job.id, userId: user.id }).then(() => {
                          setShowAssignPeople(false);
                          setAssignmentSearch("");
                        });
                      }}
                      disabled={alreadyAssigned || assignJob.isPending}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: "12px",
                        width: "100%",
                        padding: "14px 12px",
                        borderRadius: "14px",
                        border: "1px solid #d9dfeb",
                        background: alreadyAssigned ? "#f6f8fb" : "#fff",
                        color: alreadyAssigned ? "#8a93a5" : "var(--color-text)",
                        textAlign: "left",
                      }}
                    >
                      <span>{user.label}</span>
                      <span style={{ fontSize: "13px", color: alreadyAssigned ? "#8a93a5" : "var(--color-text-soft)" }}>
                        {alreadyAssigned ? "Already assigned" : "Add"}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
        </Modal>
      ) : null}

      <Modal
        open={Boolean(showScheduleJob && selectedJob)}
        onClose={() => setShowScheduleJob(false)}
        placement="bottom"
        title="Schedule Job"
      >
        {selectedJob ? (
          <div style={{ display: "grid", gap: "14px" }}>
            <p style={{ margin: 0, color: "var(--color-text-soft)" }}>
              Schedule {selectedJob.job.number} · {selectedJob.job.title} without leaving the job page.
            </p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "12px" }}>
              <label style={{ display: "grid", gap: "6px" }}>
                <span style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>Date</span>
                <input type="date" value={scheduleJobDraft.day} onChange={(event) => setScheduleJobDraft((current) => ({ ...current, day: event.target.value }))} />
              </label>
              <label style={{ display: "grid", gap: "6px" }}>
                <span style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>Start time</span>
                <input type="time" value={scheduleJobDraft.startTime} onChange={(event) => setScheduleJobDraft((current) => ({ ...current, startTime: event.target.value }))} />
              </label>
              <label style={{ display: "grid", gap: "6px" }}>
                <span style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>Hours</span>
                <input type="number" min="0.25" step="0.25" value={scheduleJobDraft.durationHours} onChange={(event) => setScheduleJobDraft((current) => ({ ...current, durationHours: event.target.value }))} />
              </label>
            </div>
            <label style={{ display: "grid", gap: "6px" }}>
              <span style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>Crew member</span>
              <select value={scheduleJobDraft.userId} onChange={(event) => setScheduleJobDraft((current) => ({ ...current, userId: event.target.value }))}>
                <option value="">Unassigned</option>
                {assignableUsers.map((user) => <option key={user.id} value={user.id}>{user.label}</option>)}
              </select>
            </label>
            <label style={{ display: "grid", gap: "6px" }}>
              <span style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>Schedule notes</span>
              <textarea rows={3} value={scheduleJobDraft.notes} onChange={(event) => setScheduleJobDraft((current) => ({ ...current, notes: event.target.value }))} placeholder="Optional instructions for this scheduled block" />
            </label>
            {jobWorkspace?.nextScheduledWork ? (
              <div style={{ border: "1px solid #d9dfeb", borderRadius: "12px", padding: "10px 12px", background: "#f8fafc", color: "var(--color-text-soft)", fontSize: "13px" }}>
                This job already has upcoming scheduled work. Saving will add another block.
              </div>
            ) : null}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
              <Button variant="secondary" onClick={() => setShowScheduleJob(false)}>Cancel</Button>
              <Button variant="primary" onClick={() => void handleScheduleJob()} loading={scheduleJob.isPending}>Schedule Job</Button>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(showEditJob && selectedJob && editJobDraft)}
        onClose={() => setShowEditJob(false)}
        placement="bottom"
        title="Edit Job"
      >
        {selectedJob && editJobDraft ? (
          <>
            <p style={{ margin: 0, color: "var(--color-text-soft)" }}>
              Update the practical job details without leaving the work screen.
            </p>

            <div style={{ display: "grid", gap: "12px" }}>
              <label style={{ display: "grid", gap: "6px" }}>
                <span style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>Job Title</span>
                <input
                  value={editJobDraft.title}
                  onChange={(event) => setEditJobDraft((current) => current ? { ...current, title: event.target.value } : current)}
                  style={{ fontSize: "16px" }}
                />
              </label>

              <label style={{ display: "grid", gap: "6px" }}>
                <span style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>Field Name / Nickname</span>
                <input
                  value={editJobDraft.fieldName}
                  onChange={(event) =>
                    setEditJobDraft((current) => current ? { ...current, fieldName: event.target.value } : current)
                  }
                  placeholder="Shop, Smith reno, lake cabin, etc."
                  style={{ fontSize: "16px" }}
                />
              </label>

              <label style={{ display: "grid", gap: "6px" }}>
                <span>Site address</span>
                <AddressSearch value={editJobDraft.address} onChange={(address) => setEditJobDraft(current => current ? {...current,address} : current)} disabled={updateJob.isPending} style={{fontSize:16,minHeight:44}} />
                <small>Include the unit number if needed. Changing the address requires recalculating mileage.</small>
              </label>

              <label style={{ display: "grid", gap: "6px" }}>
                <span style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>Customer / Contact</span>
                <select
                  value={editJobDraft.contactId}
                  onChange={(event) => setEditJobDraft((current) => current ? { ...current, contactId: event.target.value } : current)}
                  style={{ minHeight: "44px", borderRadius: "12px", padding: "10px 12px", fontSize: "16px" }}
                >
                  {contacts.map((contact) => (
                    <option key={contact.id} value={contact.id}>
                      {contact.label}
                    </option>
                  ))}
                </select>
              </label>

              <label style={{ display: "grid", gap: "6px" }}>
                <span style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>Job Type</span>
                {isAddingEditJobType ? (
                  <div style={{ display: "flex", gap: "6px" }}>
                    <input
                      autoFocus
                      value={newEditJobTypeName}
                      onChange={(event) => setNewEditJobTypeName(event.target.value)}
                      placeholder="Genny Install, Panel Upgrade..."
                      style={{ fontSize: "16px" }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          void handleConfirmNewEditJobType();
                        }
                      }}
                    />
                    <Button variant="secondary" onClick={() => void handleConfirmNewEditJobType()} disabled={!newEditJobTypeName.trim()}>
                      Add
                    </Button>
                    <Button variant="secondary" onClick={() => setIsAddingEditJobType(false)}>
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <select
                    value={editJobDraft.jobTypeId}
                    onChange={(event) => handleEditJobTypeSelectChange(event.target.value)}
                    style={{ minHeight: "44px", borderRadius: "12px", padding: "10px 12px", fontSize: "16px" }}
                  >
                    <option value="">None</option>
                    {(jobWorkspace?.jobTypeOptions ?? []).map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.name}
                      </option>
                    ))}
                    <option value={ADD_NEW_JOB_TYPE_VALUE}>+ Add new job type...</option>
                  </select>
                )}
              </label>

              <label style={{ display: "flex", gap: "10px", alignItems: "flex-start", border: "1px solid #d9dfeb", borderRadius: "12px", padding: "10px 12px" }}>
                <input
                  type="checkbox"
                  checked={editJobDraft.isInternalOverhead}
                  onChange={(event) => setEditJobDraft((current) => current ? { ...current, isInternalOverhead: event.target.checked } : current)}
                />
                <span>
                  <strong style={{ display: "block" }}>Internal / overhead cost centre</strong>
                  <small style={{ color: "var(--color-text-soft)" }}>Pinned in office Workbench and excluded from customer-job performance.</small>
                </span>
              </label>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "12px" }}>
                <label style={{ display: "grid", gap: "6px" }}>
                  <span style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>Estimated Hours</span>
                  <input
                    value={editJobDraft.estimatedHours}
                    onChange={(event) => setEditJobDraft((current) => current ? { ...current, estimatedHours: event.target.value } : current)}
                    inputMode="decimal"
                    placeholder="Not set"
                    style={{ fontSize: "16px" }}
                  />
                </label>
                <label style={{ display: "grid", gap: "6px" }}>
                  <span style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>Status</span>
                  <select
                    value={editJobDraft.status}
                    onChange={(event) =>
                      setEditJobDraft((current) =>
                        current
                          ? {
                              ...current,
                              status: event.target.value as JobStatus,
                              waitingReason:
                                event.target.value === "waiting"
                                  ? current.waitingReason || "other"
                                  : "",
                            }
                          : current,
                      )
                    }
                    style={{ minHeight: "44px", borderRadius: "12px", padding: "10px 12px", fontSize: "16px" }}
                  >
                    {getSelectableJobStatuses(selectedJob.job.status).map((status) => (
                      <option key={status} value={status}>
                        {getJobStatusLabel(status)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {editJobDraft.status === "waiting" ? (
                <label style={{ display: "grid", gap: "6px" }}>
                  <span style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>Waiting Reason</span>
                  <select
                    value={editJobDraft.waitingReason}
                    onChange={(event) => setEditJobDraft((current) => current ? { ...current, waitingReason: event.target.value } : current)}
                    style={{ minHeight: "44px", borderRadius: "12px", padding: "10px 12px", fontSize: "16px" }}
                  >
                    {JOB_WAITING_REASONS.map((reason) => (
                      <option key={reason} value={reason}>
                        {getWorkbenchWaitingReasonLabel(reason)}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}

              <label style={{ display: "grid", gap: "6px" }}>
                <span style={{ color: "var(--color-text-soft)", fontSize: "13px" }}>Description / Scope</span>
                <textarea
                  value={editJobDraft.description}
                  onChange={(event) => setEditJobDraft((current) => current ? { ...current, description: event.target.value } : current)}
                  rows={4}
                  style={{ width: "100%", resize: "vertical", fontSize: "16px" }}
                />
              </label>
            </div>

            <section style={{ ...cardStyle("#fafcff"), padding: "14px" }}>
              <div style={sectionHeadingRow()}>
                <div>
                  <strong>Assigned Crew</strong>
                  <div style={{ color: "var(--color-text-soft)", fontSize: "13px", marginTop: "4px" }}>
                    Manage who is currently assigned to this job.
                  </div>
                </div>
                {canManageAssignments ? (
                  <Button variant="secondary" onClick={() => setShowAssignPeople(true)}>
                    + Add Person
                  </Button>
                ) : null}
              </div>
              <div style={{ marginTop: "12px" }}>
                <AssignmentChipList
                  assignments={selectedJob.assignments}
                  getUserLabel={(userId) => assignableUsers.find((user) => user.id === userId)?.label ?? "Unknown user"}
                  canManage={canManageAssignments}
                  isRemoving={removeJobAssignment.isPending}
                  onRemove={(assignmentId, userLabel) => void handleRemoveAssignment(assignmentId, userLabel)}
                  emptyLabel="Nobody assigned yet."
                />
              </div>
            </section>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", flexWrap: "wrap" }}>
              <Button variant="secondary" onClick={() => setShowEditJob(false)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                onClick={() => void handleSaveJobEdits()}
                loading={updateJob.isPending || updateJobStatus.isPending}
              >
                Save Changes
              </Button>
            </div>

            {canArchiveJobs ? (
              <section
                style={{
                  borderTop: "1px solid #e7d2d6",
                  paddingTop: "14px",
                  display: "grid",
                  gap: "10px",
                }}
              >
                <div>
                  <strong style={{ color: "#7a2430" }}>Danger Zone</strong>
                  <p style={{ margin: "4px 0 0", color: "var(--color-text-soft)" }}>
                    Archiving hides this job from the active jobs list without changing old records.
                  </p>
                </div>
                <div>
                  <Button
                    variant="danger"
                    onClick={() => void handleArchiveJob(selectedJob.job.id, selectedJob.job.title)}
                    loading={archiveJob.isPending}
                  >
                    Archive Job
                  </Button>
                </div>
              </section>
            ) : null}
          </>
        ) : null}
      </Modal>
    </div>
  ) : null;

  return (
    <main style={pageStyle()}>
      <style>{`
        @keyframes workbench-skeleton-pulse {
          0% { background-position: 100% 50%; }
          100% { background-position: 0 50%; }
        }
        @keyframes workbench-spin {
          to { transform: rotate(360deg); }
        }
      `}</style>
      {selectedJob ? (
        <input
          ref={attachmentInputRef}
          type="file"
          multiple
          style={{ display: "none" }}
          onChange={async (event) => {
            await handleAttachmentSelection(event.target.files);
            event.target.value = "";
          }}
        />
      ) : null}
      {!selectedJob ? jobsListScreen : jobScreen === "attachments" ? attachmentsScreen : jobScreen === "actuals" ? actualsScreen : mainJobScreen}
      {showInvoiceGenerator && selectedJob ? (
        <InvoiceGenerationPanel
          invoiceNumberOverride={invoiceNumberOverride}
          onInvoiceNumberChange={setInvoiceNumberOverride}
          preview={visibleInvoicePreview}
          draftLines={invoiceDraftLines}
          draftValidation={invoiceDraftValidation}
          selectedSource={invoiceSource}
          canUseQuoteSource={canUseQuoteInvoiceSource}
          isPreviewPending={previewInvoice.isPending || loadActualsInvoiceBase.isPending}
          isSavePending={saveInvoice.isPending}
          onSelectSource={(source) => {
            setInvoiceSource(source);
            setInvoiceQuotePreview(null);
            setInvoiceNumberOverride(null);
            setInvoiceActualsBase(null);
            if (source === "actuals") {
              void loadActualsInvoiceBase.mutate({
                jobId: selectedJob.job.id,
              });
            }
          }}
          onGeneratePreview={() =>
            void (
              invoiceSource === "actuals"
                ? loadActualsInvoiceBase.mutate({
                    jobId: selectedJob.job.id,
                    actualControls: invoiceActualsControls,
                  })
                : previewInvoice.mutate({
                    jobId: selectedJob.job.id,
                    source: invoiceSource,
                  })
            )
          }
          onSave={() => {
            if (!visibleInvoicePreview || invoiceDraftValidation.length > 0) {
              return;
            }
            void saveInvoice.mutate({ preview: visibleInvoicePreview, number: invoiceNumberOverride });
          }}
          onDraftLineChange={updateInvoiceDraftLine}
          onDraftLineTotalChange={updateInvoiceDraftLineTotal}
          onAddManualLine={addManualInvoiceDraftLine}
          onRemoveLine={removeInvoiceDraftLine}
          onMoveLine={moveInvoiceDraftLine}
          actualInvoiceControls={invoiceActualsControls}
          actualPartOptions={actualPartOptions}
          onActualInvoiceControlsChange={(controls) => {
            if (controls.invoicePartNames !== invoiceActualsControls.invoicePartNames &&
                JSON.stringify(invoiceDraftLines) !== JSON.stringify(createEditableInvoiceDraftLines(currentInvoicePreview)) &&
                !window.confirm("Changing parts will rebuild the invoice lines and discard draft line edits. Continue?")) {
              return;
            }
            setInvoiceActualsControls(controls);
          }}
          previewOptions={invoicePreviewOptions}
          onPreviewOptionsChange={setInvoicePreviewOptions}
          onClose={() => {
            setShowInvoiceGenerator(false);
            setInvoiceQuotePreview(null);
            setInvoiceNumberOverride(null);
            setInvoiceActualsBase(null);
            setInvoiceDraftLines([]);
          }}
        />
      ) : null}
      {selectedJob ? (
        <SavedInvoicePreviewPanel
          invoice={selectedSavedInvoice}
          customerName={jobWorkspace?.contactName ?? selectedJob.contactName}
          jobReference={`${selectedJob.job.number} · ${selectedJob.job.title}`}
          canDelete={canGenerateInvoices}
          key={selectedSavedInvoice?.id ?? "closed"}
          canEditNumber={canGenerateInvoices}
          isUpdatingNumber={updateSavedInvoiceNumber.isPending}
          onUpdateNumber={async (invoice, number) => {
            await updateSavedInvoiceNumber.mutateAsync({ invoice, number });
          }}
          isDeleting={deleteInvoice.isPending}
          onDelete={(invoice) => {
            void (async () => {
              const confirmed = await confirm({
                title: "Delete invoice?",
                description: `Delete invoice ${invoice.number}? This removes the saved invoice snapshot from this job.`,
                confirmLabel: "Delete",
                tone: "danger",
              });
              if (!confirmed) {
                return;
              }
              void deleteInvoice.mutate(invoice.id);
            })();
          }}
          onClose={() => setSelectedSavedInvoice(null)}
        />
      ) : null}
    </main>
  );
}
