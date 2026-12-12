import { isAdministrator } from "@sales-visit/contracts";
import type {
  OperationalSummary,
  WebSchedulePage,
  NamedStockReport,
} from "@sales-visit/contracts";
import {
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  notFound,
  Outlet,
  redirect,
  useRouter,
  type SearchSchemaInput,
} from "@tanstack/react-router";

import { DashboardLayout } from "@/app/layouts/dashboard-layout";
import {
  OperationalError,
  OperationalPending,
} from "@/components/operational-state";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { LoginPage } from "@/features/auth/pages/login-page";
import { WorkspacePage } from "@/features/auth/pages/workspace-page";
import {
  ApiError,
  accountCacheKey,
  api,
  currentAccount,
  restoreSession,
  safeReturn,
} from "@/features/auth/session";
import {
  loadDirectory,
  type DirectoryKind,
} from "@/features/directory/directory-data";
import { DirectoryPage } from "@/features/directory/pages/directory-page";
import { productSearch } from "@/features/directory/product-data";
import {
  loadOutletDetail,
  loadOutletDirectory,
  validOffset,
  directorySearch,
  detailSearch,
} from "@/features/outlets/lib/outlet-data";
import { OutletDetailPage } from "@/features/outlets/pages/outlet-detail-page";
import { OutletsPage } from "@/features/outlets/pages/outlets-page";
import { loadOverview } from "@/features/overview/lib/overview-data";
import { OverviewPage } from "@/features/overview/pages/overview-page";
import {
  loadMemberDetail,
  memberDetailSearch,
  loadMaster,
  masterSearch,
} from "@/features/sales-force-management/data";
import { SalesForceDetailPage } from "@/features/sales-force-management/detail-page";
import { SalesForceManagementPage } from "@/features/sales-force-management/page";
import { ReportCompatibilityPage } from "@/features/stock-reports/pages/report-compatibility-page";
import { AssignmentsPage } from "@/features/supervisor-assignments/pages/assignments-page";
import { loadUsers, userSearch } from "@/features/user-management/data";
import { UserManagementPage } from "@/features/user-management/page";
import {
  validateVisitSearch,
  type VisitFilters,
} from "@/features/visits/lib/filter-visits";
import {
  loadSchedules,
  scheduleSearch,
  type ScheduleSearch,
} from "@/features/visits/lib/schedule-data";
import { loadVisits, loadVisit } from "@/features/visits/lib/visit-reads";
import { NewVisitPage } from "@/features/visits/pages/new-visit-page";
import {
  SchedulesPage,
  SchedulesPending,
} from "@/features/visits/pages/schedules-page";
import { VisitDetailPage } from "@/features/visits/pages/visit-detail-page";
import { VisitsPage } from "@/features/visits/pages/visits-page";

function NotFoundPage() {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>Data atau halaman tidak ditemukan</EmptyTitle>
        <EmptyDescription>
          Data atau halaman yang Anda cari tidak tersedia.
        </EmptyDescription>
      </EmptyHeader>
      <Button nativeButton={false} render={<Link to="/visits" search={{}} />}>
        Kembali ke kunjungan
      </Button>
    </Empty>
  );
}

function SessionUnavailable() {
  const router = useRouter();
  return (
    <Empty>
      <EmptyHeader role="alert">
        <EmptyTitle>Sesi belum dapat diperiksa</EmptyTitle>
        <EmptyDescription>
          Periksa koneksi lalu coba lagi. Sesi tersimpan tidak dihapus.
        </EmptyDescription>
      </EmptyHeader>
      <Button onClick={() => void router.invalidate()}>Coba lagi</Button>
    </Empty>
  );
}

async function orNotFound<T>(request: Promise<T>) {
  try {
    return await request;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) throw notFound();
    throw error;
  }
}
const visitSearch = (search: SearchSchemaInput & Partial<VisitFilters>) =>
  validateVisitSearch(search);

const rootRoute = createRootRoute({
  component: Outlet,
  notFoundComponent: NotFoundPage,
});
const dashboardRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "dashboard",
  beforeLoad: async ({ location }) => {
    const account = await restoreSession();
    if (!account)
      throw redirect({
        to: "/login",
        search: { redirect: safeReturn(location.href) },
        replace: true,
      });
    if (
      account.role === "sales_force" &&
      location.pathname !== "/workspace" &&
      !/^\/(visits|outlets|stock-reports|schedules|directory)(?:\/|$)/.test(
        location.pathname
      )
    )
      throw redirect({ to: "/workspace", replace: true });
    if (account.role !== "sales_force" && location.pathname === "/workspace")
      throw redirect({ to: "/overview", replace: true });
  },
  pendingComponent: () => <p role="status">Memeriksa sesi…</p>,
  errorComponent: SessionUnavailable,
  component: DashboardLayout,
  notFoundComponent: NotFoundPage,
});
const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/login",
  validateSearch: (search: Record<string, unknown>) => ({
    redirect: safeReturn(search.redirect),
  }),
  component: LoginPage,
});
const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  beforeLoad: () => {
    throw redirect({ to: "/overview", replace: true });
  },
});
const workspaceRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: "/workspace",
  loader: async () => {
    const summary = await api<OperationalSummary>("/dashboard/summary");
    const schedules = await api<WebSchedulePage>(
      `/schedules?weekday=${new Date(`${summary.period.today}T12:00:00+07:00`).getUTCDay() || 7}`
    );
    return { summary, schedules };
  },
  pendingComponent: OperationalPending,
  errorComponent: OperationalError,
  component: WorkspacePage,
});
const schedulesRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: "/schedules",
  validateSearch: (search: SearchSchemaInput & Partial<ScheduleSearch>) =>
    scheduleSearch(search),
  loaderDeps: ({ search }) => ({ ...search, scope: accountCacheKey() }),
  loader: ({ deps, abortController }) =>
    // loaderDeps may run before the parent has restored the session on a
    // cold load. Resolve role here, after the authenticated beforeLoad.
    loadSchedules(
      deps,
      currentAccount()?.role === "sales_force",
      abortController.signal
    ),
  pendingComponent: SchedulesPending,
  errorComponent: OperationalError,
  component: SchedulesPage,
});
const stockEntryRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: "/stock-reports/new",
  beforeLoad: () => {
    throw redirect({ to: "/visits/new", replace: true });
  },
});
const stockDetailRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: "/stock-reports/$reportId",
  loader: async ({ params, abortController }) => {
    const scope = accountCacheKey(),
      signal = abortController.signal;
    const report = await orNotFound(
      api<NamedStockReport>(
        `/stock-reports/${encodeURIComponent(params.reportId)}`,
        { signal }
      )
    );
    try {
      await api(
        `/outlets/${encodeURIComponent(report.outletId)}?view=monitoring&tab=visits`,
        { signal }
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 404)
        return { report, scope };
      throw error;
    }
    throw redirect({
      to: "/outlets/$outletId",
      params: { outletId: report.outletId },
      search: { tab: "stock" },
      replace: true,
    });
  },
  component: ReportCompatibilityPage,
  pendingComponent: OperationalPending,
  errorComponent: OperationalError,
  notFoundComponent: NotFoundPage,
});
const legacyStocksRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: "/stock-reports",
  validateSearch: (search: SearchSchemaInput & { outletId?: string }) => ({
    outletId:
      typeof search.outletId === "string" && search.outletId.length <= 256
        ? search.outletId
        : "",
  }),
  beforeLoad: async ({ search, abortController }) => {
    if (search.outletId) {
      try {
        await api(
          `/outlets/${encodeURIComponent(search.outletId)}?view=monitoring&tab=visits`,
          { signal: abortController.signal }
        );
      } catch (error) {
        if (error instanceof ApiError && error.status === 404)
          throw redirect({ to: "/outlets", search: {}, replace: true });
        throw error;
      }
      throw redirect({
        to: "/outlets/$outletId",
        params: { outletId: search.outletId },
        search: { tab: "stock" },
        replace: true,
      });
    }
    throw redirect({ to: "/outlets", search: {}, replace: true });
  },
});
const overviewRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: "/overview",
  pendingComponent: OperationalPending,
  errorComponent: OperationalError,
  loader: loadOverview,
  component: OverviewPage,
});
const visitsRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: "/visits",
  validateSearch: visitSearch,
  loaderDeps: ({ search }) => ({ ...search, scope: accountCacheKey() }),
  loader: ({ deps, abortController }) =>
    loadVisits(deps, abortController.signal),
  pendingComponent: OperationalPending,
  errorComponent: OperationalError,
  component: VisitsPage,
});
const newVisitRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: "/visits/new",
  beforeLoad: () => {
    if (currentAccount()?.role !== "sales_force")
      throw redirect({ to: "/overview", replace: true });
  },
  validateSearch: visitSearch,
  component: NewVisitPage,
});
const detailRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: "/visits/$visitId",
  validateSearch: (
    search: SearchSchemaInput &
      Partial<VisitFilters> & { submitted?: boolean; outletReturn?: string }
  ) => ({
    ...validateVisitSearch(search),
    submitted: search.submitted === true,
    outletReturn:
      typeof search.outletReturn === "string" &&
      search.outletReturn.length <= 4096
        ? search.outletReturn
        : "",
  }),
  loader: ({ params }) => orNotFound(loadVisit(params.visitId)),
  pendingComponent: OperationalPending,
  errorComponent: OperationalError,
  component: VisitDetailPage,
  notFoundComponent: NotFoundPage,
});
const directoryRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: "/directory",
  beforeLoad: ({ search }) => {
    if (search.kind === "stock-reports")
      throw redirect({
        to: "/stock-reports",
        search: { outletId: search.outletId ?? "" },
        replace: true,
      });
    if (search.kind === "sales-force") {
      if (isAdministrator(currentAccount()?.role))
        throw redirect({
          to: "/master/sales-force",
          search: { q: search.q, after: "" },
          replace: true,
        });
      throw redirect({
        to:
          currentAccount()?.role === "sales_force" ? "/workspace" : "/overview",
        replace: true,
      });
    }
  },
  validateSearch: (
    search: SearchSchemaInput & {
      kind?: DirectoryKind;
      outletId?: string;
      q?: string;
      offset?: number;
      status?: string;
      sort?: string;
      direction?: string;
      page?: number;
    }
  ) => ({
    ...(typeof search.outletId === "string" && search.outletId.length <= 256
      ? { outletId: search.outletId }
      : {}),
    kind: (["sales-force", "products", "stock-reports"].includes(
      search.kind ?? ""
    )
      ? search.kind
      : "sales-force") as DirectoryKind,
    q: typeof search.q === "string" ? search.q.slice(0, 200) : "",
    offset: validOffset(search.offset),
    ...productSearch(search),
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps, abortController }) =>
    loadDirectory(deps.kind, deps.q, deps.offset, deps, abortController.signal),
  pendingComponent: OperationalPending,
  errorComponent: OperationalError,
  component: DirectoryPage,
});

const usersRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: "/users",
  beforeLoad: () => {
    if (!isAdministrator(currentAccount()?.role))
      throw redirect({ to: "/overview", replace: true });
  },
  validateSearch: userSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadUsers(deps),
  pendingComponent: OperationalPending,
  errorComponent: OperationalError,
  component: UserManagementPage,
});

const salesForceMasterRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: "/master/sales-force",
  beforeLoad: () => {
    if (!isAdministrator(currentAccount()?.role))
      throw redirect({ to: "/overview", replace: true });
  },
  validateSearch: (
    input: SearchSchemaInput & {
      q?: string;
      after?: string;
      account?: string;
      supervisor?: string;
      outlet?: string;
      page?: number;
    }
  ) => masterSearch(input),
  loaderDeps: ({ search }) => ({ ...search, scope: accountCacheKey() }),
  loader: ({ deps, abortController }) =>
    loadMaster(masterSearch(deps), abortController.signal),
  staleTime: 0,
  gcTime: 0,
  preload: false,
  pendingComponent: OperationalPending,
  errorComponent: OperationalError,
  component: SalesForceManagementPage,
});

const salesForceDetailRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: "/master/sales-force/detail",
  beforeLoad: () => {
    if (!isAdministrator(currentAccount()?.role))
      throw redirect({ to: "/overview", replace: true });
  },
  validateSearch: memberDetailSearch,
  loaderDeps: ({ search }) => ({ ...search, scope: accountCacheKey() }),
  loader: ({ deps, abortController }) =>
    loadMemberDetail(deps.id, deps, abortController.signal),
  pendingComponent: OperationalPending,
  errorComponent: OperationalError,
  component: SalesForceDetailPage,
  staleTime: 0,
  gcTime: 0,
  preload: false,
});

const assignmentsRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: "/supervisor-assignments",
  component: AssignmentsPage,
});

const outletsRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: "/outlets",
  validateSearch: (search: SearchSchemaInput & Record<string, unknown>) =>
    directorySearch(search),
  loaderDeps: ({ search }) => ({ ...search, scope: accountCacheKey() }),
  staleTime: 0,
  preloadStaleTime: 0,
  gcTime: 0,
  loader: ({ deps, abortController }) =>
    loadOutletDirectory(deps, abortController.signal),
  pendingComponent: OperationalPending,
  errorComponent: OperationalError,
  component: OutletsPage,
});
const outletDetailRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: "/outlets/$outletId",
  validateSearch: (search: SearchSchemaInput & Record<string, unknown>) =>
    detailSearch(search),
  loaderDeps: ({ search }) => ({ ...search, scope: accountCacheKey() }),
  staleTime: 0,
  preloadStaleTime: 0,
  gcTime: 0,
  loader: ({ params, deps, abortController }) =>
    orNotFound(loadOutletDetail(params.outletId, deps, abortController.signal)),
  pendingComponent: OperationalPending,
  errorComponent: OperationalError,
  component: OutletDetailPage,
  notFoundComponent: NotFoundPage,
});

export const router = createRouter({
  routeTree: rootRoute.addChildren([
    indexRoute,
    loginRoute,
    dashboardRoute.addChildren([
      workspaceRoute,
      schedulesRoute,
      legacyStocksRoute,
      stockEntryRoute,
      stockDetailRoute,
      overviewRoute,
      assignmentsRoute,
      usersRoute,
      salesForceMasterRoute,
      salesForceDetailRoute,
      visitsRoute,
      newVisitRoute,
      detailRoute,
      directoryRoute,
      outletsRoute,
      outletDetailRoute,
    ]),
  ]),
  scrollRestoration: true,
  defaultStaleTime: 0,
  defaultGcTime: 0,
  defaultPreload: false,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
