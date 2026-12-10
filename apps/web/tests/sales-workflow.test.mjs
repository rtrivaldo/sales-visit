import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";
import { Window } from "happy-dom";

import { sampleSummary } from "../../../packages/contracts/tests/summary-fixture.mjs";

const window = new Window({ url: "http://localhost" });
for (const key of [
  "window",
  "document",
  "HTMLElement",
  "Element",
  "Node",
  "Event",
  "MouseEvent",
  "MutationObserver",
  "ResizeObserver",
  "HTMLInputElement",
  "sessionStorage",
])
  Object.defineProperty(globalThis, key, {
    configurable: true,
    value:
      key === "window"
        ? window
        : key === "document"
          ? window.document
          : window[key],
  });
globalThis.requestAnimationFrame = window.requestAnimationFrame.bind(window);
globalThis.cancelAnimationFrame = window.cancelAnimationFrame.bind(window);
globalThis.getComputedStyle = window.getComputedStyle.bind(window);
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { createElement, act } = await import("react");
const { createRoot } = await import("react-dom/client");
const require = createRequire(import.meta.url);
const state = (globalThis.salesWorkflow = {
  search: { outlet: "outlet-a" },
  data: {},
  navigate: [],
  invalidations: 0,
  allowed: true,
  posts: [],
});
const outlet = { id: "outlet-a", businessId: "0000123", name: "Outlet A" };
state.api = async (path, init) => {
  if (path === "/visits/entry-permission") return { allowed: state.allowed };
  if (path.startsWith("/visits/outlet-options")) {
    state.optionRequests = (state.optionRequests ?? []).concat(path);
    if (state.optionFailure) throw new Error("options unavailable");
    if (state.optionWait) return state.optionWait();
    const after = new URL(path, "http://localhost").searchParams.get("after");
    return (
      state.optionPages?.[after ?? "first"] ?? { items: [outlet], next: null }
    );
  }
  if (path === "/visits") {
    state.posts.push(init);
    return state.save();
  }
  if (path === "/auth/demo/accounts")
    return { environment: "local", items: [] };
  if (path.startsWith("/visits/export.xlsx")) {
    state.exports = (state.exports ?? []).concat(path);
    return state.exportSave();
  }
  if (path.startsWith("/outlets?")) return { items: [outlet] };
  if (path.startsWith("/products?"))
    return { items: [{ id: "product", name: "Product" }], total: 1 };
  if (path === "/stock-reports") {
    state.stockPosts = (state.stockPosts ?? []).concat(init);
    return { id: "saved-stock" };
  }
  throw new Error(`Unexpected request: ${path}`);
};
async function component(path, name) {
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL(path, import.meta.url))],
    bundle: true,
    write: false,
    format: "cjs",
    platform: "node",
    jsx: "automatic",
    external: ["react", "react/*", "react-dom", "react-dom/*"],
    tsconfig: fileURLToPath(new URL("../tsconfig.app.json", import.meta.url)),
    plugins: [
      {
        name: "boundaries",
        setup(b) {
          b.onResolve(
            { filter: /^(?:@\/features\/auth\/session|\.\.\/session)$/ },
            () => ({
              path: "session",
              namespace: "fixture",
            })
          );
          b.onResolve({ filter: /^@tanstack\/react-router$/ }, () => ({
            path: "router",
            namespace: "fixture",
          }));
          // Keep the form logic and shared schemas real; replace only the dropdown
          // primitive to make deterministic keyboard-independent value entry possible.
          b.onResolve({ filter: /\/components\/entry-select$/ }, () => ({
            path: "select",
            namespace: "fixture",
          }));
          b.onLoad(
            { filter: /.*/, namespace: "fixture" },
            ({ path: fixture }) => ({
              loader: "jsx",
              contents:
                fixture === "session"
                  ? `export const accountCacheKey=()=> 'fixture-scope'; export const useAccount=()=>({role:globalThis.salesWorkflow.role??'sales_force',demo:globalThis.salesWorkflow.demo,name:'Budi',salesForceId:'SF001'}); export const currentAccount=useAccount; export class SessionChangedError extends Error {} export class SessionExpiredError extends Error {} export const roleLabel=(r)=>({owner:'Owner',admin:'Admin',supervisor:'Supervisor',sales_force:'Sales Force'}[r]); export const api=(...a)=>globalThis.salesWorkflow.api(...a); export const ApiError = globalThis.salesWorkflow.ApiError ??= class extends Error {constructor(status,details){super('API error');this.status=status;this.details=details}};`
                  : fixture === "router"
                    ? `import {createElement} from 'react'; export const useSearch=(o)=>o?.select?o.select(globalThis.salesWorkflow.search):globalThis.salesWorkflow.search; export const useLoaderData=()=>globalThis.salesWorkflow.data; export const useNavigate=()=>async(v)=>{globalThis.salesWorkflow.navigate.push(v)}; export const useRouter=()=>({invalidate:async()=>{globalThis.salesWorkflow.invalidations++}}); export const useRouterState=(o)=>o.select({location:{...globalThis.salesWorkflow.location,search:globalThis.salesWorkflow.location?.search??globalThis.salesWorkflow.search},isLoading:false}); export const Link=({to,search,params,children,...p})=>createElement('a',{...p,href:to.replace('$visitId',params?.visitId??'')+'?'+new URLSearchParams(search)},children);`
                    : `export function EntrySelect({id,label,value,onChange,options,error}) {return <label>{label}<select id={id} value={value} onChange={e=>onChange(e.target.value)}><option value="">Pilih</option>{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>{error&&<span role="alert">{error}</span>}</label>}`,
            })
          );
        },
      },
    ],
  });
  const module = { exports: {} };
  new Function("require", "module", "exports", bundle.outputFiles[0].text)(
    require,
    module,
    module.exports
  );
  return module.exports[name];
}
const ReportHistory = await component(
  "../src/features/stock-reports/components/report-history.tsx",
  "ReportHistory"
);
const navigationFor = await component(
  "../src/app/components/navigation.ts",
  "navigationFor"
);
const UserManagementPage = await component(
  "../src/features/user-management/page.tsx",
  "UserManagementPage"
);
const DirectoryPage = await component(
  "../src/features/directory/pages/directory-page.tsx",
  "DirectoryPage"
);
const dashboardBreadcrumb = await component(
  "../src/app/components/breadcrumb-config.ts",
  "dashboardBreadcrumb"
);
const DashboardBreadcrumbs = await component(
  "../src/app/components/dashboard-breadcrumbs.tsx",
  "DashboardBreadcrumbs"
);
const NewVisitPage = await component(
  "../src/features/visits/pages/new-visit-page.tsx",
  "NewVisitPage"
);
const SchedulesPage = await component(
  "../src/features/visits/pages/schedules-page.tsx",
  "SchedulesPage"
);
const WorkspacePage = await component(
  "../src/features/auth/pages/workspace-page.tsx",
  "WorkspacePage"
);
const VisitsPage = await component(
  "../src/features/visits/pages/visits-page.tsx",
  "VisitsPage"
);
const VisitDetailPage = await component(
  "../src/features/visits/pages/visit-detail-page.tsx",
  "VisitDetailPage"
);
const validateVisitSearch = await component(
  "../src/features/visits/lib/filter-visits.ts",
  "validateVisitSearch"
);
const FieldLabel = await component(
  "../src/components/ui/field.tsx",
  "FieldLabel"
);
const ActualEntrySelect = await component(
  "../src/features/visits/components/entry-select.tsx",
  "EntrySelect"
);
const OperationalError = await component(
  "../src/components/operational-state.tsx",
  "OperationalError"
);
const RupiahInput = await component(
  "../src/features/visits/components/rupiah-input.tsx",
  "RupiahInput"
);
const tick = async (ms = 20) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
async function mount(Component, props = {}) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(createElement(Component, props)));
  return {
    container,
    rerender: async () =>
      act(async () => root.render(createElement(Component, props))),
    dispose: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}
test("central breadcrumb labels cover every dashboard route and enforce role-specific destinations", () => {
  const rows = ["owner", "admin", "supervisor", "sales_force"].flatMap((role) =>
    navigationFor(role).map((item) => [
      item.to,
      role,
      item.group,
      item.title,
      item.kind,
    ])
  );
  rows.push(
    ["/visits/private-uuid", "sales_force", "Monitoring", "Detail Kunjungan"],
    ["/outlets/private-uuid/", "supervisor", "Data/Referensi", "Detail Outlet"]
  );
  assert.equal(
    dashboardBreadcrumb("/visits", "admin").parent.title,
    "Monitoring"
  );
  assert.equal(
    dashboardBreadcrumb("/directory", "admin", "stock-reports"),
    null
  );
  assert.equal(
    dashboardBreadcrumb("/outlets", "sales_force").parent.title,
    "Data/Referensi"
  );
  for (const [path, role, parent, title, kind] of rows) {
    const page = dashboardBreadcrumb(path, role, kind);
    assert.equal(page?.title, title, path);
    assert.equal(page?.parent?.title, parent, path);
    assert.doesNotMatch(page.title, /private-uuid/);
    assert.equal(page.parent.to, undefined); // groups have no arbitrary destination
    if (page.list)
      assert.ok(dashboardBreadcrumb(page.list.to, role, page.list.kind));
  }
  for (const role of ["owner", "admin", "supervisor", "sales_force"]) {
    for (const path of ["/visits", "/visits/uuid", "/outlets", "/outlets/uuid"])
      assert.ok(dashboardBreadcrumb(path, role));
  }
  for (const role of ["sales_force", "supervisor"]) {
    for (const path of [
      "/users",
      "/master/sales-force",
      "/supervisor-assignments",
    ])
      assert.equal(dashboardBreadcrumb(path, role), null);
  }
  for (const path of ["/workspace", "/visits/new", "/stock-reports/new"])
    assert.equal(dashboardBreadcrumb(path, "admin"), null);
  assert.equal(dashboardBreadcrumb("/overview", "sales_force"), null);
  assert.equal(
    dashboardBreadcrumb("/directory", "sales_force", "sales-force"),
    null
  );
  assert.equal(dashboardBreadcrumb("/visits/uuid/edit", "admin"), null);
  assert.equal(dashboardBreadcrumb("/login", "admin"), null);
  assert.equal(dashboardBreadcrumb("/visits", undefined), null);
});
test("breadcrumb UI follows navigation, preserves visit filters and links stock details to the authorized list", async () => {
  state.role = "sales_force";
  state.search = {};
  state.location = {
    pathname: "/visits/private-uuid",
    search: { q: "00012", offset: "25" },
  };
  const view = await mount(DashboardBreadcrumbs);
  assert.match(
    view.container.textContent,
    /MonitoringDaftar KunjunganDetail Kunjungan/
  );
  assert.equal(
    view.container.querySelector('[aria-current="page"]').textContent,
    "Detail Kunjungan"
  );
  assert.ok(
    view.container.querySelector('[data-slot="breadcrumb-separator"] svg')
  );
  assert.match(
    view.container.querySelector("a").getAttribute("href"),
    /q=00012/
  );
  assert.doesNotMatch(view.container.textContent, /private-uuid/);
  state.location = {
    pathname: "/stock-reports/another-private-id",
    search: {},
  };
  await view.rerender();
  assert.equal(view.container.textContent, "");
  assert.equal(
    view.container.querySelector("a"),
    null,
    "legacy stock routes redirect before rendering a standalone breadcrumb"
  );
  state.location = { pathname: "/workspace", search: {} };
  await view.rerender();
  assert.equal(view.container.textContent, "Ruang kerjaDashboard");
  assert.equal(view.container.querySelector("a"), null);
  state.location = { pathname: "/users", search: {} };
  await view.rerender();
  assert.equal(view.container.textContent, "");
  state.role = "admin";
  state.demo = { environment: "local", writable: true };
  await view.rerender();
  assert.equal(view.container.textContent, "AdministrasiPengguna & Akses");
  assert.equal(view.container.querySelector("a"), null);
  state.role = "sales_force";
  state.demo = undefined;
  await view.rerender();
  assert.equal(view.container.textContent, "");
  await view.dispose();
});

async function input(control, value) {
  assert.ok(control);
  await act(async () => {
    const proto =
      control.tagName === "SELECT"
        ? window.HTMLSelectElement.prototype
        : window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(control, value);
    control.dispatchEvent(
      new window.Event(control.tagName === "SELECT" ? "change" : "input", {
        bubbles: true,
      })
    );
  });
}
async function submit(view) {
  await act(async () =>
    view.container
      .querySelector("form")
      .dispatchEvent(
        new window.Event("submit", { bubbles: true, cancelable: true })
      )
  );
}
async function fill(view) {
  for (const element of view.container.querySelectorAll(
    'input[inputmode="numeric"]'
  ))
    await input(element, "0");
  await input(view.container.querySelector("#reportingWeek"), "1");
  for (const id of ["isCvmActive", "isVoiceActive", "isDigitalActive"])
    await input(view.container.querySelector("#" + id), "N");
}
test("dedicated report form validates, retains failed input, retries the same idempotency key and redirects only after persistence", async () => {
  state.search = { outlet: "outlet-a" };
  state.allowed = true;
  state.posts = [];
  state.navigate = [];
  const view = await mount(NewVisitPage);
  await tick(300);
  assert.match(view.container.textContent, /0000123 — Outlet A/);
  assert.equal(view.container.querySelector("#outlet-search"), null);
  assert.doesNotMatch(
    view.container.textContent,
    /Cari ID atau Nama Outlet|\(wajib\)/
  );
  assert.equal(view.container.querySelector("#visitedAt").required, true);
  assert.match(view.container.textContent, /Tanggal dan waktu dalam WIB/);
  assert.equal(view.container.querySelector("#outlet").value, "outlet-a");
  assert.doesNotMatch(
    view.container.textContent,
    /produk laporan stok|Tambahkan produk/i
  );
  await submit(view);
  assert.equal(state.posts.length, 0);
  assert.match(view.container.textContent, /Pilih Ya atau Tidak/);
  await fill(view);
  await input(view.container.querySelector("#totalPurchase"), "-1");
  await submit(view);
  assert.equal(state.posts.length, 0);
  await input(view.container.querySelector("#totalPurchase"), "0");
  state.save = async () => {
    throw new Error("network");
  };
  await submit(view);
  assert.match(view.container.textContent, /belum dapat dipastikan/);
  assert.equal(view.container.querySelector("#totalPurchase").value, "0");
  assert.equal(state.navigate.length, 0);
  let confirm;
  state.save = () =>
    new Promise((r) => {
      confirm = r;
    });
  await submit(view);
  assert.equal(
    view.container.querySelector('button[type="submit"]').disabled,
    true
  );
  await submit(view);
  assert.equal(state.posts.length, 2);
  assert.equal(
    state.posts[0].headers["Idempotency-Key"],
    state.posts[1].headers["Idempotency-Key"]
  );
  assert.equal(state.posts[0].body, state.posts[1].body);
  const body = JSON.parse(state.posts[0].body);
  assert.equal(body.outletId, "outlet-a");
  assert.equal(body.totalPurchase, 0);
  assert.equal(body.isCvmActive, false);
  assert.equal(body.salesForceId, undefined);
  assert.equal(body.stockReport, undefined);
  assert.equal(
    body.visitedAt,
    new Date(
      `${view.container.querySelector("#visitedAt").value}:00+07:00`
    ).toISOString()
  );
  await act(async () => confirm({ id: "saved-visit" }));
  await tick();
  assert.equal(state.navigate[0].to, "/visits/$visitId");
  assert.equal(state.navigate[0].params.visitId, "saved-visit");
  assert.equal(state.invalidations, 1);
  await view.dispose();
});
test("both currency fields regroup generic input events and submit unchanged numeric contracts", async () => {
  state.search = { outlet: "outlet-a" };
  state.allowed = true;
  state.posts = [];
  state.navigate = [];
  state.save = async () => ({ id: "money-visit" });
  const view = await mount(NewVisitPage);
  try {
    await tick(300);
    await fill(view);
    for (const [id, digits, display] of [
      ["digiposBalance", "1000000", "1.000.000"],
      ["totalPurchase", "10000000", "10.000.000"],
    ]) {
      const field = view.container.querySelector("#" + id);
      await input(field, "");
      for (const digit of digits) await input(field, field.value + digit);
      assert.equal(field.value, display);
      assert.equal(field.type, "text");
    }
    const total = view.container.querySelector("#totalPurchase");
    await input(total, "9007199254740992");
    await submit(view);
    assert.equal(state.posts.length, 0, "overflow remains invalid");
    await input(total, "10000000");
    await submit(view);
    assert.equal(state.posts.length, 1);
    const body = JSON.parse(state.posts[0].body);
    assert.equal(body.digiposBalance, 1000000);
    assert.equal(body.totalPurchase, 10000000);
    assert.equal(typeof body.totalPurchase, "number");
  } finally {
    await view.dispose();
  }
});
test("assigned outlet selector loads every page, keeps string IDs and refuses unauthorized schedule preselection", async () => {
  state.allowed = true;
  state.posts = [];
  state.optionRequests = [];
  const many = Array.from({ length: 125 }, (_, i) => ({
    id: String(i + 1).padStart(5, "0"),
    businessId: String(i + 1).padStart(7, "0"),
    name: `Outlet ${i + 1}`,
  }));
  state.optionPages = {
    first: { items: many.slice(0, 100), next: "00100" },
    "00100": { items: [many[99], ...many.slice(100)], next: null },
  };
  state.search = { outlet: "00125" };
  const view = await mount(NewVisitPage);
  await tick();
  const select = view.container.querySelector("#outlet");
  assert.equal(select.options.length, 126); // placeholder + 125 unique options
  assert.equal(select.value, "00125");
  assert.match(select.textContent, /0000125 — Outlet 125/);
  assert.deepEqual(state.optionRequests, [
    "/visits/outlet-options",
    "/visits/outlet-options?after=00100",
  ]);
  state.search = { outlet: "exclusive-to-another-sf" };
  await view.rerender();
  await tick();
  assert.equal(select.value, "");
  assert.doesNotMatch(select.textContent, /exclusive-to-another-sf/);
  assert.match(view.container.textContent, /tidak lagi ditugaskan/);
  assert.equal(
    view.container.querySelector('button[type="submit"]').disabled,
    true
  );
  await submit(view);
  assert.equal(state.posts.length, 0);
  await view.dispose();
  state.optionPages = undefined;
});

test("outlet selector has loading, empty and recoverable error states without a standalone refresh", async () => {
  state.allowed = true;
  state.search = {};
  let release;
  state.optionWait = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const view = await mount(NewVisitPage);
  await tick();
  assert.match(view.container.textContent, /Memuat outlet yang ditugaskan/);
  assert.equal(
    view.container.querySelector('button[type="submit"]').disabled,
    true
  );
  await act(async () => release({ items: [], next: null }));
  await tick();
  state.optionWait = null;
  assert.match(
    view.container.textContent,
    /Belum ada outlet yang ditugaskan kepada Anda/
  );
  assert.equal(
    view.container.querySelector('button[type="submit"]').disabled,
    true
  );
  await view.dispose();
  state.optionFailure = true;
  const failed = await mount(NewVisitPage);
  await tick();
  assert.match(
    failed.container.textContent,
    /Daftar outlet belum dapat dimuat/
  );
  state.optionFailure = false;
  await act(async () =>
    [...failed.container.querySelectorAll("button")]
      .find((b) => b.textContent === "Coba lagi")
      .click()
  );
  await tick();
  assert.match(failed.container.textContent, /0000123 — Outlet A/);
  assert.equal(failed.container.querySelector("#outlet").value, "");
  await failed.dispose();
  state.search = { outlet: "outlet-a" };
  state.posts = [];
  const revoked = await mount(NewVisitPage);
  await tick();
  await fill(revoked);
  state.save = async () => {
    state.optionPages = { first: { items: [], next: null } };
    throw new state.ApiError(404);
  };
  await submit(revoked);
  await tick();
  assert.equal(state.posts.length, 1);
  assert.match(revoked.container.textContent, /tidak lagi ditugaskan/);
  assert.equal(revoked.container.querySelector("#totalPurchase").value, "0");
  assert.equal(
    revoked.container.querySelector('button[type="submit"]').disabled,
    true
  );
  await revoked.dispose();
  state.optionPages = undefined;
});

test("required labels use a semantic destructive asterisk; optional selects and request retry stay available", async () => {
  const required = await mount(FieldLabel, {
    children: "Outlet",
    required: true,
  });
  assert.equal(required.container.textContent, "Outlet *");
  assert.equal(
    required.container.querySelector('[aria-hidden="true"]').textContent,
    "*"
  );
  assert.ok(required.container.querySelector(".text-destructive"));
  assert.ok(required.container.querySelector(".text-foreground"));
  await required.dispose();
  const optional = await mount(ActualEntrySelect, {
    id: "optional",
    label: "Tampilan jadwal",
    required: false,
    value: "",
    options: [],
    onChange: () => {},
  });
  assert.doesNotMatch(optional.container.textContent, /\*/);
  assert.notEqual(
    optional.container.querySelector("#optional").getAttribute("aria-required"),
    "true"
  );
  await optional.dispose();
  const requiredSelect = await mount(ActualEntrySelect, {
    id: "required",
    label: "Outlet",
    value: "",
    options: [],
    onChange: () => {},
  });
  assert.match(requiredSelect.container.textContent, /Outlet \*/);
  assert.equal(
    requiredSelect.container
      .querySelector("#required")
      .getAttribute("aria-required"),
    "true"
  );
  await requiredSelect.dispose();
  const before = state.invalidations;
  const retry = await mount(OperationalError);
  await act(async () => retry.container.querySelector("button").click());
  assert.equal(state.invalidations, before + 1);
  await retry.dispose();
  const files = readdirSync(new URL("../src/", import.meta.url), {
    recursive: true,
  }).filter((p) => /\.[tj]sx?$/.test(p));
  for (const file of files)
    assert.doesNotMatch(
      readFileSync(
        new URL(`../src/${file.replaceAll("\\", "/")}`, import.meta.url),
        "utf8"
      ),
      /Perbarui data|OperationalRefresh|\(wajib\)/,
      file
    );
  assert.match(
    readFileSync(
      new URL(
        "../src/features/visits/pages/new-visit-page.tsx",
        import.meta.url
      ),
      "utf8"
    ),
    /router\.invalidate\(\)/
  );
});

test("demo form previews without POST or a false success", async () => {
  state.search = { outlet: "outlet-a" };
  state.allowed = false;
  state.posts = [];
  state.navigate = [];
  const view = await mount(NewVisitPage);
  await tick(300);
  await fill(view);
  await submit(view);
  assert.match(view.container.textContent, /Demo Mode hanya baca/);
  assert.equal(state.posts.length, 0);
  assert.equal(state.navigate.length, 0);
  await view.dispose();
});
test("optional Stock Report uses one Visit submission, rejects empty items and derives the link without duplicate outlet/account selectors", async () => {
  state.allowed = true;
  state.role = "sales_force";
  state.search = { outlet: "outlet-a" };
  state.posts = [];
  state.stockPosts = [];
  state.save = async () => ({ id: "combined" });
  const before = state.invalidations,
    view = await mount(NewVisitPage);
  await tick(300);
  await fill(view);
  assert.equal(view.container.querySelector("#stock-visit"), null);
  assert.equal(view.container.querySelector("#stock-outlet"), null);
  assert.equal(view.container.querySelector('input[id^="quantity-"]'), null);
  await act(async () => view.container.querySelector("#include-stock").click());
  await tick(1);
  await submit(view);
  assert.equal(state.posts.length, 0);
  assert.match(view.container.textContent, /Tambahkan minimal satu produk/);
  await act(async () =>
    [...view.container.querySelectorAll("button")]
      .find((b) => /Tambah produk/.test(b.textContent))
      .click()
  );
  await act(async () =>
    view.container.querySelector('button[id^="product-"]').click()
  );
  await act(async () => document.querySelector('[role="option"]').click());
  const quantity = view.container.querySelector('input[id^="quantity-"]');
  for (const invalid of ["", "-1", "1.5", "1e3", "9007199254740992"]) {
    await input(quantity, invalid);
    await submit(view);
    assert.equal(
      state.posts.length,
      0,
      `quantity ${JSON.stringify(invalid)} must not submit`
    );
    assert.match(
      view.container.textContent,
      /Isi bilangan bulat nol atau lebih/
    );
  }
  await input(quantity, "0");
  await submit(view);
  assert.equal(state.posts.length, 1);
  assert.equal(state.stockPosts.length, 0);
  const data = JSON.parse(state.posts[0].body);
  assert.deepEqual(data.stockReport.items, [
    { productId: "product", quantity: 0 },
  ]);
  assert.equal(data.stockReport.visitId, undefined);
  assert.equal(data.stockReport.outletId, undefined);
  assert.equal(data.stockReport.reporterSalesForceId, undefined);
  assert.equal(state.invalidations, before + 1);
  assert.equal(state.navigate.at(-1).params.visitId, "combined");
  await view.dispose();
});

test("schedule actions preserve the opaque outlet key and link completed records to authorized details", async () => {
  state.location = { pathname: "/schedules" };
  state.search = {
    weekday: "today",
    q: "",
    after: "",
    status: "all",
    salesForceId: "",
  };
  state.data = {
    today: "2026-11-27",
    weekday: 5,
    scope: "fixture-scope",
    total: 2,
    page: 1,
    pageSize: 50,
    days: [{ weekday: 5, total: 2, completed: 1 }],
    next: null,
    items: [
      {
        id: "s1",
        weekday: 5,
        outletId: "outlet-a",
        outletName: "Outlet A",
        outletBusinessId: "0000123",
        applicableDate: "2026-11-27",
        completedVisitId: null,
      },
      {
        id: "s2",
        weekday: 5,
        outletId: "outlet-b",
        outletName: "Outlet B",
        applicableDate: "2026-11-27",
        completedVisitId: "visit-b",
      },
    ],
  };
  const view = await mount(SchedulesPage);
  const links = [...view.container.querySelectorAll("a")];
  assert.ok(
    links.some(
      (a) =>
        a.textContent === "Buat laporan" &&
        a.getAttribute("href") === "/visits/new?outlet=outlet-a"
    )
  );
  assert.ok(
    links.some(
      (a) =>
        a.textContent === "Lihat laporan" &&
        a.getAttribute("href") === "/visits/visit-b?"
    )
  );
  assert.match(view.container.textContent, /0000123/);
  await view.dispose();
});
test("dashboard renders distinct monthly outlets, current completion progress and all workflow actions", async () => {
  const summary = sampleSummary();
  state.data = { summary, schedules: { items: [], next: null } };
  const view = await mount(WorkspacePage);
  assert.equal(view.container.querySelector("progress").value, 62.5);
  const cards = [...view.container.querySelectorAll('[data-slot="card"]')];
  assert.ok(
    cards.some((c) => /Outlet unik dikunjungi bulan ini18/.test(c.textContent))
  );
  assert.ok(cards.some((c) => /Kunjungan bulan ini24/.test(c.textContent)));
  for (const title of [
    "Buat Laporan Kunjungan",
    "Jadwal Kunjungan",
    "Daftar Kunjungan",
    "Daftar Outlet",
  ])
    assert.match(view.container.textContent, new RegExp(title));
  await view.dispose();
});
test("history retains range filters through pagination and offers a clear reset; legacy detail never fabricates zero", async () => {
  state.search = validateVisitSearch({
    dateFrom: "2026-11-01",
    dateTo: "2026-11-27",
    reportingWeek: "2",
    reportingMonth: "11",
    reportingYear: "2026",
  });
  const visit = {
    id: "legacy",
    outletId: "outlet-a",
    salesForceId: "SF001",
    visitedAt: "2026-11-27T02:00:00Z",
    submissionChannel: "web",
    outlet,
    member: { id: "SF001", name: "Budi" },
    stockReportCount: 0,
    stockReports: [],
  };
  state.data = {
    scope: "fixture-scope",
    offset: 0,
    items: [visit],
    total: 30,
    members: { items: [], total: 0 },
    outlets: { items: [outlet], total: 1 },
  };
  state.navigate = [];
  const history = await mount(VisitsPage);
  assert.equal(
    history.container.querySelector("#dateFrom").value,
    "2026-11-01"
  );
  await act(async () =>
    [...history.container.querySelectorAll("button")]
      .find((b) => b.getAttribute("aria-label") === "Halaman berikutnya")
      .click()
  );
  const updated = state.navigate.at(-1).search(state.search);
  assert.equal(updated.offset, "25");
  assert.equal(updated.reportingWeek, "2");
  assert.equal(updated.dateTo, "2026-11-27");
  await act(async () =>
    [...history.container.querySelectorAll("button")]
      .find((b) => b.textContent === "Hapus filter")
      .click()
  );
  assert.deepEqual(state.navigate.at(-1).search, {});
  await history.dispose();
  state.data = visit;
  const detail = await mount(VisitDetailPage);
  assert.match(
    detail.container.textContent,
    /belum tersedia pada laporan lama/
  );
  assert.doesNotMatch(detail.container.textContent, /Rp 0/);
  assert.match(detail.container.textContent, /0000123/);
  await detail.dispose();
});
test("user management actions share a horizontal capability-aware row and directory navigation remains in the sidebar", async () => {
  state.role = "admin";
  state.demo = { environment: "local", writable: true };
  state.search = { after: "", pendingAfter: "", status: "" };
  state.data = {
    pending: { items: [], next: null },
    users: { items: [], next: null },
  };
  const users = await mount(UserManagementPage);
  await tick();
  const actions = users.container.querySelector('[data-slot="user-actions"]');
  assert.ok(actions);
  assert.ok(actions.classList.contains("flex"));
  assert.ok(actions.classList.contains("flex-wrap"));
  assert.deepEqual(
    [...actions.querySelectorAll("button")].map((b) => b.textContent),
    ["Import Pengguna", "Tambah Akun Demo"]
  );
  state.demo = { environment: "local", writable: false };
  await users.rerender();
  assert.equal(
    users.container.querySelector('[data-slot="user-actions"]'),
    null
  );
  assert.ok(users.container.querySelector("#user-status"));
  await users.dispose();
  state.demo = undefined;
  state.search = {
    kind: "products",
    q: "",
    offset: 0,
    status: "all",
    sort: "name",
    direction: "asc",
    page: 1,
  };
  state.data = {
    scope: "fixture-scope",
    products: {
      items: [
        { id: "p", name: "Produk", active: true, updatedAt: null, revision: 0 },
      ],
      total: 1,
      page: 1,
    },
  };
  const directory = await mount(DirectoryPage);
  assert.equal(
    directory.container.querySelector('nav[aria-label="Jenis data"]'),
    null
  );
  assert.ok(directory.container.querySelector("#product-search"));
  assert.match(directory.container.textContent, /Produk/);
  assert.ok(
    [...directory.container.querySelectorAll("button")].some(
      (b) => b.textContent === "Tambah Produk"
    )
  );
  assert.equal(
    navigationFor("admin").filter((i) => i.kind === "products").length,
    1
  );
  state.role = "sales_force";
  state.search = { kind: "stock-reports", q: "", offset: 0 };
  state.data = { references: null, records: { items: [], total: 0 } };
  await directory.rerender();
  assert.doesNotMatch(directory.container.textContent, /Buat Laporan Stok/);
  assert.ok(
    navigationFor("sales_force").every(
      (i) => i.to !== "/stock-reports/new" && i.kind !== "stock-reports"
    )
  );
  assert.equal(
    directory.container.querySelector('nav[aria-label="Jenis data"]'),
    null
  );
  await directory.dispose();
});

test("Excel export preserves all active filters, excludes pagination, prevents concurrent requests and handles errors/empty results", async () => {
  state.role = "sales_force";
  state.demo = { environment: "local", writable: false };
  state.exports = [];
  state.navigate = [];
  state.search = validateVisitSearch({
    q: "Rupiah",
    member: "SF001",
    outlet: "outlet-a",
    channel: "web",
    stock: "with",
    date: "2026-11-11",
    dateFrom: "2026-11-01",
    dateTo: "2026-11-30",
    reportingWeek: "2",
    reportingMonth: "11",
    reportingYear: "2026",
    offset: "25",
    sort: "stockReportCount",
    direction: "asc",
  });
  state.data = {
    scope: "fixture-scope",
    offset: 25,
    items: [],
    total: 30,
    members: { items: [{ id: "SF001", name: "Budi" }], total: 1 },
    outlets: { items: [outlet], total: 1 },
  };
  let release;
  state.exportSave = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const oldCreate = URL.createObjectURL,
    oldClick = window.HTMLAnchorElement.prototype.click;
  const downloads = [];
  URL.createObjectURL = () => "blob:export-test";
  window.HTMLAnchorElement.prototype.click = function () {
    downloads.push(this.download);
  };
  const view = await mount(VisitsPage);
  const button = () =>
    [...view.container.querySelectorAll("button")].find((b) =>
      /Export Excel|Mengekspor/.test(b.textContent)
    );
  await act(async () => button().click());
  assert.equal(button().disabled, true);
  await act(async () => button().click());
  assert.equal(state.exports.length, 1);
  const query = new URL(state.exports[0], "https://example.test").searchParams;
  assert.equal(query.get("offset"), null);
  assert.equal(query.get("limit"), null);
  assert.equal(query.get("view"), null);
  assert.equal(query.get("sort"), null);
  assert.equal(query.get("direction"), null);
  for (const [key, value] of Object.entries({
    q: "Rupiah",
    salesForceId: "SF001",
    outletId: "outlet-a",
    channel: "web",
    stock: "with",
    date: "2026-11-11",
    dateFrom: "2026-11-01",
    dateTo: "2026-11-30",
    reportingWeek: "2",
    reportingMonth: "11",
    reportingYear: "2026",
  }))
    assert.equal(query.get(key), value);
  await act(async () =>
    release({
      blob: new Blob(["synthetic fixture"], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }),
      filename: "laporan-kunjungan-2026-11.xlsx",
    })
  );
  await tick();
  assert.deepEqual(downloads, ["laporan-kunjungan-2026-11.xlsx"]);
  assert.match(view.container.textContent, /berhasil diekspor/);
  assert.equal(state.navigate.length, 0);
  state.exportSave = async () => {
    throw new state.ApiError(413, {
      error: "Persempit filter untuk mengekspor.",
    });
  };
  await act(async () => button().click());
  await tick();
  assert.match(view.container.textContent, /Persempit filter/);
  const count = state.exports.length;
  state.data = { ...state.data, total: 0 };
  await view.rerender();
  await act(async () => button().click());
  assert.equal(state.exports.length, count);
  assert.match(view.container.textContent, /Tidak ada laporan kunjungan/);
  await view.dispose();
  URL.createObjectURL = oldCreate;
  window.HTMLAnchorElement.prototype.click = oldClick;
  state.demo = undefined;
});

test("Rupiah input formats zero and grouped amounts but does not repair malformed or fractional pastes", async () => {
  let value = "";
  const view = await mount(RupiahInput, {
    id: "money",
    value: "",
    onValueChange: (v) => {
      value = v;
    },
  });
  const control = view.container.querySelector("input");
  await input(control, "0");
  assert.equal(value, "0");
  await input(control, "Rp 1.234.567");
  assert.equal(value, "1234567");
  await input(control, "1,5");
  assert.equal(value, "1,5");
  await input(control, "abc100");
  assert.equal(value, "abc100");
  await view.dispose();
});

const managementUserFixture = (role) => ({
  id: role,
  displayName: `Protected ${role}`,
  telegramUserId: role === "owner" ? "1" : "2",
  status: "active",
  role,
  salesForceId: null,
  salesForceName: null,
  createdAt: 1,
});
test("Owner sees protected administrative management; Admin cannot control an Owner", async () => {
  state.role = "owner";
  state.demo = undefined;
  state.search = { q: "", after: "", pendingAfter: "", status: "" };
  state.data = {
    pending: { items: [], next: null },
    users: {
      items: [managementUserFixture("owner"), managementUserFixture("admin")],
      next: null,
    },
  };
  const view = await mount(UserManagementPage);
  const row = (role) =>
    [...view.container.querySelectorAll("tbody tr")].find((r) =>
      r.textContent.includes(`Protected ${role}`)
    );
  assert.equal(row("admin").querySelectorAll("button").length, 2);
  assert.equal(row("owner").querySelectorAll("button").length, 2);
  assert.match(row("owner").textContent, /Owner/);
  assert.deepEqual(navigationFor("owner"), navigationFor("admin"));
  state.role = "admin";
  await view.rerender();
  assert.equal(row("owner").querySelectorAll("button").length, 0);
  assert.equal(row("admin").querySelectorAll("button").length, 0);
  await view.dispose();
  state.role = "sales_force";
});

const historyReportFixture = (n) => ({
  id: `report-${n}`,
  outletId: "outlet-a",
  reporterSalesForceId: "SF001",
  visitId: "visit-a",
  reportedAt: "2026-11-01T00:00:00Z",
  submissionChannel: "web",
  items: [
    { productId: "p", quantity: n, product: { id: "p", name: "Produk" } },
  ],
});
test("visit stock section reaches every linked report with complete quantities and no unrelated query", async () => {
  const old = state.api,
    calls = [];
  state.api = async (path) => {
    calls.push(path);
    return {
      items: Array.from({ length: 5 }, (_, n) => historyReportFixture(n + 100)),
      total: 105,
    };
  };
  try {
    const view = await mount(ReportHistory, {
      visitId: "visit-a",
      initial: Array.from({ length: 100 }, (_, n) => historyReportFixture(n)),
    });
    assert.equal(
      view.container.querySelectorAll('[data-slot="card"]').length,
      100
    );
    await act(async () =>
      [...view.container.querySelectorAll("button")]
        .find((b) => /Muat laporan berikutnya/.test(b.textContent))
        .click()
    );
    assert.equal(
      view.container.querySelectorAll('[data-slot="card"]').length,
      105
    );
    assert.match(view.container.textContent, /report-104/);
    assert.match(view.container.textContent, /104/);
    assert.equal(view.container.querySelector("button"), null);
    assert.equal(calls.length, 1);
    const query = new URL(calls[0], "http://localhost").searchParams;
    assert.equal(query.get("visitId"), "visit-a");
    assert.equal(query.get("offset"), "100");
    assert.equal(query.has("outletId"), false);
    await view.dispose();
  } finally {
    state.api = old;
  }
});
