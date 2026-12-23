import { WirePanel } from "./WirePanel";
import { Fragment, useMemo, useState } from "react";
import { compare, type Data } from "./compare";
import "./report.css";
const fmt = (n: number) =>
  n.toLocaleString("en-CA", { maximumFractionDigits: 4 });
const diff = (n: number) => (n > 0 ? "+" : "") + fmt(n);
const span = (a: string[]) => (a.length ? a[0] + " – " + a.at(-1) : "None");
const statuses = [
  "Matched",
  "Usage only",
  "Purchase only",
  "Unit mismatch",
  "Credit only",
  "Checks",
  "All",
];
const help =
  "Positive means net bought exceeds recorded use. Differences do not establish losses, stock on hand or a purchase for a particular job.";
export function Report({ data, asOf }: { data: Data; asOf?: string }) {
  const today =
    asOf ??
    new Date().toLocaleDateString("en-CA", { timeZone: "America/Vancouver" });
  const [start, from] = useState(
    Number(today.slice(0, 4)) - (today.slice(5, 7) < "04" ? 1 : 0) + "-04-01",
  );
  const [end, to] = useState(today);
  const [tab, select] = useState("Matched"),
    [q, search] = useState(""),
    [u, unit] = useState(""),
    [reason, filter] = useState("");
  const [sort, order] = useState("gap"),
    [limit, more] = useState(50);
  const r = useMemo(
    () =>
      start && end && start <= end && end <= today
        ? compare(data, start, end)
        : null,
    [start, end, data, today],
  );
  const term = q.trim().toLowerCase();
  const rows = (r?.rows ?? [])
    .filter(
      (x) =>
        (tab === "All" || x.status === tab) &&
        (!u || x.unit === u) &&
        (!term ||
          [x.sku, x.item, ...x.entries.map((e) => e.ref + " " + e.note)]
            .join(" ")
            .toLowerCase()
            .includes(term)),
    )
    .sort((a, b) =>
      sort === "sku"
        ? a.sku.localeCompare(b.sku)
        : sort === "used"
          ? b.used - a.used
          : sort === "net"
            ? b.net - a.net
            : Math.abs(b.delta) - Math.abs(a.delta),
    );
  const issues =
    r?.issues.filter(
      (x) =>
        (!reason || x.reason === reason) &&
        Object.values(x).join(" ").toLowerCase().includes(term),
    ) ?? [];
  const checks = tab === "Checks";
  const matched = r?.rows.filter((x) => x.status === "Matched") ?? [];
  const total = checks ? issues.length : rows.length;
  return (
    <div className="mq">
      <header>
        <div>
          <small>PACK ELECTRIC　 /　 MATERIALS</small>
          <h2>Bought &amp; used</h2>
          <span>
            {asOf
              ? "Private local snapshot · " + asOf
              : "Pack Ops receipts · read only"}
            　 /　 Pacific dates
          </span>
        </div>
        <div className="mqrange">
          <label>
            From
            <input
              type="date"
              max={end}
              value={start}
              onChange={(e) => from(e.target.value)}
            />
          </label>
          <label>
            Through
            <input
              type="date"
              min={start}
              max={today}
              value={end}
              onChange={(e) => to(e.target.value)}
            />
          </label>
        </div>
      </header>
      {!r ? (
        <p role="alert">Choose a start and end date through {today}.</p>
      ) : (
        <>
          {data.shepherd && <WirePanel lines={data.shepherd} report={r} start={start} end={end} />}
          <div className="mqcards">
            <article>
              <small>USE ENTRIES MATCHED</small>
              <b>
                {fmt(
                  matched.reduce(
                    (n, x) =>
                      n + x.entries.filter((e) => e.kind === "Used").length,
                    0,
                  ),
                )}{" "}
                / {fmt(r.actualDates.length)}
              </b>
              Recorded {span(r.actualDates)}
            </article>
            <article>
              <small>PURCHASE INVOICES</small>
              <b>{r.purchaseDates.length}</b>
              {span(r.purchaseDates)} · {r.app} in app
            </article>
            <article>
              <small>CREDIT MEMOS INCLUDED</small>
              <b>{r.creditDates.length}</b>
              {span(r.creditDates)}
            </article>
            <article>
              <small>EXACT BALANCES</small>
              <b>
                {matched.filter((x) => !x.delta).length} / {matched.length}
              </b>
              Matched SKU and unit pairs
            </article>
          </div>
          <aside>
            <strong>Partial coverage.</strong>{" "}
            {asOf
              ? "Includes separately checked Gmail lines for this local session. No email history was imported."
              : "E.B. totals use stored receipts only. Skipped credits and unreadable invoices are outside the totals. No Gmail backfill."}{" "}
            Usage dates are entry dates. Opening stock, other suppliers and
            transfers are unknown. {help}
            <details>
              <summary>Coverage &amp; matching rules</summary>
              <p>
                Matched requires positive purchases and usage. SKU case and
                surrounding spaces are ignored. A linked catalog SKU or unique
                existing supplier mapping may bridge different codes. Expand a
                row for evidence. No guessed pack sizes. For STRANDED BARE
                COPPER 6AWG / BARE CU 6 STR X75 only, the user confirmed catalog
                each = 1 m. BARE-CU-6 stays separate.
              </p>
              <p>
                Credits use memo dates and are shown as deductions. A memo may
                relate to an earlier purchase. General, assembly components and
                closed jobs count. Deleted jobs, manual entries without SKU and
                unit, and conflicting data are listed under Checks. Import log
                entries use received dates, can repeat and never count as
                purchases.
              </p>
              <p>
                {r.queue.filter((x) => x.status === "duplicate").length}{" "}
                duplicate queue records ·{" "}
                {r.queue.filter((x) => x.error === "credit_memo").length} credit
                queue records ·{" "}
                {
                  r.issues.filter((x) =>
                    x.reason.includes("layout unclear • excluded"),
                  ).length
                }{" "}
                supplemental documents excluded. No inference about missing
                days.
              </p>
              <p>
                {r.actualDates.length} dated use records ·{" "}
                {
                  r.issues.filter((i) => i.reason === "Missing recording date")
                    .length
                }{" "}
                missing recording dates ·{" "}
                {
                  r.issues.filter(
                    (i) => i.reason === "Missing or nonpositive usage",
                  ).length
                }{" "}
                missing or nonpositive use quantities. Undated rows are flagged
                for every range.
              </p>
              {asOf && (
                <p>
                  Mailbox scope: April 1 – December 22, 2026, E.B. accounts
                  receivable PDFs. Includes same-account distribution-centre
                  invoices. App invoice dates August 17 – December 15. Earlier
                  ranges have no local history. The 16 legacy finance inbox
                  entries labelled E.B. have no item lines. Manual Shepherds
                  entries and a Rexel document are not E.B. purchases.
                </p>
              )}
            </details>
          </aside>
          <h3>Matched quantities</h3>
          <p>
            Net = gross purchases less credits. The last column adds the size of
            each SKU difference so opposite gaps cannot cancel out. Fractional
            each entries are flagged and retained.
          </p>
          <div className="mqscroll">
            <table>
              <thead>
                <tr>
                  {[
                    "Unit",
                    "SKUs",
                    "Gross",
                    "Credits",
                    "Net bought",
                    "Used",
                    "Net − used",
                    "Sum of absolute gaps",
                  ].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {r.totals.map((t) => (
                  <tr key={t.unit}>
                    <td>{t.unit}</td>
                    <td>{t.count}</td>
                    <td>{fmt(t.bought)}</td>
                    <td>{fmt(t.credits)}</td>
                    <td>{fmt(t.net)}</td>
                    <td>{fmt(t.used)}</td>
                    <td>
                      <strong>{diff(t.delta)}</strong>
                    </td>
                    <td>{fmt(t.absolute)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!matched.length && <p>No comparable pairs in this range.</p>}
          <h3>Explore the records</h3>
          <p>
            Open a SKU to see job entries and invoice lines. Checks includes
            exclusions, warnings and import history. A zero means no qualifying
            records in this selection.
          </p>
          <nav>
            {statuses.map((s) => (
              <button
                type="button"
                key={s}
                aria-pressed={tab === s}
                onClick={() => {
                  select(s);
                  unit("");
                  filter("");
                  more(50);
                }}
              >
                {s}{" "}
                {s === "Checks"
                  ? r.issues.length
                  : s === "All"
                    ? r.rows.length
                    : r.rows.filter((x) => x.status === s).length}
              </button>
            ))}
          </nav>
          <div className="mqtools">
            <input
              type="search"
              aria-label="Search evidence"
              placeholder="SKU, material, job or invoice"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
            {checks ? (
              <select
                aria-label="Reason"
                value={reason}
                onChange={(e) => filter(e.target.value)}
              >
                <option value="">All checks</option>
                {[...new Set(r.issues.map((x) => x.reason))].sort().map((s) => (
                  <option key={s} value={s}>
                    {s} ({r.issues.filter((x) => x.reason === s).length})
                  </option>
                ))}
              </select>
            ) : (
              <>
                <select
                  aria-label="Unit"
                  value={u}
                  onChange={(e) => unit(e.target.value)}
                >
                  <option value="">All units</option>
                  {["each", "m", "ft", "length", "jar"].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
                <select
                  aria-label="Sort"
                  value={sort}
                  onChange={(e) => order(e.target.value)}
                >
                  <option value="gap">Largest gap first</option>
                  <option value="used">Most used</option>
                  <option value="net">Most bought</option>
                  <option value="sku">SKU A–Z</option>
                </select>
              </>
            )}
            <span>{total} results · filters affect detail only</span>
          </div>
          <div className="mqscroll">
            <table>
              <thead>
                <tr>
                  {(checks
                    ? ["Date", "Reason", "Reference", "Evidence"]
                    : [
                        "SKU / material",
                        "Unit",
                        "Gross",
                        "Credits",
                        "Net",
                        "Used",
                        "Net − used",
                        "Status",
                      ]
                  ).map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {checks
                  ? issues.slice(0, limit).map((x, i) => (
                      <tr key={i}>
                        <td>{x.date || "Unknown"}</td>
                        <td>{x.reason}</td>
                        <td>{x.ref}</td>
                        <td>{x.detail}</td>
                      </tr>
                    ))
                  : rows.slice(0, limit).map((x) => (
                      <Fragment key={x.sku + "|" + x.unit}>
                        <tr>
                          <td>
                            <details>
                              <summary>
                                <strong>{x.sku}</strong> · {x.entries.length}
                              </summary>
                              {x.entries.map((e, i) => (
                                <p key={i}>
                                  {e.date} ·{" "}
                                  <strong>
                                    {e.kind} {fmt(e.qty)} {x.unit}
                                  </strong>
                                  <br />
                                  {e.ref}
                                  <br />
                                  {e.note}
                                </p>
                              ))}
                            </details>
                            <span>{x.item}</span>
                          </td>
                          <td>{x.unit}</td>
                          <td>{fmt(x.bought)}</td>
                          <td>{fmt(x.credits)}</td>
                          <td>{fmt(x.net)}</td>
                          <td>{fmt(x.used)}</td>
                          <td>
                            <strong>
                              {x.status === "Matched" ? diff(x.delta) : "—"}
                            </strong>
                          </td>
                          <td>{x.status}</td>
                        </tr>
                      </Fragment>
                    ))}
              </tbody>
            </table>
          </div>
          {total > limit && (
            <button type="button" onClick={() => more(limit + 50)}>
              Show 50 more
            </button>
          )}
        </>
      )}
    </div>
  );
}
