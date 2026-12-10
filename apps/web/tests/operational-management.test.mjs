import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";
import { Window } from "happy-dom";
const window = new Window({ url: "http://localhost" });
for (const key of [
  "window",
  "document",
  "HTMLElement",
  "HTMLInputElement",
  "HTMLButtonElement",
  "Element",
  "Node",
  "Event",
  "MouseEvent",
  "PointerEvent",
  "KeyboardEvent",
  "MutationObserver",
  "ResizeObserver",
  "DOMRect",
  "navigator",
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
globalThis.getComputedStyle = window.getComputedStyle.bind(window);
globalThis.requestAnimationFrame = window.requestAnimationFrame.bind(window);
globalThis.cancelAnimationFrame = window.cancelAnimationFrame.bind(window);
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { createElement: h, act } = await import("react"),
  { createRoot } = await import("react-dom/client");
const f = (globalThis.managementUI = {
  scope: "real:owner:1",
  account: { role: "owner" },
  data: {},
  search: {},
  navigate: [],
  api: async () => ({ items: [], next: null }),
  invalidations: 0,
});
async function load(entry) {
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL(entry, import.meta.url))],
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
          b.onResolve({ filter: /features\/auth\/session$/ }, () => ({
            path: "session",
            namespace: "fixture",
          }));
          b.onResolve({ filter: /^@tanstack\/react-router$/ }, () => ({
            path: "router",
            namespace: "fixture",
          }));
          b.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({
            loader: "jsx",
            contents:
              path === "session"
                ? `export class SessionChangedError extends Error{};export class ApiError extends Error{constructor(status,details){super('API error');this.status=status;this.details=details;}};export const accountCacheKey=()=>globalThis.managementUI.scope;export const api=(...a)=>globalThis.managementUI.api(...a);export const useAccount=()=>globalThis.managementUI.account;export const currentAccount=useAccount;`
                : `import{createElement}from'react';export const useSearch=()=>globalThis.managementUI.search;export const useLoaderData=()=>globalThis.managementUI.data;export const useRouterState=o=>o.select({isLoading:!!globalThis.managementUI.loading,location:{search:globalThis.managementUI.search}});export const useNavigate=()=>async v=>{if(typeof v.search==='function')v={...v,search:v.search(globalThis.managementUI.search)};globalThis.managementUI.navigate.push(v);globalThis.managementUI.search=v.search};export const useRouter=()=>({invalidate:async()=>{globalThis.managementUI.invalidations++}});export const Link=({children,to,search,params,...p})=>createElement('a',{...p,href:to},children);`,
          }));
        },
      },
    ],
  });
  const m = { exports: {} };
  new Function("require", "module", "exports", bundle.outputFiles[0].text)(
    createRequire(import.meta.url),
    m,
    m.exports
  );
  return m.exports;
}
const { ScheduleAssignment } = await load(
    "../src/features/visits/components/schedule-management.tsx"
  ),
  { SchedulesPage } = await load(
    "../src/features/visits/pages/schedules-page.tsx"
  ),
  { ProductManagementPage } = await load(
    "../src/features/directory/pages/product-management-page.tsx"
  ),
  { loadManagedProducts, productSearch } = await load(
    "../src/features/directory/product-data.ts"
  ),
  { loadSchedules, scheduleSearch } = await load(
    "../src/features/visits/lib/schedule-data.ts"
  );
async function mount(C, props = {}) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(h(C, props)));
  return {
    container,
    render: async () => act(async () => root.render(h(C, props))),
    close: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}
const buttons = () => [...document.querySelectorAll("button")];
const button = (text) => buttons().find((b) => b.textContent.trim() === text);
const click = async (element) => {
  assert.ok(element, "control exists");
  await act(async () => {
    // happy-dom does not perform Base UI's synthesized checkbox activation.
    // Drive the backing native input here; browser-engine journeys exercise the visible control.
    const native =
      element.getAttribute("role") === "checkbox"
        ? element.closest("label")?.querySelector('input[type="checkbox"]')
        : null;
    (native ?? element).click();
  });
};
const input = async (element, value) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value"
    ).set.call(element, value);
    element.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
};
const row = {
  id: "s1",
  salesForceId: "SF1",
  salesForceName: "Alpha",
  outletId: "o1",
  outletName: "Outlet Pertama",
  outletBusinessId: "0001",
  outletNoRs: "RS-1",
  weekday: 1,
  updatedAt: 123,
  createdAt: 100,
  applicableDate: "2026-11-02",
  completedVisitId: null,
};
function schedules(role = "owner", readonly = false) {
  f.scope = "real:" + role + ":1";
  f.account = { role, ...(readonly ? { demo: { writable: false } } : {}) };
  f.search = {
    mode: "list",
    weekday: "all",
    q: "",
    salesForceId: "",
    status: "all",
    sort: "outletName",
    direction: "asc",
    page: 1,
  };
  f.data = {
    scope: f.scope,
    today: "2026-11-04",
    weekday: 3,
    items: [row],
    days: [],
    total: 1,
    page: 1,
    pageSize: 50,
    summary: {
      totalSalesForce: 2,
      totalOutlets: 1,
      totalSchedules: 1,
      completedSchedules: 0,
      pendingSchedules: 1,
    },
  };
  f.navigate = [];
}
test("management controls are role/read-only scoped; matrix cells drill into exact Sales Force/day without changing global summaries or leaking cached accounts", async () => {
  for (const role of ["owner", "admin", "supervisor", "sales_force"]) {
    schedules(role);
    const app = await mount(SchedulesPage);
    assert.equal(!!button("Atur Jadwal"), role !== "sales_force");
    assert.equal(
      !!document.querySelector('[aria-label^="Kelola jadwal"]'),
      role !== "sales_force"
    );
    await app.close();
  }
  schedules("owner", true);
  let app = await mount(SchedulesPage);
  assert.equal(button("Atur Jadwal"), undefined);
  assert.equal(document.querySelector('[aria-label^="Kelola jadwal"]'), null);
  await app.close();
  schedules();
  f.search.mode = "workload";
  f.data.workload = {
    items: [
      { id: "SF1", name: "Alpha", days: [2, 0, 0, 0, 0, 0, 0], total: 2 },
      {
        id: "idle",
        name: "Tanpa Jadwal",
        days: [0, 0, 0, 0, 0, 0, 0],
        total: 0,
      },
    ],
    days: [2, 0, 0, 0, 0, 0, 0],
    weeklyTotal: 2,
    total: 2,
    page: 1,
  };
  app = await mount(SchedulesPage);
  assert.match(app.container.textContent, /Tanpa Jadwal/);
  assert.equal(document.querySelector("#schedule-day"), null);
  await click(
    document.querySelector(
      '[aria-label="Alpha, Senin: 2 jadwal. Lihat daftar"]'
    )
  );
  assert.equal(f.search.mode, "list");
  assert.equal(f.search.salesForceId, "SF1");
  assert.equal(f.search.weekday, "1");
  f.scope = "demo:another-user";
  await app.render();
  assert.doesNotMatch(app.container.textContent, /Outlet Pertama|Alpha/);
  await app.close();
});
test("bulk UI performs bounded page selection and preview before commit, prevents double submission, reports actual new/existing counts, and keeps internal attribution out of JSON", async () => {
  schedules("supervisor");
  const calls = [],
    notices = [];
  let finish;
  const options = Array.from({ length: 25 }, (_, i) => ({
    id: "o" + i,
    name: "Outlet " + i,
    businessId: "000" + i,
    noRs: "RS" + i,
    weekdays: i === 0 ? [1] : [],
  }));
  f.api = async (path, init) => {
    calls.push({ path, init });
    if (path.startsWith("/schedule-management/sales-force"))
      return {
        items: [{ id: "SF1", name: "Alpha", supervisorName: "Supervisor A" }],
        next: null,
      };
    if (path.startsWith("/schedule-management/outlets"))
      return { items: options, next: "o24" };
    if (path.endsWith("/preview"))
      return { requested: 100, created: 95, existing: 5 };
    if (path.endsWith("/bulk")) return new Promise((r) => (finish = r));
    throw Error("unexpected " + path);
  };
  const app = await mount(ScheduleAssignment, {
    onMessage: (text) => notices.push(text),
  });
  await click(button("Atur Jadwal"));
  await click(document.querySelector("#schedule-member"));
  await click(
    [...document.querySelectorAll('[role="option"]')].find((v) =>
      v.textContent.includes("Alpha")
    )
  );
  await click(button("Pilih semua hasil di halaman ini (25)"));
  for (const label of [...document.querySelectorAll("label")].filter((v) =>
    ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"].includes(
      v.textContent.trim()
    )
  ))
    await click(label.querySelector('[role="checkbox"]'));
  assert.equal(button("Pratinjau penugasan").disabled, true);
  assert.equal(button("Simpan Jadwal").disabled, true);
  for (const day of ["Jumat", "Sabtu", "Minggu"])
    await click(
      [...document.querySelectorAll("label")]
        .find((v) => v.textContent.trim() === day)
        .querySelector('[role="checkbox"]')
    );
  assert.equal(button("Simpan Jadwal").disabled, true);
  await click(button("Pratinjau penugasan"));
  assert.match(document.body.textContent, /95 jadwal baru/);
  await click(button("Simpan Jadwal"));
  assert.equal(
    button("Simpan Jadwal")?.disabled ?? button("Menyimpan…")?.disabled,
    true
  );
  await click(button("Menyimpan…"));
  assert.equal(calls.filter((c) => c.path.endsWith("/bulk")).length, 1);
  const sent = JSON.parse(
    calls.find((c) => c.path.endsWith("/bulk")).init.body
  );
  assert.equal(sent.outletIds.length * sent.weekdays.length, 100);
  assert.deepEqual(
    Object.keys(sent).toSorted(),
    ["requestId", "salesForceId", "outletIds", "weekdays"].toSorted()
  );
  await act(async () => finish({ changed: 90, existing: 10, replayed: false }));
  assert.match(notices[0], /90 jadwal dibuat; 10 kombinasi sudah ada/);
  await app.close();
});
test("schedule edit failure keeps chosen values and original stale-edit snapshot for correction, not an accidental create", async () => {
  schedules();
  const calls = [];
  f.api = async (path, init) => {
    calls.push({ path, init });
    if (init?.method === "PATCH") throw Error("Jadwal berubah. Muat ulang.");
    return {
      items: [
        {
          id: "o1",
          name: "Outlet Pertama",
          businessId: "0001",
          noRs: "RS-1",
          weekdays: [1],
        },
      ],
      next: null,
    };
  };
  const app = await mount(ScheduleAssignment, { row, onMessage: () => {} });
  await click(button("Simpan Jadwal"));
  assert.match(document.body.textContent, /Jadwal berubah/);
  const call = calls.find((c) => c.init?.method === "PATCH");
  assert.equal(call.path, "/schedule-management/s1");
  assert.deepEqual(JSON.parse(call.init.body).expected, {
    salesForceId: "SF1",
    outletId: "o1",
    weekday: 1,
    updatedAt: 123,
  });
  assert.match(document.body.textContent, /Alpha/);
  assert.ok(document.querySelector('[role="checkbox"][aria-checked="true"]'));
  await app.close();
});
test("product blank validation, revision-carrying deactivation confirmation, meaningful errors and read-only hiding preserve one product destination", async () => {
  schedules();
  f.search = {
    kind: "products",
    q: "",
    status: "all",
    sort: "name",
    direction: "asc",
    page: 1,
    offset: 0,
  };
  f.data = {
    scope: f.scope,
    products: {
      items: [
        {
          id: "internal-product-id",
          name: "Produk Tersimpan",
          active: true,
          revision: 7,
          updatedAt: null,
        },
      ],
      total: 1,
      page: 1,
    },
  };
  const calls = [];
  f.api = async (path, init) => {
    calls.push({ path, init });
    throw Error("Produk berubah. Muat ulang.");
  };
  let app = await mount(ProductManagementPage);
  assert.doesNotMatch(
    app.container.textContent,
    /internal-product-id|Kode Produk|Harga|Kategori/
  );
  await click(button("Tambah Produk"));
  assert.equal(button("Simpan Produk").disabled, true);
  await input(document.querySelector("#product-name"), "   ");
  assert.equal(button("Simpan Produk").disabled, true);
  await input(document.querySelector("#product-name"), "Produk Baru");
  assert.equal(button("Simpan Produk").disabled, false);
  await click(button("Simpan Produk"));
  assert.match(document.body.textContent, /Produk berubah/);
  assert.equal(document.querySelector("#product-name").value, "Produk Baru");
  await click(button("Batal"));
  await click(button("Nonaktifkan"));
  assert.match(document.body.textContent, /Web maupun Telegram/);
  await click(button("Nonaktifkan Produk"));
  const sent = calls.find((c) => c.path.endsWith("/status"));
  assert.equal(JSON.parse(sent.init.body).expectedRevision, 7);
  assert.equal(JSON.parse(sent.init.body).active, false);
  await app.close();
  f.account = { role: "owner", demo: { writable: false } };
  app = await mount(ProductManagementPage);
  assert.equal(button("Tambah Produk"), undefined);
  assert.equal(button("Nonaktifkan"), undefined);
  assert.match(app.container.textContent, /Demo hanya-baca/);
  await app.close();
  f.scope = "real:other";
  app = await mount(ProductManagementPage);
  assert.doesNotMatch(app.container.textContent, /Produk Tersimpan/);
  await app.close();
});
test("product and workload loaders are bounded, abortable, allowlisted and account-scoped; Sales Force cannot request workload through crafted search", async () => {
  schedules();
  const calls = [],
    signal = new AbortController().signal;
  f.api = async (path, init) => {
    calls.push({ path, init });
    return path.startsWith("/schedules")
      ? f.data
      : { items: [], total: 0, page: 1 };
  };
  await loadManagedProducts(
    {
      ...productSearch({
        status: "inactive",
        sort: "updatedAt",
        direction: "desc",
        page: 8,
      }),
      q: " A ",
    },
    signal
  );
  let params = new URL(calls[0].path, "http://localhost").searchParams;
  assert.equal(params.get("status"), "inactive");
  assert.equal(params.get("page"), "8");
  assert.equal(calls[0].init.signal, signal);
  await loadSchedules(
    scheduleSearch({ mode: "workload", salesForceId: "spoof", q: "Alpha" }),
    false,
    signal
  );
  assert.equal(
    calls.filter((c) => c.path.startsWith("/schedule-management/workload"))
      .length,
    1
  );
  assert.equal(
    new URL(calls.at(-1).path, "http://localhost").searchParams.has(
      "salesForceId"
    ),
    false
  );
  const before = calls.length;
  await loadSchedules(scheduleSearch({ mode: "workload" }), true, signal);
  assert.equal(calls.length, before + 1);
  assert.ok(calls.at(-1).path.startsWith("/schedules?"));
  f.api = async () => {
    f.scope = "demo:changed";
    return { items: [], total: 0, page: 1 };
  };
  await assert.rejects(
    loadManagedProducts({ ...productSearch({}), q: "" }),
    /Akun berubah/
  );
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    loadManagedProducts({ ...productSearch({}), q: "" }, controller.signal),
    (e) => e.name === "AbortError"
  );
});
