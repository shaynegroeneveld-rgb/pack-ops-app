import { useEffect, useRef, useState } from "react";
import { getSupabaseClient } from "@/data/supabase/client";
import { loadSources } from "./access";
import type { Data } from "./compare";
import { Report } from "./Report";

export function QuantityPanel({ org, role }: { org: string; role: string }) {
  const [data, set] = useState<Data | null>(null);
  const [status, change] = useState<"closed" | "loading" | "open" | "blocked">(
    "closed",
  );
  const seq = useRef(0);
  function close() {
    seq.current++;
    set(null);
    change("closed");
  }
  useEffect(() => {
    const db = getSupabaseClient(import.meta.env);
    const { data: listener } = db.auth.onAuthStateChange((event) => {
      if (event !== "INITIAL_SESSION") close();
    });
    const hide = () => {
      if (document.hidden) close();
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      seq.current++;
      listener.subscription.unsubscribe();
      document.removeEventListener("visibilitychange", hide);
    };
  }, [org, role]);
  async function refresh() {
    const id = ++seq.current;
    set(null);
    change("loading");
    try {
      const result = await loadSources(
        role,
        org,
        async (p_org) =>
          await getSupabaseClient(import.meta.env).rpc(
            "material_quantity_sources",
            { p_org },
          ),
      );
      if (id === seq.current) {
        set(result);
        change("open");
      }
    } catch {
      if (id === seq.current) change("blocked");
    }
  }
  if (role !== "owner") return null;
  return (
    <section
      style={{
        padding: 14,
        border: "1px solid #dadde2",
        borderRadius: 14,
        background: "white",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        <strong style={{ flex: 1 }}>Material quantities</strong>
        <button type="button" onClick={refresh} disabled={status === "loading"}>
          {status === "closed"
            ? "Compare bought & used"
            : status === "loading"
              ? "Checking access…"
              : "Refresh"}
        </button>
        {status !== "closed" && (
          <button type="button" onClick={close}>
            Close
          </button>
        )}
      </div>
      {status === "blocked" && (
        <p role="alert">
          Comparison unavailable. This report requires individual approval and job access. No results shown.
        </p>
      )}
      {data && status === "open" && <Report data={data} />}
    </section>
  );
}
