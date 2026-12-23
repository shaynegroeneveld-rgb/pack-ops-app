import { it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  compare,
  copper,
  type Data,
} from "@/features/materials/reconcile/compare";
import { loadSources } from "@/features/materials/reconcile/access";
import { Report } from "@/features/materials/reconcile/Report";

const day = "2026-04-01";
const used = {
  id: "u",
  recorded: day,
  job: "Job A",
  deleted_job: false,
  cid: "1",
  item: "Box",
  sku: "A-1",
  unit: "each",
  qty: 3,
  part: null,
};
const line = {
  sku: "A-1",
  quantity: 7,
  description: "Box",
  unit: "EA",
  lineNumber: 1,
};
const doc = { invoiceNumber: "100", invoiceDate: day, lines: [line] };
function sample(): Data {
  return {
    used: [used],
    manual: [],
    docs: [doc],
    queue: [],
    catalog: [],
    issues: [],
  };
}
const calc = (data: Data) => compare(data, day, "2026-12-22");
it("nets signed credit quantities once, preserves both identical SKU lines, and leaves the sources unchanged", () => {
  const data = sample();
  data.docs = [
    { ...doc, lines: [line, { ...line, lineNumber: 2 }] },
    {
      ...doc,
      invoiceNumber: "101",
      credit: true,
      lines: [{ ...line, quantity: -2 }],
    },
  ];
  const before = structuredClone(data);
  expect(calc(data).totals[0]).toMatchObject({
    unit: "each",
    bought: 14,
    credits: 2,
    net: 12,
    used: 3,
    delta: 9,
  });
  expect(data).toEqual(before);
});
it("requires exact SKU and matching units unless there is a recorded, unambiguous supplier mapping", () => {
  const data = sample();
  data.docs = [{ ...doc, lines: [{ ...line, sku: "A1" }] }];
  expect(calc(data).totals).toEqual([]);
  data.catalog = [
    { id: "1", sku: "A-1", unit: "EA", name: "Box", mapped: "A1" },
  ];
  expect(calc(data).totals[0]?.used).toBe(3);
  data.docs[0]!.lines.push({ ...line, lineNumber: 2 });
  expect(calc(data).issues[0]?.reason).toBe("Ambiguous mapping");
  data.catalog = [];
  data.docs = [{ ...doc, lines: [{ ...line, unit: "FT" }] }];
  expect(calc(data).totals).toEqual([]);
  expect(calc(data).rows.every((r) => r.status === "Unit mismatch")).toBe(true);
});
it("limits the user-confirmed metre rule to the specified catalog entry", () => {
  const data = sample();
  data.catalog = [
    { id: "1", name: "STRANDED BARE COPPER 6AWG", sku: copper, unit: "each" },
  ];
  data.used = [
    { ...used, sku: copper },
    { ...used, cid: "2", sku: "BARE-CU-6" },
  ];
  data.docs = [
    {
      ...doc,
      lines: [
        { ...line, sku: copper, unit: "MTR" },
        { ...line, unit: "MTR", lineNumber: 2, sku: "BARE-CU-6" },
      ],
    },
  ];
  expect(calc(data).totals).toMatchObject([{ unit: "m", used: 3, count: 1 }]);
  expect(
    calc(data)
      .rows.find((x) => x.sku === copper)
      ?.entries.some((e) => e.note.includes("user confirmed")),
  ).toBe(true);
});
it("excludes duplicate documents, invalid rows, missing dates, deleted jobs and packaging ambiguity", () => {
  const data = sample();
  data.used = [
    { ...used, qty: null },
    { ...used, recorded: null },
    { ...used, deleted_job: true },
  ];
  data.docs = [doc, doc];
  expect(calc(data).issues).toHaveLength(4);
  expect(calc(data).rows).toEqual([]);
  data.docs = [{ ...doc, lines: [{ ...line, description: "1000 ft reel" }] }];
  data.used = [used];
  expect(calc(data).rows).toEqual([]);
  expect(calc(data).issues).toHaveLength(2);
});
it("filters both sides with inclusive dates and shows the supporting rows", () => {
  render(<Report data={sample()} asOf="2026-12-22" />);
  expect(screen.getByText("A-1")).toBeTruthy();
  fireEvent.click(screen.getByText("A-1"));
  expect(screen.getByText(/100 · line 1/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("From"), {
    target: { value: "2026-04-02" },
  });
  expect(screen.queryByText("A-1")).toBeNull();
  expect(screen.getByText(/No comparable/)).toBeTruthy();
});
it("returns no results on denial, even if a partial response is supplied", async () => {
  const request = vi.fn().mockResolvedValue({ error: null, data: sample() });
  await expect(loadSources("field", "org", request)).rejects.toThrow();
  await expect(loadSources("office", "org", request)).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
  for (const data of [
    { ...sample(), used: [] },
    { ...sample(), docs: [] },
  ]) {
    request.mockResolvedValueOnce({ data, error: null });
    await expect(loadSources("owner", "org", request)).rejects.toThrow();
  }
  request.mockResolvedValueOnce({ data: sample(), error: { code: "42501" } });
  await expect(loadSources("owner", "org", request)).rejects.toThrow();
});
