import { useState } from "react";
import type { TimeEntry } from "@/domain/time-entries/types";
import { parseTimeEntryHoursInput } from "@/domain/time-entries/draft";
import { formatHours } from "./field-mode-shared";
import { actionButtonStyle, fieldColors, inputStyle, softCardStyle } from "./field-job-theme";

type Correction = Pick<TimeEntry, "workDate" | "hours" | "description" | "sectionName"> & { entryId: TimeEntry["id"] };
interface Props {
  entries: TimeEntry[];
  parts: string[];
  worker: (entry: TimeEntry) => string;
  canEdit: (entry: TimeEntry) => boolean;
  save: (input: Correction) => Promise<unknown>;
}

export function RecordedTime({ entries, parts, worker, canEdit, save }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState<{ entry: TimeEntry; date: string; hours: string; note: string; part: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  if (!entries.length) return null;
  const hours = draft && draft.hours === String(draft.entry.hours) ? draft.entry.hours : parseTimeEntryHoursInput(draft?.hours ?? "");
  const sorted = [...entries].sort((a, b) => b.workDate.localeCompare(a.workDate));
  const visible = expanded ? sorted : sorted.slice(0, 4);
  const editing = draft && sorted.find(entry => entry.id === draft.entry.id);
  if (editing && !visible.includes(editing)) visible.push(editing);

  async function submit() {
    if (!draft || !draft.date || hours === null || busy || !editing || !canEdit(editing)) return;
    setBusy(true);
    setError("");
    try {
      await save({
        entryId: editing.id, workDate: draft.date, hours,
        description: draft.note === (editing.description ?? "") ? editing.description : draft.note.trim() || null,
        sectionName: draft.part === (editing.sectionName ?? "General") ? editing.sectionName : draft.part === "General" ? null : draft.part,
      });
      setNotice((navigator.onLine ? "Updated" : "Saved on device") + " · " + draft.date + " · " + formatHours(hours));
      setDraft(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update this entry. Try again.");
    } finally { setBusy(false); }
  }

  return <>
    <strong>Recorded time ({entries.length})</strong>
    {notice && <span role="status">{notice}</span>}
    {visible.map(entry => {
      const allowed = canEdit(entry);
      return <div key={entry.id} style={{ ...softCardStyle(), padding: 12, display: "grid", gap: 8, overflowWrap: "anywhere" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <div>
            <strong>{formatHours(entry.hours)} · <time dateTime={entry.workDate}>{entry.workDate}</time></strong>
            <div style={{ color: fieldColors.whiteSoft, fontSize: 13 }}>{worker(entry)} · {entry.sectionName || "General"} · {entry.status}</div>
          </div>
          {allowed && draft?.entry.id !== entry.id && <button type="button" disabled={!!draft}
            style={{ ...actionButtonStyle("secondary"), width: "auto" }}
            onClick={() => {
              setNotice(""); setError("");
              setDraft({ entry, date: entry.workDate, hours: String(entry.hours), note: entry.description ?? "", part: entry.sectionName || "General" });
            }}>Edit</button>}
        </div>
        {draft?.entry.id === entry.id && allowed ?
          <form style={{ display: "grid", gap: 10 }} onSubmit={event => { event.preventDefault(); void submit(); }}>
            <label>Work date<input required type="date" style={inputStyle()} value={draft.date} disabled={busy}
              onChange={event => setDraft({ ...draft, date: event.target.value })} /></label>
            <label>Hours<input inputMode="decimal" style={inputStyle()} value={draft.hours} disabled={busy} aria-invalid={hours === null}
              onChange={event => setDraft({ ...draft, hours: event.target.value })} /></label>
            {hours === null && <span role="alert">Enter 0.05 to 24 hours, for example .5 or 2.25.</span>}
            <label>Job part<select style={inputStyle()} value={draft.part} disabled={busy}
              onChange={event => setDraft({ ...draft, part: event.target.value })}>
              {parts.map(part => <option key={part}>{part}</option>)}
            </select></label>
            <label>Notes<textarea style={inputStyle()} value={draft.note} disabled={busy}
              onChange={event => setDraft({ ...draft, note: event.target.value })} /></label>
            {error && <span role="alert" style={{ color: fieldColors.danger }}>{error}</span>}
            <div style={{ display: "flex", gap: 8 }}>
              <button type="submit" style={actionButtonStyle()} disabled={busy || !draft.date || hours === null}>{busy ? "Saving…" : "Save changes"}</button>
              <button type="button" style={actionButtonStyle("secondary")} disabled={busy} onClick={() => setDraft(null)}>Cancel</button>
            </div>
          </form> : entry.description && <span>{entry.description}</span>}
      </div>;
    })}
    {entries.length > 4 && <button type="button" style={actionButtonStyle("secondary")} disabled={!!draft}
      onClick={() => setExpanded(!expanded)}>{expanded ? "Show recent only" : "Show all entries"}</button>}
  </>;
}
