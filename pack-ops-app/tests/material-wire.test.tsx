import { expect, it } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { compare, type Data } from "@/features/materials/reconcile/compare";
import { wireSummary, type WireLine } from "@/features/materials/reconcile/wire";
import { Report } from "@/features/materials/reconcile/Report";

const day = "2026-06-05", next = "2026-06-06";
const roll: WireLine = {
  sku:"3686112", document:"123", part:1, line:1, date:day,
  qty:3, unit:"RL", metresPerRoll:80, evidenceLine:2, creditFor:null,
};
const credit = {...roll, document:"124", date:next, qty:-1, creditFor:"123"};
const ft = {...roll, sku:"3686292", unit:"FT", qty:20, document:"125",
  metresPerRoll:null, evidenceLine:null};
const sku="NMD90 2C14 WHITE X150 CU";
const data:Data = {
  docs:[{invoiceNumber:"123",invoiceDate:day,lines:[
    {sku,quantity:25,unit:"MTR",description:"Wire",lineNumber:1}
  ]}],
  used:[{id:"a",cid:"b",job:"test",part:null,sku,unit:"m",qty:30,
    recorded:day,item:"Wire",deleted_job:false}],
  manual:[],catalog:[],issues:[],queue:[],
};
const summary=(lines:WireLine[],start=day,end=next)=>
  wireSummary(compare(data,start,end),lines,start,end);

it("keeps strict E.B. results identical even with the same document and line number",()=>{
  expect(compare({...data,shepherd:[roll]},day,next)).toEqual(compare(data,day,next));
  expect(summary([roll]).rows[0]).toMatchObject({eb:25,shepherd:240,used:30,gap:235});
});
it("counts an identical copy once, rejects conflicting copies across dates",()=>{
  expect(summary([roll,{...roll}]).rows[0]?.shepherd).toBe(240);
  expect(summary([roll,{...roll,date:next}],day,day).included).toHaveLength(0);
  expect(summary([roll,{...roll,qty:9}]).issues.join()).toContain("conflicting");
});
it("uses inclusive invoice dates and credit dates independently",()=>{
  expect(summary([roll,credit],day,day).rows[0]?.shepherd).toBe(240);
  expect(summary([roll,credit],next,next)).toMatchObject({earlier:true});
  expect(summary([roll,credit],next,next).rows[0]?.shepherd).toBe(-80);
  expect(summary([roll,credit,credit]).rows[0]?.shepherd).toBe(160);
  expect(summary([roll],"2026-04-01","2026-05-31").included).toHaveLength(0);
});
it("never converts feet into roll metres or accepts unsigned credits",()=>{
  const result=summary([ft,{...ft,document:"126",qty:-20,creditFor:"125"}]);
  expect(result.netFeet).toBe(0);
  expect(result.feet).toHaveLength(2);
  expect(result.rows[0]?.shepherd).toBe(0);
  for(const change of [{qty:-1},{creditFor:"125"},{unit:"EA"},{unit:"FT"},
    {metresPerRoll:null},{sku:"unknown"},{date:"2026-02-30"},{evidenceLine:null}]){
    expect(summary([{...roll,...change}]).included).toHaveLength(0);
  }
});
it("keeps colours grouped only in the indicative view and excludes each",()=>{
  const docs=["RED","YELLOW"].map((colour,i)=>({invoiceNumber:String(i+1),invoiceDate:day,
    lines:[{sku:"NMD90 2C12 "+colour+" X150 CU",quantity:50,unit:"m",description:"Wire",lineNumber:1}]}));
  const report=compare({...data,docs,used:[{...data.used[0]!,unit:"each"}]},day,next);
  const w=wireSummary(report,[{...roll,sku:"3686210"},{...roll,line:3,evidenceLine:4,sku:"3686130"}],day,next);
  expect(w.rows.map(x=>[x.used,x.eb,x.shepherd])).toEqual([[0,0,0],[0,100,240],[0,0,240]]);
});
it("recomputes the separate supplier view on date change and exposes provenance",()=>{
  render(<Report data={{...data,shepherd:[roll,credit]}} asOf={next}/>);
  expect(screen.getByText("Shepherd’s net")).toBeTruthy();
  expect(screen.getByText(/#123\/1 line 1/)).toBeTruthy();
  expect(screen.getByText("160")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("From"),{target:{value:next}});
  expect(screen.queryByText(/#123\/1 line 1/)).toBeNull();
  expect(screen.getByText(/Earlier Shepherd/)).toBeTruthy();
  expect(screen.getByText(/credit for #123/)).toBeTruthy();
});
