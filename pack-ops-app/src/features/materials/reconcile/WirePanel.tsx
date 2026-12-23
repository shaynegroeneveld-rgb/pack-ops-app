import { wireSummary, type ReportData, type WireLine } from "./wire";

const fmt = (n: number) => n.toLocaleString("en-CA", { maximumFractionDigits: 4 });

export function WirePanel({ report, lines, start, end }: {
  report: ReportData; lines: WireLine[]; start: string; end: string;
}) {
  const w = wireSummary(report, lines, start, end);
  return <article className="mqwire">
    <h3>Stock wire · NMD90</h3>
    <p>Indicative metres by gauge and conductor count. Shepherd’s jacket colour is unspecified.
      12/2 includes red and yellow E.B. wire. Generic 14/3 usage has no exact supplier match.</p>
    {!w.included.length && <p>No verified Shepherd’s lines in this range. A zero means no recorded net quantity.</p>}
    {w.earlier && <p>Earlier Shepherd’s purchases are excluded. Any remaining opening stock is unknown.</p>}
    <div style={{overflowX:"auto"}}>
      <table>
        <thead><tr>{["Wire","E.B. net","Shepherd’s net","Net bought","Used in m","Bought − used","Flagged"].map(h =>
          <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{w.rows.map(r => <tr key={r.sku}>
          <th scope="row">{r.size}</th>
          {[r.eb,r.shepherd,r.eb+r.shepherd,r.used,r.gap,r.flagged].map((n,i) =>
            <td key={i}>{i === 4 && n > 0 ? "+" : ""}{fmt(n)}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
    {w.feet.length > 0 && <p>Shepherd’s 10/2 black/red · {fmt(w.netFeet)} ft net. Kept outside metre totals.</p>}
    {w.issues.map(i => <p key={i}>{i}</p>)}
    <details>
      <summary>Shepherd’s invoice lines and roll lengths ({w.included.length})</summary>
      {w.included.map(x => <p key={[x.document,x.part,x.line].join("/")}>
        {x.date} · #{x.document}/{x.part} line {x.line} · {x.sku} · {w.rows.find(r=>r.sku===x.sku)?.size ?? "10/2"}
        {x.creditFor && " · credit for #" + x.creditFor} · {fmt(x.qty)} {x.unit}
        {x.metresPerRoll && <> × {x.metresPerRoll} m = {fmt(x.qty*x.metresPerRoll)} m (line {x.evidenceLine})</>}
      </p>)}
    </details>
    <details>
      <summary>E.B. lines and recorded usage</summary>
      {w.rows.flatMap(r => r.matches.map(m => <details key={m.sku}>
        <summary>{m.sku} · {fmt(m.net)} m net · {fmt(m.used)} m used</summary>
        {m.entries.map((e,i) => <p key={i}>{e.date} · {e.kind} · {e.ref} · {fmt(e.qty)} m</p>)}
      </details>))}
    </details>
    <p>Only reviewed Shepherd’s lines are covered. Entries in “each” or without units
      are excluded from wire metres. Differences do not establish loss, stock or job allocation.</p>
    <strong>Below · E.B. only, strict matches</strong>
  </article>;
}
