import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { RecordedTime } from "@/features/field/components/RecordedTime";
import { canEditWorkbenchTimeEntry } from "@/services/permissions/workbench-permissions";

const user: any = { id: "worker", role: "field" };
const entries = Array.from({length: 5}, (_, i) => ({
  id: String(i), jobId: "job", userId: i === 0 ? "worker" : "other", status: "pending",
  workDate: "2026-12-0" + (i+1), hours: 2, sectionName: "Shop", description: "Lights",
})) as any[];
function setup(save = vi.fn().mockResolvedValue(undefined)) {
  render(<RecordedTime entries={entries} worker={entry => entry.userId} parts={["General","Shop"]}
    canEdit={entry => canEditWorkbenchTimeEntry(user,entry,[])} save={save}/>);
  expect(screen.queryByText("Edit")).toBeNull();
  fireEvent.click(screen.getByText("Show all entries"));
  fireEvent.click(screen.getByText("Edit"));
  return save;
}
it("corrects the calendar date of an older entry without changing hours, part or notes", async () => {
  const save = setup();
  fireEvent.change(screen.getByLabelText("Work date"), {target:{value:"2026-11-30"}});
  fireEvent.click(screen.getByText("Save changes"));
  await waitFor(()=>expect(screen.queryByLabelText("Work date")).toBeNull());
  expect(save).toHaveBeenCalledWith({entryId:"0",workDate:"2026-11-30",hours:2,sectionName:"Shop",description:"Lights"});
});
it("rejects empty dates and invalid hours and keeps the correction after a failed save", async () => {
  const save=setup(vi.fn().mockRejectedValue(new Error("Permission changed")));
  const change=(label:string,value:string)=>fireEvent.change(screen.getByLabelText(label),{target:{value}});
  change("Work date","");
  expect((screen.getByText("Save changes") as HTMLButtonElement).disabled).toBe(true);
  change("Work date","2026-12-02");
  change("Hours","25");
  expect((screen.getByText("Save changes") as HTMLButtonElement).disabled).toBe(true);
  change("Hours",".5"); change("Notes","Panel"); change("Job part","General");
  fireEvent.click(screen.getByText("Save changes"));
  await screen.findByText("Permission changed");
  expect(save).toHaveBeenCalledWith({entryId:"0",workDate:"2026-12-02",hours:0.5,sectionName:null,description:"Panel"});
  expect((screen.getByLabelText("Hours") as HTMLInputElement).value).toBe(".5");
  fireEvent.click(screen.getByText("Cancel"));
  expect(save).toHaveBeenCalledTimes(1);
});
