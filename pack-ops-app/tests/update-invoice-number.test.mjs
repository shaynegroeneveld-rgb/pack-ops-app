import assert from "node:assert/strict";
import test from "node:test";
import { updateInvoiceNumber } from "../src/services/invoices/update-invoice-number.ts";

function mockClient(result) {
  const calls = [];
  const query = {
    update(value) { calls.push(["update", value]); return this; },
    eq(field, value) { calls.push(["eq", field, value]); return this; },
    is(field, value) { calls.push(["is", field, value]); return this; },
    select(value) { calls.push(["select", value]); return this; },
    async maybeSingle() { return result; },
  };
  return { calls, from(table) { calls.push(["from", table]); return query; } };
}

const context = { orgId: "org", actorUserId: "user" };

test("updates only the number and audit actor on the existing invoice", async () => {
  const client = mockClient({ data: { number: "1257" }, error: null });
  assert.equal(await updateInvoiceNumber(client, context, "invoice", "INV-224", " 1257 "), "1257");
  assert.deepEqual(client.calls, [
    ["from", "invoices"], ["update", { number: "1257", updated_by: "user" }],
    ["eq", "org_id", "org"], ["eq", "id", "invoice"], ["eq", "number", "INV-224"],
    ["is", "deleted_at", null], ["select", "number"],
  ]);
});

test("rejects empty and unchanged numbers before writing", async () => {
  const client = mockClient({});
  await assert.rejects(updateInvoiceNumber(client, context, "invoice", "INV-224", "  "), /Enter an invoice number/);
  await assert.rejects(updateInvoiceNumber(client, context, "invoice", "INV-224", "INV-224"), /different/);
  assert.deepEqual(client.calls, []);
});

test("reports duplicate numbers and stale invoices", async () => {
  const duplicate = mockClient({ data: null, error: { code: "23505", message: "duplicate" } });
  await assert.rejects(updateInvoiceNumber(duplicate, context, "invoice", "INV-224", "1257"), /already in use/);
  const stale = mockClient({ data: null, error: null });
  await assert.rejects(updateInvoiceNumber(stale, context, "invoice", "INV-224", "1257"), /changed or is no longer available/);
});
