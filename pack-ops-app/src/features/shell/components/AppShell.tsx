import { liveQuery } from "dexie";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";

import { APP_ROUTES } from "@/app/router/routes";
import { useAuthContext } from "@/app/contexts/auth-context";
import { useUiStore } from "@/app/store/ui-store";
import { localDb } from "@/data/dexie/db";
import { OfflineFieldPanel } from "@/features/field/components/OfflineFieldPanel";
import { getSupabaseClient } from "@/data/supabase/client";
const DesignSystemPage = lazy(() => import("@/features/design-system/components/DesignSystemPage").then((module) => ({ default: module.DesignSystemPage })));
const AgingSummaryPage = lazy(() => import("@/features/finance/components/AgingSummaryPage").then((module) => ({ default: module.AgingSummaryPage })));
const ExpenseByCategoryPage = lazy(() => import("@/features/finance/components/ExpenseByCategoryPage").then((module) => ({ default: module.ExpenseByCategoryPage })));
const FinanceMoneyPage = lazy(() => import("@/features/finance/components/FinanceMoneyPage").then((module) => ({ default: module.FinanceMoneyPage })));
const FinanceReconciliationPage = lazy(() => import("@/features/finance/components/FinanceReconciliationPage").then((module) => ({ default: module.FinanceReconciliationPage })));
const FinanceReviewPage = lazy(() => import("@/features/finance/components/FinanceReviewPage").then((module) => ({ default: module.FinanceReviewPage })));
const FieldJobPage = lazy(() => import("@/features/field/components/FieldJobPage").then((module) => ({ default: module.FieldJobPage })));
const FieldModePage = lazy(() => import("@/features/field/components/FieldModePage").then((module) => ({ default: module.FieldModePage })));
const ElectricalTakeoffPage = lazy(() => import("@/features/takeoff/components/ElectricalTakeoffPage").then((module) => ({ default: module.ElectricalTakeoffPage })));
const GstSummaryPage = lazy(() => import("@/features/finance/components/GstSummaryPage").then((module) => ({ default: module.GstSummaryPage })));
const JobProfitabilityPage = lazy(() => import("@/features/finance/components/JobProfitabilityPage").then((module) => ({ default: module.JobProfitabilityPage })));
const MonthEndPage = lazy(() => import("@/features/finance/components/MonthEndPage").then((module) => ({ default: module.MonthEndPage })));
const ProfitLossPage = lazy(() => import("@/features/finance/components/ProfitLossPage").then((module) => ({ default: module.ProfitLossPage })));
const ReceivablesPayablesPage = lazy(() => import("@/features/finance/components/ReceivablesPayablesPage").then((module) => ({ default: module.ReceivablesPayablesPage })));
const LeadsPage = lazy(() => import("@/features/leads/components/LeadsPage").then((module) => ({ default: module.LeadsPage })));
const MaterialsPage = lazy(() => import("@/features/materials/components/MaterialsPage").then((module) => ({ default: module.MaterialsPage })));
const PayrollAssistPage = lazy(() => import("@/features/payroll/components/PayrollAssistPage").then((module) => ({ default: module.PayrollAssistPage })));
const QuotesPage = lazy(() => import("@/features/quotes/components/QuotesPage").then((module) => ({ default: module.QuotesPage })));
const BaselinePage = lazy(() => import("@/features/reports/components/BaselinePage").then((module) => ({ default: module.BaselinePage })));
const JobPerformancePage = lazy(() => import("@/features/reports/components/JobPerformancePage").then((module) => ({ default: module.JobPerformancePage })));
const ScorecardPage = lazy(() => import("@/features/reports/components/ScorecardPage").then((module) => ({ default: module.ScorecardPage })));
const SchedulingPage = lazy(() => import("@/features/scheduling/components/SchedulingPage").then((module) => ({ default: module.SchedulingPage })));
const SettingsPage = lazy(() => import("@/features/settings/components/SettingsPage").then((module) => ({ default: module.SettingsPage })));
import {
  brand,
  chipStyle,
  secondaryButtonStyle,
} from "@/features/shared/ui/mobile-styles";
const TimePage = lazy(() => import("@/features/time/components/TimePage").then((module) => ({ default: module.TimePage })));
const WorkbenchPage = lazy(() => import("@/features/workbench/components/WorkbenchPage").then((module) => ({ default: module.WorkbenchPage })));
import { WorkbenchService, type WorkbenchFailedSyncItem } from "@/services/workbench/workbench-service";
import { Modal, useConfirm, useToast } from "@/ui";

const NAV_ITEMS = [
  { label: "Scorecard", route: APP_ROUTES.scorecard },
  { label: "Leads", route: APP_ROUTES.leads },
  { label: "Quotes", route: APP_ROUTES.quotes },
  { label: "Takeoff", route: APP_ROUTES.electricalTakeoff },
  { label: "Materials", route: APP_ROUTES.materials },
  { label: "Job Performance", route: APP_ROUTES.jobPerformance },
  { label: "Baseline", route: APP_ROUTES.financialBaseline },
  { label: "Time", route: APP_ROUTES.time },
  { label: "Field", route: APP_ROUTES.field },
  { label: "Workbench", route: APP_ROUTES.workbench },
  { label: "Scheduling", route: APP_ROUTES.scheduling },
  { label: "Settings", route: APP_ROUTES.settings },
] as const;

const FINANCE_NAV_ITEMS = [
  { label: "Review", route: APP_ROUTES.financeReview },
  { label: "Money", route: APP_ROUTES.financeMoney },
  { label: "Receivables & Payables", route: APP_ROUTES.financeReceivablesPayables },
  { label: "Reconciliation", route: APP_ROUTES.financeReconciliation },
  { label: "Month End", route: APP_ROUTES.financeMonthlyClose },
  { label: "Payroll Assist", route: APP_ROUTES.financePayrollAssist },
] as const;

const FIELD_VISIBLE_ROUTES = [APP_ROUTES.field, APP_ROUTES.workbench, APP_ROUTES.scheduling] as const;
const FINANCE_ROUTES = [
  APP_ROUTES.financeTransactions,
  APP_ROUTES.financeReview,
  APP_ROUTES.financeMoney,
  APP_ROUTES.financeReceivablesPayables,
  APP_ROUTES.financeAccountsReceivable,
  APP_ROUTES.financeAccountsPayable,
  APP_ROUTES.financeArAging,
  APP_ROUTES.financeApAging,
  APP_ROUTES.financeProfitLoss,
  APP_ROUTES.financeExpenseCategories,
  APP_ROUTES.financeJobProfitability,
  APP_ROUTES.financeGstSummary,
  APP_ROUTES.financePayrollAssist,
  APP_ROUTES.financeReviewQueue,
  APP_ROUTES.financeReconciliation,
  APP_ROUTES.financeMonthlyClose,
  APP_ROUTES.financeImports,
  APP_ROUTES.financeDocumentInbox,
  APP_ROUTES.financeContacts,
  APP_ROUTES.financeCategories,
  APP_ROUTES.financeAccounts,
] as const;
const SETTINGS_UPDATED_EVENT = "pack-settings-updated";
const MOBILE_SHELL_MAX_WIDTH = 820;
const MOBILE_FIELD_DESKTOP_OVERRIDE_KEY = "pack-ops-mobile-desktop-override";

interface SyncIndicatorState {
  pendingCount: number;
  failedCount: number;
  processingCount: number;
  lastError: string | null;
  failedItems: WorkbenchFailedSyncItem[];
}

function getSyncIndicatorPresentation(input: SyncIndicatorState & { isOffline: boolean }): {
  label: string;
  background: string;
  color: string;
  borderColor: string;
} {
  if (input.isOffline) {
    return {
      label: "Offline",
      background: "#fff7ed",
      color: "#9a3412",
      borderColor: "#fdba74",
    };
  }

  if (input.failedCount > 0) {
    return {
      label: `Failed (${input.failedCount})`,
      background: "#fff1f2",
      color: "#be123c",
      borderColor: "#fda4af",
    };
  }

  if (input.processingCount > 0) {
    return {
      label: "Syncing",
      background: "#eef4ff",
      color: "#163fcb",
      borderColor: "#b9ccff",
    };
  }

  if (input.pendingCount > 0) {
    return {
      label: `Pending (${input.pendingCount})`,
      background: brand.primarySoft,
      color: brand.primaryDark,
      borderColor: "#a7d8cf",
    };
  }

  return {
    label: "Synced",
    background: "#effaf3",
    color: "#166534",
    borderColor: "#bbf7d0",
  };
}

export function AppShell() {
  const { currentUser } = useAuthContext();
  const { showToast } = useToast();
  const { confirm } = useConfirm();
  const activeRoute = useUiStore((state) => state.activeRoute);
  const [takeoffVisited, setTakeoffVisited] = useState(false);
  useEffect(() => {if (activeRoute === APP_ROUTES.electricalTakeoff) setTakeoffVisited(true);}, [activeRoute]);
  const setActiveRoute = useUiStore((state) => state.setActiveRoute);
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);
  const [companyName, setCompanyName] = useState("Pack Electric");
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== "undefined" ? !navigator.onLine : false,
  );
  const [isMobileShellLayout, setIsMobileShellLayout] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth <= MOBILE_SHELL_MAX_WIDTH : false,
  );
  const [syncIndicator, setSyncIndicator] = useState<SyncIndicatorState>({
    pendingCount: 0,
    failedCount: 0,
    processingCount: 0,
    lastError: null,
    failedItems: [],
  });
  const [isSyncPanelOpen, setIsSyncPanelOpen] = useState(false);
  const [financeBadgeCounts, setFinanceBadgeCounts] = useState({
    review: 0,
    monthEnd: 0,
    receivablesPayables: 0,
  });
  const [correctedHours, setCorrectedHours] = useState<Record<string, string>>({});
  const [syncActionState, setSyncActionState] = useState<{
    type: "retry" | "discard";
    outboxId: string;
  } | null>(null);
  const client = getSupabaseClient(import.meta.env);
  const isFieldUser = currentUser?.user.role === "field";
  const isOwner = currentUser?.user.role === "owner";
  const canSeeFinance = currentUser
    ? currentUser.user.role === "owner" || currentUser.user.role === "office" || currentUser.user.role === "bookkeeper"
    : false;
  const workbenchService = useMemo(
    () =>
      currentUser
        ? new WorkbenchService(
            {
              orgId: currentUser.user.orgId,
              actorUserId: currentUser.user.id,
            },
            currentUser.user,
            client,
          )
        : null,
    [client, currentUser],
  );
  const fieldJobRoutePrefix = `${APP_ROUTES.fieldJobs}/`;
  const isFieldRoute = activeRoute === APP_ROUTES.field || activeRoute.startsWith(`${APP_ROUTES.field}/`);
  const navItems = isFieldUser
    ? NAV_ITEMS.filter((item) => FIELD_VISIBLE_ROUTES.includes(item.route as (typeof FIELD_VISIBLE_ROUTES)[number]))
    : NAV_ITEMS.filter((item) => item.route !== APP_ROUTES.settings || isOwner);
  const shouldUseStickyHeader = !isMobileShellLayout;

  useEffect(() => {
    const subscription = liveQuery(async () => {
      const entries = await localDb.syncQueue.filter(row => row.orgId === currentUser?.user.orgId && row.actorUserId === currentUser?.user.id).toArray();
      return {
        pendingCount: entries.filter((entry) => entry.status === "pending").length,
        failedCount: entries.filter((entry) => entry.status === "failed").length,
        processingCount: entries.filter((entry) => entry.status === "processing").length,
        lastError: entries.find((entry) => entry.status === "failed")?.lastError ?? null,
        failedItems: entries
          .filter((entry) => entry.status === "failed")
          .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
          .map((entry) => ({
            id: entry.id,
            entityType: entry.entityType,
            entityId: entry.entityId,
            operation: entry.operation,
            createdAt: entry.createdAt,
            retryCount: entry.retryCount,
            lastError: entry.lastError,
            payload: entry.payload,
          })),
      };
    }).subscribe({
      next: (value) => setSyncIndicator(value),
      error: (error) => {
        console.error("[AppShell] sync indicator subscription failed", error);
      },
    });

    return () => subscription.unsubscribe();
  }, [currentUser?.user.id, currentUser?.user.orgId]);

  useEffect(() => {
    if (!canSeeFinance) {
      setFinanceBadgeCounts({ review: 0, monthEnd: 0, receivablesPayables: 0 });
      return;
    }

    const subscription = liveQuery(async () => {
      const [
        imports,
        documents,
        arInvoices,
        apBills,
        monthlyCloses,
      ] = await Promise.all([
        localDb.importedTransactions.toArray(),
        localDb.financeDocumentIntake.toArray(),
        localDb.financeArInvoices.toArray(),
        localDb.financeApBills.toArray(),
        localDb.financeMonthlyCloses.toArray(),
      ]);

      const review = imports.filter((row) =>
        row.deletedAt === null &&
        (row.status === "new" || row.status === "needs_review" || row.receiptStatus === "missing"),
      ).length + documents.filter((document) =>
        document.deletedAt === null && (document.status === "new" || document.status === "needs_review"),
      ).length;

      const monthEnd = monthlyCloses
        .filter((close) => close.deletedAt === null && close.status !== "closed")
        .reduce((sum, close) => sum +
          close.unreconciledImportsCount +
          close.missingReceiptsCount +
          close.draftTransactionsCount +
          close.possibleDuplicatesCount +
          close.snoozedReviewItemsCount,
        0);

      const receivablesPayables = arInvoices.filter((invoice) => invoice.deletedAt === null && invoice.status === "overdue").length +
        apBills.filter((bill) => bill.deletedAt === null && bill.status === "overdue").length;

      return { review, monthEnd, receivablesPayables };
    }).subscribe({
      next: setFinanceBadgeCounts,
      error: (error) => console.error("[AppShell] finance badge subscription failed", error),
    });

    return () => subscription.unsubscribe();
  }, [canSeeFinance]);

  useEffect(() => {
    function handleResize() {
      setIsMobileShellLayout(window.innerWidth <= MOBILE_SHELL_MAX_WIDTH);
    }

    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    // Mirrors the route's theme onto <html> so portaled UI (Modal, Toast — both
    // render outside the page's own root element) still inherits the correct
    // office/field color tokens instead of silently falling back to office.
    document.documentElement.dataset.theme = isFieldRoute ? "field" : "office";
  }, [isFieldRoute]);

  useEffect(() => {
    if (!currentUser || !isMobileShellLayout) {
      return;
    }

    if (activeRoute !== APP_ROUTES.workbench) {
      return;
    }

    const hasDesktopOverride =
      typeof window !== "undefined" && window.sessionStorage.getItem(MOBILE_FIELD_DESKTOP_OVERRIDE_KEY) === "1";

    if (!hasDesktopOverride) {
      setActiveRoute(APP_ROUTES.field);
    }
  }, [activeRoute, currentUser, isMobileShellLayout, setActiveRoute]);

  useEffect(() => {
    function handleOnline() {
      setIsOffline(false);
    }

    function handleOffline() {
      setIsOffline(true);
    }

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  useEffect(() => {
    if (!currentUser) {
      return;
    }

    const isAllowedFieldRoute =
      FIELD_VISIBLE_ROUTES.includes(activeRoute as (typeof FIELD_VISIBLE_ROUTES)[number]) ||
      activeRoute.startsWith(`${APP_ROUTES.field}/`);

    if (currentUser.user.role === "field" && !isAllowedFieldRoute) {
      setActiveRoute(APP_ROUTES.workbench);
    }

    if (FINANCE_ROUTES.includes(activeRoute as (typeof FINANCE_ROUTES)[number]) && !canSeeFinance) {
      setActiveRoute(APP_ROUTES.workbench);
    }

    if (activeRoute === APP_ROUTES.settings && currentUser.user.role !== "owner") {
      setActiveRoute(APP_ROUTES.workbench);
    }

    if (activeRoute === APP_ROUTES.designSystem && currentUser.user.role !== "owner") {
      setActiveRoute(APP_ROUTES.workbench);
    }
  }, [activeRoute, canSeeFinance, currentUser, setActiveRoute]);

  useEffect(() => {
    let isMounted = true;
    const orgId = currentUser?.user.orgId ?? null;

    function buildLogoDataUrl(value: string | null | undefined): string | null {
      const trimmed = value?.trim() ?? "";
      if (!trimmed) {
        return null;
      }

      if (trimmed.startsWith("data:image/")) {
        return trimmed;
      }

      return `data:image/png;base64,${trimmed}`;
    }

    if (!orgId) {
      setLogoDataUrl(null);
      setCompanyName("Pack Electric");
      return;
    }

    const cacheKey = JSON.stringify(["branding-v1", orgId, currentUser?.user.id]);
    let generation = 0;
    async function loadBranding(force = false) {
      const request = ++generation;
      try {
        if (force) sessionStorage.removeItem(cacheKey);
        const cached = JSON.parse(sessionStorage.getItem(cacheKey) ?? "null");
        if (!force && cached && cached.expires > Date.now() && typeof cached.name === "string"
            && (cached.logo === null || typeof cached.logo === "string")) {
          setLogoDataUrl(cached.logo);
          setCompanyName(cached.name);
          return;
        }
      } catch { /* Storage may be disabled. */ }
      setLogoDataUrl(null);
      setCompanyName("Pack Electric");
      try {
        const [settings, org] = await Promise.all([
          client.from("app_settings").select("logo_b64").maybeSingle(),
          client.from("orgs").select("name").eq("id", orgId).maybeSingle(),
        ]);
        if (!isMounted || generation !== request) return;
        const logo = buildLogoDataUrl(settings.data?.logo_b64);
        const name = org.data?.name?.trim() || "Pack Electric";
        setLogoDataUrl(logo);
        setCompanyName(name);
        if (!settings.error && !org.error) {
          try {
            sessionStorage.setItem(cacheKey, JSON.stringify({ logo, name, expires: Date.now() + 300_000 }));
          } catch { /* A large logo may exceed the storage quota. */ }
        }
      } catch { /* Keep the fallback branding and retry on next load. */ }
    }

    const handleSettingsUpdated = () => {
      void loadBranding(true);
    };

    void loadBranding();
    window.addEventListener(SETTINGS_UPDATED_EVENT, handleSettingsUpdated);

    return () => {
      isMounted = false;
      window.removeEventListener(SETTINGS_UPDATED_EVENT, handleSettingsUpdated);
    };
  }, [client, currentUser?.user.orgId, currentUser?.user.id]);

  const syncPresentation = getSyncIndicatorPresentation({
    ...syncIndicator,
    isOffline,
  });
  const syncTitle = isOffline
    ? "You are offline. Some actions need a connection. Keep unsaved forms open and check that each change is saved."
    : syncIndicator.failedCount > 0
      ? syncIndicator.lastError
        ? `Sync failed: ${syncIndicator.lastError}`
        : "At least one sync item failed."
      : syncIndicator.processingCount > 0
        ? "Sync is in progress."
        : syncIndicator.pendingCount > 0
          ? `${syncIndicator.pendingCount} item${syncIndicator.pendingCount === 1 ? "" : "s"} waiting to sync.`
          : "All changes are synced.";

  async function handleRetrySyncItem(outboxId: string) {
    if (!workbenchService) {
      return;
    }

    try {
      setSyncActionState({ type: "retry", outboxId });
      await workbenchService.retrySyncItem(outboxId);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Retry failed.", "error");
    } finally {
      setSyncActionState(null);
    }
  }

  async function handleCorrectHours(outboxId: string) {
    if (!workbenchService) return;
    try {
      setSyncActionState({ type: "retry", outboxId });
      await workbenchService.correctQueuedTimeHours(outboxId, Number(correctedHours[outboxId]));
      showToast("Labour hours corrected and queued changes synced.", "success");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not correct hours.", "error");
    } finally { setSyncActionState(null); }
  }

  async function handleDiscardSyncItem(outboxId: string) {
    if (!workbenchService) {
      return;
    }

    const confirmed = await confirm({
      title: "Discard failed sync item?",
      description: "Local unsynced changes for it will be removed.",
      confirmLabel: "Discard",
      tone: "danger",
    });
    if (!confirmed) {
      return;
    }

    try {
      setSyncActionState({ type: "discard", outboxId });
      await workbenchService.discardSyncItem(outboxId);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Discard failed.", "error");
    } finally {
      setSyncActionState(null);
    }
  }

  return (
    <main
      style={{
        minHeight: "100vh",
        background: isFieldRoute ? undefined : brand.surfaceAlt,
        width: "100%",
        overflowX: "hidden",
      }}
    >
      {!isFieldRoute ? (
      <nav
        style={{
          display: "flex",
          gap: "12px",
          padding: "14px 18px",
          borderBottom: `1px solid ${brand.border}`,
          background: "#ffffff",
          position: shouldUseStickyHeader ? "sticky" : "static",
          top: shouldUseStickyHeader ? 0 : undefined,
          zIndex: shouldUseStickyHeader ? 10 : undefined,
          flexWrap: "wrap",
          alignItems: "center",
          boxShadow: "0 10px 24px rgba(23, 32, 51, 0.04)",
          width: "100%",
          overflowX: "hidden",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "12px",
            marginRight: "12px",
            minWidth: 0,
            maxWidth: isMobileShellLayout ? "100%" : undefined,
            flex: isMobileShellLayout ? "1 1 100%" : "0 1 auto",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            {logoDataUrl ? (
              <img
                src={logoDataUrl}
                alt="Pack Electric logo"
                style={{
                  height: "34px",
                  width: "auto",
                  maxWidth: "112px",
                  objectFit: "contain",
                  display: "block",
                }}
              />
            ) : (
              <div
                aria-hidden="true"
                style={{
                  width: "34px",
                  height: "34px",
                  borderRadius: "10px",
                  background: `linear-gradient(135deg, ${brand.primary}, ${brand.primaryDark})`,
                  color: "#fff",
                  display: "grid",
                  placeItems: "center",
                  fontWeight: 800,
                  fontSize: "13px",
                }}
              >
                PE
              </div>
            )}
            <div style={{ display: "grid", lineHeight: 1.05, minWidth: 0 }}>
              <strong style={{ fontSize: "17px", letterSpacing: "-0.02em", color: brand.text }}>{companyName}</strong>
              <span style={{ fontSize: "12px", color: brand.textSoft }}>Operations</span>
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setIsSyncPanelOpen(true)}
          title={syncTitle}
          style={{
            borderRadius: "999px",
            border: `1px solid ${syncPresentation.borderColor}`,
            background: syncPresentation.background,
            color: syncPresentation.color,
            padding: "8px 12px",
            fontSize: "12px",
            fontWeight: 700,
            minHeight: "36px",
            display: "inline-flex",
            alignItems: "center",
            whiteSpace: isMobileShellLayout ? "normal" : "nowrap",
            textAlign: "center",
            cursor: "pointer",
          }}
        >
          {syncPresentation.label}
        </button>
        {navItems.map((item) => {
          const isActive = activeRoute === item.route;

          return (
            <button
              key={item.route}
              onClick={() => setActiveRoute(item.route)}
              style={chipStyle(isActive)}
            >
              {item.label}
            </button>
          );
        })}
        {canSeeFinance ? (
          <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap", minWidth: 0 }}>
            <span style={{ color: brand.textSoft, fontSize: "12px", fontWeight: 800, padding: "0 2px" }}>Finance</span>
            {FINANCE_NAV_ITEMS.map((item) => {
              const isActive = activeRoute === item.route;
              const badgeCount = item.route === APP_ROUTES.financeReview
                ? financeBadgeCounts.review
                : item.route === APP_ROUTES.financeMonthlyClose
                  ? financeBadgeCounts.monthEnd
                  : item.route === APP_ROUTES.financeReceivablesPayables
                    ? financeBadgeCounts.receivablesPayables
                    : 0;

              return (
                <button
                  key={item.route}
                  onClick={() => setActiveRoute(item.route)}
                  style={chipStyle(isActive)}
                >
                  {item.label}
                  {badgeCount > 0 ? (
                    <span style={{ marginLeft: "8px", borderRadius: "999px", background: "#fff7ed", color: "#9a3412", padding: "2px 7px", fontSize: "11px" }}>
                      {badgeCount}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        ) : null}
      </nav>
      ) : null}

      {currentUser ? <OfflineFieldPanel key={currentUser.user.id} currentUser={currentUser} visible={isFieldRoute} /> : null}
      <Suspense fallback={<div role="status" style={{ padding: "24px" }}>Loading page…</div>}>
        {(takeoffVisited || activeRoute === APP_ROUTES.electricalTakeoff) && <div hidden={activeRoute !== APP_ROUTES.electricalTakeoff}><ElectricalTakeoffPage /></div>}
        {activeRoute.startsWith(fieldJobRoutePrefix) ? (
          <FieldJobPage jobId={activeRoute.slice(fieldJobRoutePrefix.length)} />
        ) : activeRoute === APP_ROUTES.leads ? (
          <LeadsPage />
      ) : activeRoute === APP_ROUTES.materials ? (
        <MaterialsPage />
      ) : activeRoute === APP_ROUTES.electricalTakeoff ? (
        null
      ) : activeRoute === APP_ROUTES.financeReview ? (
        <FinanceReviewPage />
      ) : activeRoute === APP_ROUTES.financeImports ? (
        <FinanceReviewPage initialTab="imports" />
      ) : activeRoute === APP_ROUTES.financeDocumentInbox ? (
        <FinanceReviewPage initialTab="documents" />
      ) : activeRoute === APP_ROUTES.financeReviewQueue ? (
        <FinanceReviewPage initialTab="queue" />
      ) : activeRoute === APP_ROUTES.financeMoney ? (
        <FinanceMoneyPage />
      ) : activeRoute === APP_ROUTES.financeTransactions ? (
        <FinanceMoneyPage initialTab="transactions" />
      ) : activeRoute === APP_ROUTES.financeContacts ? (
        <FinanceMoneyPage initialTab="contacts" />
      ) : activeRoute === APP_ROUTES.financeCategories ? (
        <FinanceMoneyPage initialTab="categories" />
      ) : activeRoute === APP_ROUTES.financeAccounts ? (
        <FinanceMoneyPage initialTab="accounts" />
      ) : activeRoute === APP_ROUTES.financeReceivablesPayables ? (
        <ReceivablesPayablesPage />
      ) : activeRoute === APP_ROUTES.financeAccountsReceivable ? (
        <ReceivablesPayablesPage initialTab="receivables" />
      ) : activeRoute === APP_ROUTES.financeAccountsPayable ? (
        <ReceivablesPayablesPage initialTab="payables" />
      ) : activeRoute === APP_ROUTES.financeArAging ? (
        <AgingSummaryPage type="ar" />
      ) : activeRoute === APP_ROUTES.financeApAging ? (
        <AgingSummaryPage type="ap" />
      ) : activeRoute === APP_ROUTES.financeProfitLoss ? (
        <ProfitLossPage />
      ) : activeRoute === APP_ROUTES.financeExpenseCategories ? (
        <ExpenseByCategoryPage />
      ) : activeRoute === APP_ROUTES.financeJobProfitability ? (
        <JobProfitabilityPage />
      ) : activeRoute === APP_ROUTES.financeGstSummary ? (
        <GstSummaryPage />
      ) : activeRoute === APP_ROUTES.financeReconciliation ? (
        <FinanceReconciliationPage />
      ) : activeRoute === APP_ROUTES.financeMonthlyClose ? (
        <MonthEndPage initialTab="close" />
      ) : activeRoute === APP_ROUTES.financePayrollAssist ? (
        <PayrollAssistPage />
      ) : activeRoute === APP_ROUTES.quotes ? (
        <QuotesPage />
      ) : activeRoute === APP_ROUTES.jobPerformance ? (
        <JobPerformancePage />
      ) : activeRoute === APP_ROUTES.scorecard ? (
        <ScorecardPage />
      ) : activeRoute === APP_ROUTES.financialBaseline ? (
        <BaselinePage />
      ) : activeRoute === APP_ROUTES.time ? (
        <TimePage />
        ) : activeRoute === APP_ROUTES.field ? (
          <FieldModePage />
      ) : activeRoute === APP_ROUTES.settings ? (
        <SettingsPage />
      ) : activeRoute === APP_ROUTES.designSystem ? (
        <DesignSystemPage />
      ) : activeRoute === APP_ROUTES.scheduling ? (
        <SchedulingPage />
      ) : (
        <WorkbenchPage />
      )}

      </Suspense>
      {!isFieldRoute ? (
        <Modal open={isSyncPanelOpen} onClose={() => setIsSyncPanelOpen(false)} title="Sync Status">
          <span style={{ color: brand.textSoft, fontSize: "13px" }}>{syncTitle}</span>

          {syncIndicator.failedItems.length === 0 ? (
            <div
              style={{
                border: `1px solid ${brand.border}`,
                borderRadius: "16px",
                padding: "16px",
                background: brand.surfaceAlt,
                color: brand.textSoft,
              }}
            >
              No failed sync items right now.
            </div>
          ) : (
            <div style={{ display: "grid", gap: "12px" }}>
              {syncIndicator.failedItems.map((item) => {
                const isRetrying = syncActionState?.type === "retry" && syncActionState.outboxId === item.id;
                const isDiscarding = syncActionState?.type === "discard" && syncActionState.outboxId === item.id;

                return (
                  <article
                    key={item.id}
                    style={{
                      border: "1px solid #f3c4c9",
                      borderRadius: "16px",
                      padding: "14px",
                      background: "#fff8f8",
                      display: "grid",
                      gap: "10px",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", alignItems: "start", flexWrap: "wrap" }}>
                      <div style={{ display: "grid", gap: "4px" }}>
                        <strong style={{ color: brand.text }}>
                          {item.entityType} · {item.operation}
                        </strong>
                        <span style={{ color: brand.textSoft, fontSize: "13px" }}>
                          {item.entityId}
                        </span>
                      </div>
                      <span style={{ color: brand.textSoft, fontSize: "12px" }}>
                        Retry {item.retryCount}
                      </span>
                    </div>
                    <div style={{ color: "#8f1d1d", fontSize: "13px", lineHeight: 1.45 }}>
                      {item.lastError ?? "Sync failed."}
                    </div>
                    {item.entityType === "time_entries" && item.operation === "upsert" && (
                      <div style={{ display: "grid", gap: "8px" }}>
                        <span>{String(item.payload?.description ?? "Labour")} · {String(item.payload?.date ?? "")} · Saved hours: {String(item.payload?.hours ?? "unknown")}</span>
                        <label>Correct hours (0.01–24)
                          <input type="number" min="0.01" max="24" step="0.01" value={correctedHours[item.id] ?? ""}
                            onChange={(event) => setCorrectedHours((current) => ({ ...current, [item.id]: event.target.value }))} />
                        </label>
                        <button type="button" disabled={Boolean(syncActionState) || !correctedHours[item.id]?.trim()}
                          onClick={() => void handleCorrectHours(item.id)} style={secondaryButtonStyle()}>Save corrected hours</button>
                      </div>
                    )}
                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        onClick={() => void handleRetrySyncItem(item.id)}
                        disabled={Boolean(syncActionState)}
                        style={secondaryButtonStyle()}
                      >
                        {isRetrying ? "Retrying..." : "Retry"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDiscardSyncItem(item.id)}
                        disabled={Boolean(syncActionState)}
                        style={secondaryButtonStyle()}
                      >
                        {isDiscarding ? "Discarding..." : "Discard"}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </Modal>
      ) : null}
    </main>
  );
}
