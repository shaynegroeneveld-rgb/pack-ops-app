import {render,screen,fireEvent,waitFor} from "@testing-library/react";
import {it,expect,vi,afterEach} from "vitest";
import {InvoiceChecks,InvoicePdf} from "@/features/materials/components/InvoiceChecks";

const mocks=vi.hoisted(()=>({rpc:vi.fn(), sign:vi.fn()}));
vi.mock("@/data/supabase/client",()=>({getSupabaseClient:()=>({
  rpc:mocks.rpc,storage:{from:()=>({createSignedUrl:mocks.sign})}
})}));
const doc={id:"a",file_name:"Inv.pdf",storage_path:"org/ebh-prices/a.pdf",copies:3,
  received_at:"2026-12-01T10:00:00Z",error:"incomplete_lines",checked_at:null};
afterEach(()=>{vi.resetAllMocks();vi.restoreAllMocks()});

it("checks a group, shows the reason and can return it without calling price actions",async()=>{
  mocks.rpc.mockResolvedValue({error:null});
  const refresh=vi.fn().mockResolvedValue(null);
  const props={refresh,onView:vi.fn()};
  const view=render(<InvoiceChecks {...props} documents={[doc]} checked={false}/>);
  expect(screen.getByText(/3 copies/)).toBeTruthy();
  expect(screen.getByText(/Total Lines/)).toBeTruthy();
  fireEvent.click(screen.getByText("View PDF"));
  expect(props.onView).toHaveBeenCalledWith(doc);
  fireEvent.click(screen.getByText(/Mark checked/));
  await screen.findByText(/moved to Completed/);
  view.rerender(<InvoiceChecks {...props} documents={[{...doc,checked_at:doc.received_at}]} checked/>);
  fireEvent.click(screen.getByText("Return to review"));
  await waitFor(()=>expect(refresh).toHaveBeenCalledTimes(2));
  expect(mocks.rpc.mock.calls).toEqual([
    ["ebh_check_document",{p_id:"a",p_checked:true}],
    ["ebh_check_document",{p_id:"a",p_checked:false}],
  ]);
});
it("keeps a failed check actionable",async()=>{
  mocks.rpc.mockResolvedValue({error:{message:"document_changed"}});
  render(<InvoiceChecks documents={[doc]} checked={false} refresh={vi.fn()} onView={vi.fn()}/>);
  fireEvent.click(screen.getByText(/Mark checked/));
  await screen.findByRole("alert");
  expect((screen.getByText(/Mark checked/) as HTMLButtonElement).disabled).toBe(false);
});
it("loads a private PDF inline, retries failed links and needs no scripted popup",async()=>{
  const popup=vi.spyOn(window,"open");
  HTMLDialogElement.prototype.showModal=function(){ this.open=true; };
  HTMLDialogElement.prototype.close=function(){ this.open=false; };
  mocks.sign.mockResolvedValueOnce({error:{}}).mockResolvedValueOnce({data:{signedUrl:"/test.pdf"}});
  const close=vi.fn();
  render(<InvoicePdf orgId="org" file={{title:doc.file_name,path:doc.storage_path}} close={close}/>);
  await screen.findByRole("alert");
  fireEvent.click(screen.getByText("Reload PDF"));
  expect((await screen.findByTitle("Invoice preview")).getAttribute("src")).toBe("/test.pdf");
  expect(screen.getByText("Open PDF directly").getAttribute("href")).toBe("/test.pdf");
  expect(popup).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Close"));
  expect(close).toHaveBeenCalled();
});
