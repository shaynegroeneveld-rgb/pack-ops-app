import { RecordedTime } from "./RecordedTime";
import { canEditWorkbenchTimeEntry } from "@/services/permissions/workbench-permissions";
import { JOB_STATUSES, type JobStatus } from "@/domain/enums";
import { canUpdateWorkbenchJobStatus } from "@/services/permissions/workbench-permissions";
import "./field-job.css";
import { actionButtonStyle, fieldColors, infoLabelStyle, inputStyle, shellCardStyle, softCardStyle, toggleButtonStyle } from "./field-job-theme";
import { JobTaskBoard } from "@/features/jobs/components/JobTaskBoard";
import { collectJobParts, jobTasks, readTaskContext } from "@/services/jobs/job-organization";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import { useAuthContext } from "@/app/contexts/auth-context";
import { APP_ROUTES } from "@/app/router/routes";
import { useUiStore } from "@/app/store/ui-store";
import type { JobMaterialView } from "@/domain/jobs/types";
import type { CatalogItem } from "@/domain/materials/types";
import {
  deriveTimeEntryDraftDateValue,
  deriveTimeEntryDraftHours,
  formatTimeEntryHoursInput,
  isTimeEntryDraftRunning,
  parseTimeEntryHoursInput,
  updateManualTimeEntryDraftDate,
  updateManualTimeEntryDraftHours,
  validateTimeEntryDraft,
} from "@/domain/time-entries/draft";
import { MaterialSearchSelect } from "@/features/materials/components/MaterialSearchSelect";
import { useWorkbenchSlice } from "@/features/workbench/hooks/use-workbench-slice";

import {
  formatElapsed,
  formatHours,
  formatMoney,
  storeRecentJobId,
} from "./field-mode-shared";
import { FieldMaterialsUsedPanel } from "./FieldMaterialsUsedPanel";

type JobAccordionKey = "info" | "timer" | "notes" | "attachments" | "materials";

const ADD_NEW_TIME_PART_VALUE = "__add_new_part__";

interface FieldJobPageProps {
  jobId: string;
}

export function FieldJobPage({ jobId }: FieldJobPageProps) {
  const { currentUser } = useAuthContext();
  return currentUser ? <AuthenticatedFieldJobPage key={jobId} jobId={jobId} currentUser={currentUser} /> : null;
}

function AuthenticatedFieldJobPage({jobId, currentUser}: FieldJobPageProps & {currentUser: NonNullable<ReturnType<typeof useAuthContext>["currentUser"]>}) {
  const setActiveRoute = useUiStore((state) => state.setActiveRoute);
  const [jobAccordions, setJobAccordions] = useState<Record<JobAccordionKey, boolean>>({
    info: false,
    timer: true,
    notes: false,
    attachments: false,
    materials: true,
  });
  const [noteDraft, setNoteDraft] = useState("");
  const [neededMaterialDraft, setNeededMaterialDraft] = useState({
    materialId: "",
    quantity: "1",
    note: "",
  });
  const [clockNowMs, setClockNowMs] = useState(() => Date.now());
  const [manualHoursInput, setManualHoursInput] = useState("");
  const [isAddingTimePart, setIsAddingTimePart] = useState(false);
  const [newTimePartName, setNewTimePartName] = useState("");
  const [newJobPartName, setNewJobPartName] = useState("");
  const hoursFocused=useRef(false);
  const noteInputRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const workbench = useWorkbenchSlice(currentUser, {
    selectedJobId: jobId,
    activeTab: "actuals",
  });

  const jobCards = workbench.jobsQuery.data ?? [];
  const selectedJobCard = jobCards.find((card) => String(card.job.id) === String(jobId)) ?? null;
  const isJobLookupLoading = workbench.jobsQuery.isPending || (workbench.jobsQuery.isFetching && !selectedJobCard);
  const jobWorkspace = workbench.jobWorkspaceQuery.data ?? null;
  const assignableUsers = workbench.assignableUsersQuery.data ?? [];
  const userNamesById = useMemo(() => new Map(assignableUsers.map((user) => [user.id, user.label])), [assignableUsers]);

  const runningDraft = workbench.activeRunningTimerDraft;
  const elapsed = runningDraft?.startedAt ? formatElapsed(runningDraft.startedAt, clockNowMs) : null;
  const selectedJobType = (jobWorkspace?.jobTypeOptions ?? []).find(
    (option) => option.id === selectedJobCard?.job.jobTypeId,
  );
  const selectedNeededMaterials = jobWorkspace?.neededMaterials ?? [];
  const selectedUsedMaterials = jobWorkspace?.usedMaterials ?? [];
  const selectedTimeEntries = jobWorkspace?.timeEntries ?? [];
  const jobParts = collectJobParts(workbench.actualPartOptions.map(sectionName=>({sectionName})),selectedUsedMaterials, selectedNeededMaterials, selectedTimeEntries,
    jobWorkspace?.estimatedMaterials ?? [], jobTasks(selectedJobCard?.actionItems ?? [], jobId).map(task => ({sectionName: readTaskContext(task.description).part})));
  const selectedFieldDraft = workbench.timeEntryDraft?.jobId === selectedJobCard?.job.id ? workbench.timeEntryDraft : null;
  const manualOrStoppedDraft =
    selectedFieldDraft && (!isTimeEntryDraftRunning(selectedFieldDraft) || selectedFieldDraft.source === "manual")
      ? selectedFieldDraft
      : null;

  function handleTimePartSelectChange(value: string) {
    if (value === ADD_NEW_TIME_PART_VALUE) {
      setIsAddingTimePart(true);
      setNewTimePartName("");
      return;
    }
    workbench.updateTimeEntryDraft({ sectionName: value === "General" ? null : value });
  }

  function handleConfirmNewTimePart() {
    const normalized = workbench.addActualPart(newTimePartName);
    if (!normalized) {
      return;
    }
    workbench.updateTimeEntryDraft({ sectionName: normalized });
    setIsAddingTimePart(false);
    setNewTimePartName("");
  }

  const crewNames = selectedJobCard
    ? selectedJobCard.assignments.map((assignment) => userNamesById.get(assignment.userId) ?? "Crew")
    : [];
  const timerWorkerOptions = useMemo(() => {
    const options = selectedJobCard
      ? selectedJobCard.assignments.map((assignment) => ({
          id: String(assignment.userId),
          label: userNamesById.get(assignment.userId) ?? "Crew",
        }))
      : [];

    const currentUserOption = {
      id: String(currentUser.user.id),
      label: currentUser.user.fullName,
    };

    return options.some((option) => option.id === currentUserOption.id) ? options : [currentUserOption, ...options];
  }, [currentUser.user.fullName, currentUser.user.id, selectedJobCard, userNamesById]);

  const catalogItems = useMemo<CatalogItem[]>(
    () =>
      (jobWorkspace?.materialCatalogOptions ?? []).map((item) => ({
        id: item.id,
        orgId: currentUser.user.orgId,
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
      })),
    [currentUser.user.orgId, jobWorkspace?.materialCatalogOptions],
  );

  useEffect(() => {
    storeRecentJobId(jobId);
  }, [jobId]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      setClockNowMs(Date.now());
    }, 1000);

    return () => window.clearInterval(intervalId);
  }, []);

  useEffect(() => {
    if (!manualOrStoppedDraft) {
      setManualHoursInput("");
      return;
    }

    if (hoursFocused.current) return;
    setManualHoursInput(formatTimeEntryHoursInput(deriveTimeEntryDraftHours(manualOrStoppedDraft)));
  }, [manualOrStoppedDraft?.jobId,manualOrStoppedDraft?.startedAt,manualOrStoppedDraft?.endedAt]);

  function toggleJobAccordion(key: JobAccordionKey) {
    setJobAccordions((current) => ({ ...current, [key]: !current[key] }));
  }

  function renderSectionCard(key: JobAccordionKey, title: string, children: ReactNode) {
    const isOpen = jobAccordions[key];
    return (
      <div className={`field-job-section field-job-section--${key}`} style={{ display: "grid", gap: "8px" }}>
        <button type="button" aria-expanded={isOpen} aria-controls={`field-section-${key}`} onClick={() => toggleJobAccordion(key)} style={toggleButtonStyle(isOpen)}>
          <span style={{ display: "flex", gap: "12px", alignItems: "center" }}>
            <span style={{ fontSize: "20px" }}>
              {key === "info" ? "ℹ️" : key === "timer" ? "⏱️" : key === "notes" ? "📝" : key === "attachments" ? "📎" : "📦"}
            </span>
            <span>{title}</span>
          </span>
          <span style={{ color: fieldColors.goldBright, fontSize: "18px" }}>{isOpen ? "▾" : "▸"}</span>
        </button>
        <div id={`field-section-${key}`} hidden={!isOpen} style={{ ...softCardStyle(), padding: "14px" }}>{children}</div>
      </div>
    );
  }

  const parsedManualHours =
    manualOrStoppedDraft && manualHoursInput.trim().length > 0 ? parseTimeEntryHoursInput(manualHoursInput) : null;
  const manualHoursInvalid = Boolean(manualOrStoppedDraft && parsedManualHours === null);

  async function handleAddNeededMaterial() {
    if (!selectedJobCard || !neededMaterialDraft.materialId) {
      return;
    }
    const quantity = Number(neededMaterialDraft.quantity || 0);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      return;
    }

    const item = catalogItems.find((entry) => entry.id === neededMaterialDraft.materialId);
    await workbench.createJobMaterial.mutateAsync({
      jobId: selectedJobCard.job.id,
      catalogItemId: neededMaterialDraft.materialId,
      kind: "needed",
      quantity,
      note: neededMaterialDraft.note.trim() || null,
      displayName: item?.name ?? null,
      skuSnapshot: item?.sku ?? null,
      unitSnapshot: item?.unit ?? null,
      unitCost: item?.costPrice ?? null,
      unitSell: item?.unitPrice ?? null,
      markupPercent: null,
    });
    setNeededMaterialDraft({ materialId: "", quantity: "1", note: "" });
  }

  async function handleAddNote() {
    if (!selectedJobCard || !noteDraft.trim()) {
      return;
    }
    await workbench.addJobNote.mutateAsync({
      jobId: selectedJobCard.job.id,
      body: noteDraft.trim(),
    });
    setNoteDraft("");
  }

  async function handleUploadAttachment(file: File | null) {
    if (!selectedJobCard || !file) {
      return;
    }
    await workbench.uploadJobAttachment.mutateAsync({
      jobId: selectedJobCard.job.id,
      file,
    });
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  function toDateTimeLocalValue(value: string): string {
    const date = new Date(value);
    const offsetDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return offsetDate.toISOString().slice(0, 16);
  }

  function fromDateTimeLocalValue(value: string): string {
    return new Date(value).toISOString();
  }

  if (isJobLookupLoading) {
    return (
      <div
        className="field-job-page"
      data-theme="field"
        style={{
          minHeight: "100vh",
          width: "100%",
          maxWidth: "100vw",
          boxSizing: "border-box",
          background: `linear-gradient(180deg, ${fieldColors.backgroundTop} 0%, ${fieldColors.backgroundMid} 48%, ${fieldColors.backgroundBottom} 100%)`,
          color: fieldColors.white,
          padding: "12px",
        }}
      >
        <div style={{ width: "min(100%, 760px)", maxWidth: "calc(100vw - 24px)", boxSizing: "border-box", margin: "0 auto", display: "grid", gap: "16px", minWidth: 0 }}>
          <button type="button" style={{ ...actionButtonStyle("secondary"), width: "auto", maxWidth: "100%", boxSizing: "border-box" }} onClick={() => setActiveRoute(APP_ROUTES.field)}>
            ← Jobs
          </button>
          <div style={{ ...shellCardStyle(), padding: "18px", display: "grid", gap: "8px" }}>
            <strong style={{ fontSize: "22px", color: fieldColors.white }}>Loading job…</strong>
            <span style={{ color: fieldColors.whiteSoft }}>Pulling the current job workspace into Field Mode.</span>
          </div>
        </div>
      </div>
    );
  }

  if (!selectedJobCard) {
    return (
      <div
        className="field-job-page"
      data-theme="field"
        style={{
          minHeight: "100vh",
          width: "100%",
          maxWidth: "100vw",
          boxSizing: "border-box",
          background: `linear-gradient(180deg, ${fieldColors.backgroundTop} 0%, ${fieldColors.backgroundMid} 48%, ${fieldColors.backgroundBottom} 100%)`,
          color: fieldColors.white,
          padding: "12px",
        }}
      >
        <div style={{ width: "min(100%, 760px)", maxWidth: "calc(100vw - 24px)", boxSizing: "border-box", margin: "0 auto", display: "grid", gap: "16px", minWidth: 0 }}>
          <button type="button" style={{ ...actionButtonStyle("secondary"), width: "auto", maxWidth: "100%", boxSizing: "border-box" }} onClick={() => setActiveRoute(APP_ROUTES.field)}>
            ← Jobs
          </button>
          <div style={{ ...shellCardStyle(), padding: "18px", display: "grid", gap: "8px" }}>
            <strong style={{ fontSize: "22px", color: fieldColors.white }}>{workbench.jobsQuery.isError ? "Could not load jobs" : "Job not available"}</strong>
            <span style={{ color: fieldColors.whiteSoft }}>Check your connection or ask the office to check your job assignment.</span>
            <button type="button" style={actionButtonStyle()} onClick={() => void workbench.jobsQuery.refetch()} disabled={workbench.jobsQuery.isFetching}>Try again</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="field-job-page"
      data-theme="field"
      style={{
        minHeight: "100vh",
        width: "100%",
        maxWidth: "100vw",
        boxSizing: "border-box",
        background: `linear-gradient(180deg, ${fieldColors.backgroundTop} 0%, ${fieldColors.backgroundMid} 48%, ${fieldColors.backgroundBottom} 100%)`,
        color: fieldColors.white,
        padding: "10px 12px 32px",
        overflowX: "hidden",
      }}
    >
      <div style={{ width: "min(100%, 760px)", maxWidth: "calc(100vw - 24px)", boxSizing: "border-box", margin: "0 auto", display: "grid", gap: "14px", minWidth: 0 }}>
        <div className="field-job-brand"><img src="/pack-electric-brand.jpeg" alt="Pack Electric" /></div>
        <header style={{ ...shellCardStyle(), padding: "16px", display: "grid", gap: "10px", minWidth: 0 }}>
          <button
            type="button"
            style={{ ...actionButtonStyle("secondary"), width: "auto", justifySelf: "start", minWidth: "min(120px, 100%)", maxWidth: "100%", boxSizing: "border-box" }}
            onClick={() => setActiveRoute(APP_ROUTES.field)}
          >
            ← Jobs
          </button>
          <div style={{ display: "grid", gap: "6px" }}>
            <span className="field-job-number">{selectedJobCard.job.number} · {selectedJobCard.job.status.replaceAll("_", " ")}</span>
            <strong style={{ fontSize: "26px", lineHeight: 1.08, color: fieldColors.white, overflowWrap: "anywhere" }}>
              {selectedJobCard.job.title}
            </strong>
            {selectedJobCard.job.fieldName ? (
              <span style={{ color: fieldColors.goldBright, fontWeight: 800, fontSize: "14px", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                {selectedJobCard.job.fieldName}
              </span>
            ) : null}
            <span style={{ color: fieldColors.whiteSoft, overflowWrap: "anywhere" }}>
              {selectedJobCard.contactName ?? "No customer linked"}
            </span>
          </div>
          <label style={{display:"grid",gap:6}}><span style={infoLabelStyle()}>Job status</span>
            <select aria-label="Job status" value={selectedJobCard.job.status} style={inputStyle()}
              disabled={workbench.updateJobStatus.isPending||!canUpdateWorkbenchJobStatus(currentUser.user,selectedJobCard.job,selectedJobCard.assignments)}
              onChange={event=>void workbench.updateJobStatus.mutateAsync({jobId:selectedJobCard.job.id,status:event.target.value as JobStatus,waitingReason:event.target.value==='waiting'?(selectedJobCard.job.waitingReason??'other'):null}).catch(()=>undefined)}>
              {JOB_STATUSES.map(status=><option key={status} value={status}>{status==='scheduled'?'New / scheduled':status.replaceAll('_',' ').replace(/^./,c=>c.toUpperCase())}</option>)}
            </select>
          </label>
          {selectedJobType?.notes ? (
            <div
              style={{
                borderRadius: "14px",
                background: fieldColors.cardSoft,
                border: `1px solid ${fieldColors.border}`,
                padding: "12px 14px",
              }}
            >
              <strong style={{ display: "block", color: fieldColors.goldBright, marginBottom: "4px" }}>
                {selectedJobType.name} notes
              </strong>
              <span style={{ color: fieldColors.whiteSoft, whiteSpace: "pre-wrap" }}>{selectedJobType.notes}</span>
            </div>
          ) : null}
          {selectedNeededMaterials.length > 0 ? (
            <div
              style={{
                borderRadius: "14px",
                background: fieldColors.warningBg,
                color: fieldColors.warningText,
                padding: "12px 14px",
                fontWeight: 900,
                fontSize: "15px",
              }}
            >
              Material is needed — don&apos;t forget!
            </div>
          ) : null}
        </header>

        {workbench.feedback ? (
          <div
            style={{
              ...softCardStyle(),
              padding: "12px 14px",
              color:
                workbench.feedback.tone === "error"
                  ? fieldColors.danger
                  : workbench.feedback.tone === "success"
                    ? fieldColors.goldBright
                    : fieldColors.white,
            }}
          >
            {workbench.feedback.text}
          </div>
        ) : null}

        {workbench.jobWorkspaceQuery.isError && <div role="alert" style={{...softCardStyle(),padding:14}}>
          Job details could not be refreshed. Saved information may be out of date.
          <button type="button" style={actionButtonStyle("secondary")} onClick={()=>void workbench.jobWorkspaceQuery.refetch()}>Try again</button>
        </div>}
        <nav className="job-organizer job-organizer--field" aria-label="Quick job actions" style={{display: "flex", gap: 8, flexWrap: "wrap"}}>
          {([['timer','Time'],['materials','Materials'],['notes','Notes'],['attachments','Photos']] as const).map(([key,label]) =>
            <button key={key} type="button" onClick={() => {setJobAccordions(current=>({...current,[key]:true})); requestAnimationFrame(()=>document.getElementById(`field-section-${key}`)?.scrollIntoView({behavior:'smooth',block:'start'}));}}>{label}</button>)}
        </nav>
        {renderSectionCard(
          "timer",
          "Timer",
          <div style={{ display: "grid", gap: "12px" }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "10px" }}>
              <button
                type="button"
                style={actionButtonStyle()}
                disabled={!selectedJobCard.permissions.canCreateTimeEntry}
                onClick={() =>
                  runningDraft?.jobId === selectedJobCard.job.id
                    ? void workbench.stopTimer()
                    : void workbench.startTimer(selectedJobCard.job.id)
                }
              >
                {runningDraft?.jobId === selectedJobCard.job.id ? "Stop Timer" : "Start Timer"}
              </button>
              <button
                type="button"
                style={actionButtonStyle("secondary")}
                disabled={!selectedJobCard.permissions.canCreateTimeEntry}
                onClick={() => workbench.startManualEntry(selectedJobCard.job.id)}
              >
                Add Time
              </button>
            </div>
            {runningDraft?.jobId === selectedJobCard.job.id && elapsed ? (
              <div style={{ ...softCardStyle(), padding: "12px" }}>
                <div style={infoLabelStyle()}>Elapsed</div>
                <div style={{ color: fieldColors.goldBright, fontSize: "24px", fontWeight: 900 }}>{elapsed}</div>
              </div>
            ) : null}
            {manualOrStoppedDraft ? (
              <div style={{ ...softCardStyle(), padding: "12px", display: "grid", gap: "10px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
                  <strong style={{ color: fieldColors.white }}>
                    {manualOrStoppedDraft.source === "manual" ? "Manual Time Entry" : "Finish Time Entry"}
                  </strong>
                  <span style={{ color: fieldColors.goldBright, fontSize: "13px", fontWeight: 800 }}>
                    {deriveTimeEntryDraftHours(manualOrStoppedDraft).toFixed(2)}h
                  </span>
                </div>
                <label style={{ display: "grid", gap: "6px" }}>
                  <span style={infoLabelStyle()}>Worked By</span>
                  <select
                    value={String(manualOrStoppedDraft.userId)}
                    onChange={(event) =>
                      workbench.updateTimeEntryDraft({
                        userId: event.target.value as typeof manualOrStoppedDraft.userId,
                      })
                    }
                    style={inputStyle()}
                  >
                    {timerWorkerOptions.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label style={{ display: "grid", gap: "6px" }}>
                  <span style={infoLabelStyle()}>Part</span>
                  {isAddingTimePart ? (
                    <div style={{ display: "flex", gap: "6px" }}>
                      <input
                        autoFocus
                        value={newTimePartName}
                        onChange={(event) => setNewTimePartName(event.target.value)}
                        placeholder="Service, Rough-in, Finish..."
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            handleConfirmNewTimePart();
                          }
                        }}
                        style={{ ...inputStyle(), flex: 1 }}
                      />
                      <button
                        type="button"
                        style={actionButtonStyle("secondary")}
                        onClick={handleConfirmNewTimePart}
                        disabled={!newTimePartName.trim()}
                      >
                        Add
                      </button>
                      <button
                        type="button"
                        style={actionButtonStyle("secondary")}
                        onClick={() => setIsAddingTimePart(false)}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <select
                      value={manualOrStoppedDraft.sectionName?.trim() || "General"}
                      onChange={(event) => handleTimePartSelectChange(event.target.value)}
                      style={inputStyle()}
                    >
                      {workbench.actualPartOptions.map((partName) => (
                        <option key={partName} value={partName}>
                          {partName}
                        </option>
                      ))}
                      <option value={ADD_NEW_TIME_PART_VALUE}>+ Add new part...</option>
                    </select>
                  )}
                </label>
                <label style={{ display: "grid", gap: "6px" }}>
                  <span style={infoLabelStyle()}>Work Date</span>
                  <input
                    type="date"
                    value={deriveTimeEntryDraftDateValue(manualOrStoppedDraft)}
                    onChange={(event) => {
                      const nextDraft = updateManualTimeEntryDraftDate(manualOrStoppedDraft, event.target.value);
                      workbench.updateTimeEntryDraft({
                        startedAt: nextDraft.startedAt,
                        endedAt: nextDraft.endedAt,
                      });
                    }}
                    style={inputStyle()}
                  />
                </label>
                <label style={{ display: "grid", gap: "6px" }}>
                  <span style={infoLabelStyle()}>Hours</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder=".5 or 1.5"
                    value={manualHoursInput}
                    onFocus={()=>{hoursFocused.current=true;}}
                    aria-invalid={manualHoursInvalid}
                    onChange={(event) => {
                      const nextValue = event.target.value;
                      setManualHoursInput(nextValue);
                      const parsedHours = parseTimeEntryHoursInput(nextValue);
                      if (parsedHours === null) {
                        return;
                      }
                      const nextDraft = updateManualTimeEntryDraftHours(manualOrStoppedDraft, parsedHours);
                      workbench.updateTimeEntryDraft({
                        startedAt: nextDraft.startedAt,
                        endedAt: nextDraft.endedAt,
                      });
                    }}
                    onBlur={() => {
                      hoursFocused.current=false;
                      if (!manualOrStoppedDraft) {
                        return;
                      }
                      const parsedHours = parseTimeEntryHoursInput(manualHoursInput);
                      if (parsedHours === null) {

                        return;
                      }
                      setManualHoursInput(formatTimeEntryHoursInput(parsedHours));
                    }}
                    style={inputStyle()}
                  />
                </label>

                {manualHoursInvalid ? (
                  <div style={{ color: fieldColors.danger, fontSize: "13px" }}>
                    Enter 0.05 to 24 hours, with up to 2 decimals. .5 means 30 minutes.
                  </div>
                ) : null}
                <label style={{ display: "grid", gap: "6px" }}>
                  <span style={infoLabelStyle()}>Note</span>
                  <textarea
                    rows={3}
                    value={manualOrStoppedDraft.description}
                    onChange={(event) => workbench.updateTimeEntryDraft({ description: event.target.value })}
                    style={inputStyle()}
                  />
                </label>
                {manualOrStoppedDraft.source === "timer" ? (
                  <div style={{ display: "grid", gap: "6px" }}>
                    <span style={infoLabelStyle()}>Started At</span>
                    <input
                      type="datetime-local"
                      value={toDateTimeLocalValue(manualOrStoppedDraft.startedAt)}
                      onChange={(event) =>
                        workbench.updateTimeEntryDraft({
                          startedAt: fromDateTimeLocalValue(event.target.value),
                        })
                      }
                      style={inputStyle()}
                    />
                  </div>
                ) : null}
                {validateTimeEntryDraft(manualOrStoppedDraft) ? (
                  <div style={{ color: fieldColors.danger, fontSize: "13px" }}>
                    {validateTimeEntryDraft(manualOrStoppedDraft)}
                  </div>
                ) : null}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "10px" }}>
                  <button
                    type="button"
                    style={actionButtonStyle()}
                    disabled={workbench.isSavingTimeEntryDraft || Boolean(validateTimeEntryDraft(manualOrStoppedDraft)) || manualHoursInvalid}
                    onClick={() => void workbench.saveTimeEntryDraft()}
                  >
                    {workbench.isSavingTimeEntryDraft ? "Saving..." : "Save Time"}
                  </button>
                  <button
                    type="button"
                    style={actionButtonStyle("secondary")}
                    disabled={workbench.isSavingTimeEntryDraft}
                    onClick={() => void workbench.discardTimeEntryDraft()}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : null}
            <RecordedTime entries={selectedTimeEntries} parts={jobParts}
              worker={entry => entry.userId === currentUser.user.id ? "You" : userNamesById.get(entry.userId) ?? "Crew"}
              canEdit={entry => canEditWorkbenchTimeEntry(currentUser.user, entry, selectedJobCard.assignments)}
              save={input => workbench.updateTimeEntry.mutateAsync(input)}
            />
          </div>,
        )}

        {renderSectionCard(
          "materials",
          "Materials",
          <div style={{ display: "grid", gap: "16px" }}>
            <div style={{ ...softCardStyle(), padding: "14px", display: "grid", gap: "10px" }}>
              <FieldMaterialsUsedPanel
                jobId={selectedJobCard.job.id}
                draftScope={`${currentUser.user.orgId}:${currentUser.user.id}`}
                onCounterSaved={() => { void workbench.jobWorkspaceQuery.refetch(); }}
                parts={jobParts}
                plannedMaterialIds={[...selectedNeededMaterials, ...(jobWorkspace?.estimatedMaterials ?? [])].map(row => row.catalogItemId).filter((id): id is NonNullable<typeof id> => Boolean(id))}
                catalogItems={catalogItems}
                assemblies={jobWorkspace?.assemblyOptions ?? []}
                usedMaterials={selectedUsedMaterials}
                onCreateUsedMaterial={(input) => workbench.createJobMaterial.mutateAsync(input)}
                onUpdateUsedMaterial={(input) => workbench.updateJobMaterial.mutateAsync(input)}
                onDeleteUsedMaterial={(jobMaterialId) => workbench.deleteJobMaterial.mutateAsync(jobMaterialId)}
              />
            </div>
            {selectedNeededMaterials.length > 0 ? (
              <div
                style={{
                  borderRadius: "14px",
                  background: fieldColors.warningBg,
                  color: fieldColors.warningText,
                  padding: "12px 14px",
                  fontWeight: 900,
                  fontSize: "15px",
                }}
              >
                Material is needed — don&apos;t forget!
              </div>
            ) : null}

            <div style={{ ...softCardStyle(), padding: "14px", display: "grid", gap: "10px" }}>
              <strong style={{ color: fieldColors.white }}>Materials Needed</strong>
              <label style={{ display: "grid", gap: "6px" }}>
                <span style={infoLabelStyle()}>Search Material</span>
                <MaterialSearchSelect
                  catalogItems={catalogItems}
                  selectedMaterialId={neededMaterialDraft.materialId}
                  isPending={workbench.createJobMaterial.isPending}
                  placeholder="Search materials or nicknames"
                  onSelect={(materialId) => setNeededMaterialDraft((current) => ({ ...current, materialId }))}
                />
              </label>
              <label style={{ display: "grid", gap: "6px" }}>
                <span style={infoLabelStyle()}>Quantity</span>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={neededMaterialDraft.quantity}
                  onChange={(event) => setNeededMaterialDraft((current) => ({ ...current, quantity: event.target.value }))}
                  style={inputStyle()}
                />
              </label>
              <label style={{ display: "grid", gap: "6px" }}>
                <span style={infoLabelStyle()}>Note</span>
                <textarea
                  rows={2}
                  value={neededMaterialDraft.note}
                  onChange={(event) => setNeededMaterialDraft((current) => ({ ...current, note: event.target.value }))}
                  style={inputStyle()}
                />
              </label>
              <div style={{ display: "grid", gap: "10px" }}>
                <button
                  type="button"
                  style={actionButtonStyle()}
                  disabled={!neededMaterialDraft.materialId || workbench.createJobMaterial.isPending}
                  onClick={() => void handleAddNeededMaterial().catch(() => undefined)}
                >
                  Add Material Needed
                </button>
                <button
                  type="button"
                  style={actionButtonStyle("secondary")}
                  disabled={selectedNeededMaterials.length === 0 || workbench.clearNeededMaterials.isPending || workbench.markMaterialPickedUp.isPending}
                  onClick={() => { if (window.confirm("Mark every item on the pickup list as picked up? This clears the list; it does not record materials used.")) workbench.clearNeededMaterials.mutate(selectedJobCard.job.id); }}
                >
                  Mark all picked up
                </button>
              </div>
              {selectedNeededMaterials.length === 0 ? (
                <div style={{ ...softCardStyle(), padding: "12px", color: fieldColors.whiteSoft }}>No needed materials right now.</div>
              ) : (
                selectedNeededMaterials.map((material) => (
                  <div key={material.id} style={{ ...softCardStyle(), padding: "12px" }}>
                    <strong style={{ display: "block", color: fieldColors.white, overflowWrap: "anywhere" }}>
                      {material.displayName ?? material.materialName}
                    </strong>
                    <span style={{ color: fieldColors.goldBright, fontSize: "13px" }}>
                      {material.quantity} {material.unitSnapshot ?? material.materialUnit}
                    </span>
                    <button type="button" style={{ ...actionButtonStyle("secondary"), minHeight: 48, marginTop: 10, width: "100%" }}
                      disabled={workbench.markMaterialPickedUp.isPending || workbench.clearNeededMaterials.isPending}
                      aria-label={`Mark ${material.displayName ?? material.materialName} picked up`}
                      onClick={() => workbench.markMaterialPickedUp.mutate(material.id)}>
                      {workbench.markMaterialPickedUp.isPending && workbench.markMaterialPickedUp.variables === material.id ? "Saving…" : "✓ Picked up"}
                    </button>
                    {material.note ? (
                      <div style={{ color: fieldColors.whiteSoft, fontSize: "12px", marginTop: "4px", overflowWrap: "anywhere" }}>
                        {material.note}
                      </div>
                    ) : null}
                  </div>
                ))
              )}
            </div>


          </div>,
        )}
        <JobTaskBoard key={jobId} field jobId={jobId} items={selectedJobCard.actionItems}
          parts={jobParts} currentUser={currentUser.user} crew={timerWorkerOptions}
          canCreate={selectedJobCard.permissions.canCreateActionItem}
          onCreate={(input) => workbench.createActionItem.mutateAsync({...input, jobId})}
          onComplete={(item) => workbench.resolveActionItem.mutateAsync(item)} />
        <details className="job-organizer job-organizer--field" aria-label="Job parts">
          <summary>Manage job parts</summary>
          <p>Split a bigger job into areas or stages. Small jobs can stay in General.</p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>{jobParts.map(part => <span key={part} style={{ padding: "6px 10px", border: "1px solid currentColor", borderRadius: 8 }}>{part}</span>)}</div>
          <form onSubmit={(event) => { event.preventDefault(); if (workbench.addActualPart(newJobPartName)) setNewJobPartName(""); }} style={{ display: "grid", gap: 10 }}>
            <label style={{ display: "grid", gap: 6 }}>Job part name
              <input value={newJobPartName} onChange={event => setNewJobPartName(event.target.value)} placeholder="e.g. Service, Suite, Garage" style={{ ...inputStyle(), minHeight: 48 }} />
            </label>
            <button type="submit" disabled={!newJobPartName.trim()} style={actionButtonStyle()}>+ Add job part</button>
          </form>
        </details>

        {renderSectionCard(
          "info",
          "Info",
          <div style={{ display: "grid", gap: "12px" }}>
            <div>
              <div style={infoLabelStyle()}>Customer</div>
              <div style={{ color: fieldColors.white, overflowWrap: "anywhere" }}>{selectedJobCard.contactName ?? "No customer linked"}</div>
            </div>
            <div>
              <div style={infoLabelStyle()}>Contact</div>
              <div style={{ color: fieldColors.whiteSoft, overflowWrap: "anywhere" }}>{selectedJobCard.contactSubtitle ?? "No contact details"}</div>
            </div>
            <div>
              <div style={infoLabelStyle()}>Address</div>
              <div style={{ color: fieldColors.whiteSoft, overflowWrap: "anywhere" }}>
                {[
                  selectedJobCard.job.addressLine1,
                  selectedJobCard.job.addressLine2,
                  selectedJobCard.job.city,
                  selectedJobCard.job.region,
                  selectedJobCard.job.postalCode,
                ].filter(Boolean).join(", ") || "No address added"}
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: "10px" }}>
              <div style={{ ...softCardStyle(), padding: "12px", minWidth: 0 }}>
                <div style={infoLabelStyle()}>Assigned Crew</div>
                <div style={{ color: fieldColors.whiteSoft, overflowWrap: "anywhere" }}>{crewNames.join(", ") || "No crew assigned"}</div>
              </div>
              <div style={{ ...softCardStyle(), padding: "12px", minWidth: 0 }}>
                <div style={infoLabelStyle()}>Estimated Hours</div>
                <div style={{ color: fieldColors.white }}>{formatHours(selectedJobCard.job.estimatedHours)}</div>
              </div>
              <div style={{ ...softCardStyle(), padding: "12px", minWidth: 0 }}>
                <div style={infoLabelStyle()}>Actual Cost</div>
                <div style={{ color: fieldColors.white }}>{formatMoney(jobWorkspace?.performance?.totalActualCost ?? null)}</div>
              </div>
            </div>
          </div>,
        )}

        {renderSectionCard(
          "notes",
          "Notes",
          <div style={{ display: "grid", gap: "12px" }}>
            <label style={{ display: "grid", gap: "6px" }}>
              <span style={infoLabelStyle()}>New Note</span>
              <textarea
                ref={noteInputRef}
                rows={3}
                value={noteDraft}
                onChange={(event) => setNoteDraft(event.target.value)}
                style={inputStyle()}
              />
            </label>
            <button type="button" style={actionButtonStyle()} onClick={() => void handleAddNote().catch(() => undefined)} disabled={!noteDraft.trim() || workbench.addJobNote.isPending}>
              Save Note
            </button>
            {(jobWorkspace?.notes ?? []).slice(0, 8).map((note) => (
              <div key={note.id} style={{ ...softCardStyle(), padding: "12px" }}>
                <p style={{ margin: 0, color: fieldColors.white, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                  {note.body}
                </p>
                <div style={{ color: fieldColors.whiteSoft, fontSize: "12px", marginTop: "6px" }}>
                  {new Date(note.createdAt).toLocaleString()}
                </div>
              </div>
            ))}
          </div>,
        )}

        {renderSectionCard(
          "attachments",
          "Attachments",
          <div style={{ display: "grid", gap: "12px" }}>
            <input ref={fileInputRef} type="file" hidden onChange={(event) => void handleUploadAttachment(event.target.files?.[0] ?? null).catch(() => undefined)} />
            <button type="button" style={actionButtonStyle()} onClick={() => fileInputRef.current?.click()}>
              Upload Attachment
            </button>
            {(jobWorkspace?.attachments ?? []).length === 0 ? (
              <div style={{ ...softCardStyle(), padding: "12px", color: fieldColors.whiteSoft }}>No attachments yet.</div>
            ) : (
              (jobWorkspace?.attachments ?? []).map((attachment) => (
                <button
                  key={attachment.id}
                  type="button"
                  onClick={() => void workbench.openAttachment(attachment.storagePath).then((url) => window.open(url, "_blank"))}
                  style={{ ...softCardStyle(), padding: "12px", textAlign: "left", color: fieldColors.white }}
                >
                  <strong style={{ display: "block", overflowWrap: "anywhere" }}>{attachment.fileName}</strong>
                  <span style={{ color: fieldColors.whiteSoft, fontSize: "12px" }}>
                    {new Date(attachment.createdAt).toLocaleString()}
                  </span>
                </button>
              ))
            )}
          </div>,
        )}

      </div>
    </div>
  );
}
