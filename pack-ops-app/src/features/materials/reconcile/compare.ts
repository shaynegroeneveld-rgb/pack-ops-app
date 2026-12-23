type Actual = {
  id: string;
  job: string | null;
  recorded: string | null;
  part: string | null;
  item: string | null;
  qty: number | null;
  deleted_job: boolean;
  cid?: string;
  sku?: string | null;
  unit?: string | null;
};
type Catalog = {
  mapped?: string | null;
  id: string;
  sku: string | null;
  unit: string | null;
  name: string;
};
type Invoice = {
  invoiceNumber: string;
  invoiceDate: string;
  lines: {
    sku: string;
    unit: string;
    quantity: number;
    lineNumber: number | string;
    description: string;
  }[];
  source?: string;
  credit?: boolean;
  branchId?: string;
};
type Issue = { date: string; ref: string; reason: string; detail: string };
export type Data = {
  shepherd?: import("./wire").WireLine[];
  used: Actual[];
  manual: Actual[];
  catalog: Catalog[];
  docs: Invoice[];
  issues: Issue[];
  queue: {
    received: string;
    status: string;
    file_name: string;
    error: string | null;
  }[];
};
export type Evidence = {
  date: string;
  ref: string;
  qty: number;
  kind: "Used" | "Bought" | "Credit";
  note: string;
};
type Row = {
  sku: string;
  item: string;
  unit: string;
  used: number;
  bought: number;
  credits: number;
  entries: Evidence[];
};
const code = (s?: string | null) => s?.trim().toUpperCase() || "";
export const copper = "BARE CU 6 STR X75";
function unit(value?: string | null) {
  return (
    {
      EA: "each",
      EACH: "each",
      M: "m",
      MTR: "m",
      FT: "ft",
      JAR: "jar",
      LENGTH: "length",
    } as Record<string, string>
  )[code(value)];
}
const valid = (s: string) =>
  /^\d{4}-\d\d-\d\d$/.test(s) &&
  Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().startsWith(s);
export const round = (x: number) => Math.round(x * 1e6) / 1e6;

export function compare(data: Data, start: string, end: string) {
  if (!valid(start) || !valid(end) || start > end)
    throw Error("Choose a valid date range.");
  const inside = (d: string) => d >= start && d <= end;
  const issues = data.issues.filter((x) => !valid(x.date) || inside(x.date));
  const catalog = new Map(data.catalog.map((c) => [c.id, c]));
  // A stored supplier mapping is a normalized key. Only use it when it
  // resolves to one exact supplier spelling, never as a fuzzy SKU search.
  const supplier = new Map<string, Set<string>>();
  const packaging = new Set<string>();
  for (const d of data.docs)
    for (const l of d.lines ?? []) {
      const sku = code(l.sku),
        key = sku.replace(/[^A-Z0-9]/g, "");
      if (!supplier.has(key)) supplier.set(key, new Set());
      supplier.get(key)!.add(sku);
      if (
        unit(l.unit) === "each" &&
        /\b(?:REEL|COIL|ROLL)\b|\d+\s*\/(?:JAR|BAG|BOX)\b/i.test(l.description)
      )
        packaging.add(sku);
    }
  const groups = new Map<string, Row>();
  const actualDates: string[] = [],
    purchaseDates: string[] = [],
    creditDates: string[] = [];
  const issue = (date: string, ref: string, reason: string, detail: string) =>
    issues.push({ date, ref, reason, detail });
  function add(sku: string, item: string, u: string, e: Evidence) {
    const key = JSON.stringify([sku, u]);
    const row: Row = groups.get(key) ?? {
      sku,
      item,
      unit: u,
      used: 0,
      bought: 0,
      credits: 0,
      entries: [],
    };
    row.entries.push(e);
    if (e.kind === "Used") row.used += e.qty;
    else if (e.kind === "Bought") row.bought += e.qty;
    else row.credits += e.qty;
    groups.set(key, row);
  }
  for (const a of [...data.used, ...data.manual]) {
    const date = a.recorded?.slice(0, 10) ?? "";
    const ref = [a.job ?? "Unknown job", a.part || "General", a.id].join(" · ");
    const c = catalog.get(a.cid ?? "");
    let sku = code(a.sku) || code(c?.sku);
    const item = a.item || c?.name || "";
    const detail = [
      sku,
      item,
      a.qty ?? "missing quantity",
      a.unit || "no unit",
    ].join(" · ");
    if (!valid(date)) {
      issue(date, ref, "Missing recording date", detail);
      continue;
    }
    if (!inside(date)) continue;
    if (a.deleted_job || !a.job) {
      issue(date, ref, "Deleted or unavailable job", detail);
      continue;
    }
    if (!("cid" in a)) {
      issue(
        date,
        ref,
        /shepherd/i.test(item)
          ? "Other supplier • Shepherds"
          : "Manual material • no SKU or unit",
        detail,
      );
      continue;
    }
    actualDates.push(date);
    if (!Number.isFinite(a.qty) || !a.qty || a.qty < 0) {
      issue(date, ref, "Missing or nonpositive usage", detail);
      continue;
    }
    let note = code(a.sku) ? "Recorded SKU" : "Linked catalog SKU";
    const mapped = c?.mapped && supplier.get(c.mapped);
    if (c?.mapped && mapped && mapped.size !== 1) {
      issue(date, ref, "Ambiguous mapping", detail);
      continue;
    }
    const target = mapped ? [...mapped][0] : undefined;
    if (target && target !== sku) {
      if (supplier.get(sku.replace(/[^A-Z0-9]/g, ""))?.has(sku)) {
        issue(date, ref, "Mapping conflicts with exact SKU", detail);
        continue;
      }
      note = "Catalog mapping · " + (sku || item) + " → " + target;
      sku = target;
    }
    if (!sku || (code(a.sku) && code(c?.sku) && code(a.sku) !== code(c?.sku))) {
      issue(date, ref, "Missing or conflicting SKU", detail);
      continue;
    }
    let u = unit(a.unit);
    if (!u) {
      issue(date, ref, "Missing or unsupported actual unit", detail);
      continue;
    }
    if (
      sku === copper &&
      code(c?.sku) === copper &&
      u === "each" &&
      code(c?.name) === "STRANDED BARE COPPER 6AWG"
    ) {
      u = "m";
      note += " · user confirmed 1 each = 1 m";
    } else if (c?.unit && unit(c.unit) !== u) {
      issue(
        date,
        ref,
        "Unit conflicts with catalog",
        detail + " · catalog " + c.unit,
      );
      continue;
    }
    if (u === "each" && packaging.has(sku)) {
      issue(date, ref, "Pack vs each • verify", detail);
      continue;
    }
    if (u === "each" && !Number.isInteger(a.qty)) {
      issue(date, ref, "Fractional each • included as recorded", detail);
      note += " · fractional each";
    }
    add(sku, item, u, { date, ref, qty: a.qty, kind: "Used", note });
  }
  const docs = new Map<string, Invoice[]>();
  for (const d of data.docs) {
    const n = code(d.invoiceNumber);
    if (!n || !valid(d.invoiceDate)) {
      issue(
        d.invoiceDate ?? "",
        n,
        "Missing invoice date or number",
        "Excluded",
      );
      continue;
    }
    const list = docs.get(n) ?? [];
    list.push(d);
    docs.set(n, list);
  }
  let app = 0;
  for (const [n, list] of docs) {
    if (!list.some((x) => inside(x.invoiceDate))) continue;
    const d = list[0]!,
      date = d.invoiceDate;
    if (list.length > 1) {
      issue(date, n, "Repeated invoice number • excluded", "Verify versions");
      continue;
    }
    if (!d.lines?.length) {
      issue(date, n, "Missing invoice lines", "Excluded");
      continue;
    }
    const keys = d.lines.map((l) => String(l.lineNumber ?? "").trim());
    if (keys.includes("") || new Set(keys).size !== keys.length) {
      issue(date, n, "Missing or repeated line number", "Excluded");
      continue;
    }
    (d.credit ? creditDates : purchaseDates).push(date);
    if (!d.source) app++;
    for (const l of d.lines) {
      const sku = code(l.sku),
        u = unit(l.unit),
        q = l.quantity;
      const ref =
        n +
        " · " +
        (String(l.lineNumber).startsWith("row")
          ? l.lineNumber
          : "line " + l.lineNumber);
      const detail = [sku, l.description, q ?? "missing quantity", l.unit].join(
        " · ",
      );
      if (!sku || !u || !Number.isFinite(q) || !q) {
        issue(
          date,
          ref,
          "Missing or unsupported SKU, unit or quantity",
          detail,
        );
        continue;
      }
      if (q < 0 !== !!d.credit) {
        issue(date, ref, "Possible credit • verify sign", detail);
        continue;
      }
      if (u === "each" && packaging.has(sku)) {
        issue(date, ref, "Pack vs each • verify", detail);
        continue;
      }
      if (/WOODEN REEL|^FREIGHT$|^DEPOSIT$/i.test(sku)) {
        issue(date, ref, "Packaging or charge", detail);
        continue;
      }
      add(sku, l.description, u, {
        date,
        ref,
        qty: Math.abs(q),
        kind: d.credit ? "Credit" : "Bought",
        note:
          (d.source || "Pack Ops receipt") +
          " · branch " +
          (d.branchId || "—") +
          " · " +
          l.unit,
      });
    }
  }
  const units = new Map<string, Set<string>>();
  for (const g of groups.values()) {
    if (!units.has(g.sku)) units.set(g.sku, new Set());
    units.get(g.sku)!.add(g.unit);
  }
  const rows = Array.from(groups.values(), (g) => {
    const net = round(g.bought - g.credits),
      delta = round(net - g.used);
    const status =
      g.used && g.bought
        ? "Matched"
        : units.get(g.sku)!.size > 1
          ? "Unit mismatch"
          : g.used
            ? "Usage only"
            : g.bought
              ? "Purchase only"
              : "Credit only";
    return {
      ...g,
      net,
      delta,
      status,
      entries: g.entries.sort((a, b) => a.date.localeCompare(b.date)),
    };
  });
  const totals = Array.from(
    new Set(rows.filter((r) => r.status === "Matched").map((r) => r.unit)),
  )
    .sort()
    .map((u) => {
      const match = rows.filter((r) => r.unit === u && r.status === "Matched");
      const sum = (fn: (r: (typeof rows)[number]) => number) =>
        round(match.reduce((s, r) => s + fn(r), 0));
      return {
        unit: u,
        count: match.length,
        bought: sum((r) => r.bought),
        credits: sum((r) => r.credits),
        net: sum((r) => r.net),
        used: sum((r) => r.used),
        delta: sum((r) => r.delta),
        absolute: sum((r) => Math.abs(r.delta)),
        equal: match.filter((r) => !r.delta).length,
      };
    });
  const queue = data.queue.filter((x) => inside(x.received));
  for (const q of queue)
    if (q.error || ["duplicate", "pending", "retry"].includes(q.status))
      issue(
        q.received,
        q.file_name,
        "Import log • " + (q.error || q.status),
        "Received date only. Log rows never add quantities.",
      );
  return {
    rows,
    totals,
    issues,
    actualDates: actualDates.sort(),
    purchaseDates: purchaseDates.sort(),
    creditDates: creditDates.sort(),
    app,
    queue,
  };
}
