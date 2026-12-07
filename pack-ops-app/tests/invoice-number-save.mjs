import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
// Exercise the actual save method with a fake database, without loading unrelated UI dependencies.
const source=readFileSync('src/services/invoices/invoice-generation-service.ts','utf8');
const method=source.slice(source.indexOf('  async savePreview('),source.indexOf('  async deleteInvoice('));
const js=stripTypeScriptTypes(`export class Service { ${method} }`);
const {Service}=await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
const preview={jobId:'job',contactId:'contact',taxRate:5,subtotal:10,taxAmount:.5,total:10.5,lines:[{description:'Work',quantity:1,unit:'ea',unitPrice:10,subtotal:10,sectionName:'Part A'}]};
for(const [input,expected,auto] of [['  QB-123  ','QB-123',false],['','INV-42',true],['   ','INV-42',true],[null,'INV-42',true]]) {
 const calls=[];const service=new Service();service.context={orgId:'org'};service.assertCanGenerateInvoices=()=>{};
 service.client={rpc:async(name,args)=>{calls.push({name,args});return {data:name==='fn_next_org_number'?'INV-42':'saved-id',error:null};}};
 const saved=await service.savePreview(preview,input);
 assert.equal(saved.invoiceNumber,expected);assert.equal(calls.length,auto?2:1);
 const args=calls.at(-1).args;assert.equal(args.p_number,expected);assert.equal(args.p_total,10.5);assert.equal(args.p_lines[0].sectionName,'Part A');
}
const service=new Service();service.context={orgId:'org'};service.assertCanGenerateInvoices=()=>{};service.client={rpc:async()=>({data:null,error:{message:'Invoice number already exists'}})};
await assert.rejects(service.savePreview(preview,'duplicate'),/already exists/);
console.log('PASS: custom numbers, whitespace trimming, blank automatic numbering, unchanged totals/parts, save errors');
