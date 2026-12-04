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
import {
  loadOutletDetail,
  loadOutletDirectory,
  validOffset,
} from "@/features/outlets/lib/outlet-data";
import { OutletDetailPage } from "@/features/outlets/pages/outlet-detail-page";
import { OutletsPage } from "@/features/outlets/pages/outlets-page";
import { loadOverview } from "@/features/overview/lib/overview-data";
import { OverviewPage } from "@/features/overview/pages/overview-page";
import {
  loadMaster,
  masterSearch,
} from "@/features/sales-force-management/data";
import { SalesForceManagementPage } from "@/features/sales-force-management/page";
import { AssignmentsPage } from "@/features/supervisor-assignments/pages/assignments-page";
import { loadUsers, userSearch } from "@/features/user-management/data";
import { UserManagementPage } from "@/features/user-management/page";
import {
  validateVisitSearch,
  type VisitFilters,
} from "@/features/visits/lib/filter-visits";
import { loadVisits, loadVisit } from "@/features/visits/lib/visit-reads";
import { NewVisitPage } from "@/features/visits/pages/new-visit-page";
import { SchedulesPage } from "@/features/visits/pages/schedules-page";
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
  validateSearch: (
    search: SearchSchemaInput & { weekday?: string; after?: string; q?: string }
  ) => ({
    weekday:
      typeof search.weekday === "string" &&
      /^(today|all|[1-7])$/.test(search.weekday)
        ? search.weekday
        : "today",
    after: typeof search.after === "string" ? search.after : "",
    q: typeof search.q === "string" ? search.q.slice(0, 200) : "",
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => {
    const weekday =
      deps.weekday === "today"
        ? String(new Date(Date.now() + 7 * 3600000).getUTCDay() || 7)
        : deps.weekday;
    const q = new URLSearchParams({
      ...(weekday === "all" ? {} : { weekday }),
      ...(deps.after ? { after: deps.after } : {}),
      ...(deps.q.trim() ? { q: deps.q.trim() } : {}),
    });
    return api<WebSchedulePage>(`/schedules?${q}`);
  },
  pendingComponent: OperationalPending,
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
  beforeLoad: async ({ params }) => {
    const report = await orNotFound(
      api<NamedStockReport>(
        `/stock-reports/${encodeURIComponent(params.reportId)}`
      )
    );
    if (report.visitId)
      throw redirect({
        to: "/visits/$visitId",
        params: { visitId: report.visitId },
        replace: true,
      });
    throw redirect({ to: "/visits", hash: "historical-stock", replace: true });
  },
  pendingComponent: OperationalPending,
  errorComponent: OperationalError,
  notFoundComponent: NotFoundPage,
});
const legacyStocksRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: "/stock-reports",
  beforeLoad: () => {
    throw redirect({ to: "/visits", hash: "historical-stock", replace: true });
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
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadVisits(deps),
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
    search: SearchSchemaInput & Partial<VisitFilters> & { submitted?: boolean }
  ) => ({
    ...validateVisitSearch(search),
    submitted: search.submitted === true,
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
        to: "/visits",
        hash: "historical-stock",
        replace: true,
      });
    if (
      currentAccount()?.role === "sales_force" &&
      search.kind === "sales-force"
    )
      throw redirect({ to: "/workspace", replace: true });
  },
  validateSearch: (
    search: SearchSchemaInput & {
      kind?: DirectoryKind;
      q?: string;
      offset?: number;
    }
  ) => ({
    kind: (["sales-force", "products", "stock-reports"].includes(
      search.kind ?? ""
    )
      ? search.kind
      : "sales-force") as DirectoryKind,
    q: typeof search.q === "string" ? search.q.slice(0, 200) : "",
    offset: validOffset(search.offset),
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadDirectory(deps.kind, deps.q, deps.offset),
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
  validateSearch: masterSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadMaster(deps),
  pendingComponent: OperationalPending,
  errorComponent: OperationalError,
  component: SalesForceManagementPage,
});

const assignmentsRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: "/supervisor-assignments",
  component: AssignmentsPage,
});

const outletsRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: "/outlets",
  validateSearch: (
    search: SearchSchemaInput & { q?: string; offset?: number }
  ) => ({
    q: typeof search.q === "string" ? search.q.slice(0, 200) : "",
    offset: validOffset(search.offset),
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadOutletDirectory(deps.q, deps.offset),
  pendingComponent: OperationalPending,
  errorComponent: OperationalError,
  component: OutletsPage,
});
const outletDetailRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: "/outlets/$outletId",
  validateSearch: (
    search: SearchSchemaInput & { visitOffset?: number; reportOffset?: number }
  ) => ({
    visitOffset: validOffset(search.visitOffset),
    reportOffset: validOffset(search.reportOffset),
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ params, deps }) =>
    orNotFound(
      loadOutletDetail(params.outletId, deps.visitOffset, deps.reportOffset)
    ),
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
