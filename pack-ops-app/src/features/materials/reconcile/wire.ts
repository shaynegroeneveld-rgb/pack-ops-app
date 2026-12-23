import type { compare } from "./compare";

export type WireLine = {
  document: string;
  part: number;
  line: number;
  date: string;
  sku: string;
  qty: number;
  unit: string;
  metresPerRoll: number | null;
  evidenceLine: number | null;
  creditFor: string | null;
};
export type ReportData = ReturnType<typeof compare>;

// Group only known specifications here. Never feed these into strict SKU matching.
const families = [
  ["14/2", "3686112", "2C14", ["2C14 WHITE X150 CU"]],
  ["12/2", "3686210", "2C12", ["2C12 RED X150 CU", "2C12 YELLOW X150 CU"]],
  ["14/3", "3686130", "3C14", ["3C14 WHITE X150 CU"]],
] as const;

const positive = (n: number | null): n is number =>
  n !== null && Number.isSafeInteger(n) && n > 0;
const numberRef = (s: string) => /^[1-9][0-9]{0,11}$/.test(s);
const validDate = (d: string) =>
  /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) &&
  new Date(d).toISOString().slice(0, 10) === d;

export function wireSummary(report: ReportData, lines: WireLine[], start: string, end: string) {
  const issues: string[] = [];
  const groups = new Map<string, WireLine[]>();
  for (const x of lines) {
    const key = x.document + "/" + x.part + " line " + x.line;
    const group = groups.get(key) ?? [];
    group.push(x);
    groups.set(key, group);
  }
  const included: WireLine[] = [];
  let earlier = false;
  for (const [key, copies] of groups) {
    const x = copies[0]!;
    if (copies.some(y => !validDate(y.date))) {
      issues.push(key + " · invalid invoice date");
      continue;
    }
    if (!copies.some(y => y.date >= start && y.date <= end)) {
      if (x.date < start && x.qty > 0) earlier = true;
      continue;
    }
    // Check conflicts across the entire source before filtering by date.
    if (copies.some(y => Object.keys(x).some(k =>
      x[k as keyof WireLine] !== y[k as keyof WireLine]))) {
      issues.push(key + " · conflicting copies excluded");
      continue;
    }
    if (copies.length > 1) issues.push(key + " · repeated copy counted once");
    const roll = families.some(f => f[1] === x.sku) && x.unit === "RL" &&
      positive(x.metresPerRoll) && positive(x.evidenceLine) && x.evidenceLine > x.line &&
      Number.isSafeInteger(x.qty * x.metresPerRoll);
    const feet = x.sku === "3686292" && x.unit === "FT" &&
      x.metresPerRoll === null && x.evidenceLine === null;
    const signed = x.qty > 0 ? x.creditFor === null :
      x.qty < 0 && !!x.creditFor && numberRef(x.creditFor) && x.creditFor !== x.document;
    if (!numberRef(x.document) || !positive(x.line) || !positive(x.part) ||
        !Number.isSafeInteger(x.qty) || !signed || !(roll || feet)) {
      issues.push(key + " · unsupported quantity, reference or unit excluded");
      continue;
    }
    included.push(x);
  }
  const rows = families.map(([size, sku, base, variants]) => {
    const codes = [base, ...variants].map(v => "NMD90 " + v);
    const matches = report.rows.filter(r => r.unit === "m" && codes.includes(r.sku));
    const used = matches.reduce((a, r) => a + r.used, 0);
    const eb = matches.reduce((a, r) => a + r.net, 0);
    const shepherd = included.filter(x => x.sku === sku)
      .reduce((a, x) => a + x.qty * x.metresPerRoll!, 0);
    const flagged = report.issues.filter(i => codes.includes(i.detail.split(" · ")[0]!)).length;
    return {size, sku, eb, shepherd, used, gap: eb + shepherd - used, matches, flagged};
  });
  const feet = included.filter(x => x.unit === "FT");
  return {rows, issues, included, earlier, feet, netFeet: feet.reduce((a,x) => a+x.qty,0)};
}
