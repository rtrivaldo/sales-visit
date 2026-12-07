import { Link, useRouterState, useSearch } from "@tanstack/react-router";

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { useAccount } from "@/features/auth/session";
import { directoryReturn } from "@/features/outlets/lib/outlet-data";
import { validateVisitSearch } from "@/features/visits/lib/filter-visits";

import { dashboardBreadcrumb } from "./breadcrumb-config";

export function DashboardBreadcrumbs() {
  const location = useRouterState({ select: (state) => state.location });
  const account = useAccount();
  const kind = useSearch({
    from: "/dashboard/directory",
    shouldThrow: false,
    select: (search) => search.kind,
  });
  const page = dashboardBreadcrumb(location.pathname, account?.role, kind);
  if (!page) return null;
  const list = page.list;
  return (
    <Breadcrumb className="min-w-0">
      <BreadcrumbList className="flex-nowrap">
        <BreadcrumbItem className="min-w-0 shrink">
          <span className="truncate" title={page.parent.title}>
            {page.parent.title}
          </span>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        {list && (
          <>
            <BreadcrumbItem className="min-w-0 shrink">
              <BreadcrumbLink
                className="truncate"
                title={list.title}
                render={
                  <Link
                    to={list.to}
                    search={
                      list.kind
                        ? { kind: list.kind }
                        : list.to === "/visits"
                          ? validateVisitSearch(location.search)
                          : list.to === "/outlets"
                            ? directoryReturn(
                                typeof location.search.directory === "string"
                                  ? location.search.directory
                                  : ""
                              )
                            : {}
                    }
                  />
                }
              >
                {list.title}
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
          </>
        )}
        <BreadcrumbItem className="min-w-0">
          <BreadcrumbPage className="truncate" title={page.title}>
            {page.title}
          </BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  );
}
