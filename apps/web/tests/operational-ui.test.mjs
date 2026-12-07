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
const { createElement: h, act, useState } = await import("react");
const { createRoot } = await import("react-dom/client");
const fixture = (globalThis.operationalUI = {
  scope: "real:user:sf:1",
  account: { role: "sales_force" },
  search: {
    weekday: "today",
    q: "",
    after: "",
    status: "all",
    salesForceId: "",
  },
  data: {},
  api: async () => ({ items: [], total: 0 }),
  navigate: [],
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
                ? `export class SessionExpiredError extends Error{};export class SessionChangedError extends Error{};export const accountCacheKey=()=>globalThis.operationalUI.scope;export const api=(...a)=>globalThis.operationalUI.api(...a);export const useAccount=()=>globalThis.operationalUI.account;export const currentAccount=useAccount;export class ApiError extends Error {}`
                : `import{createElement}from'react';export const useSearch=()=>globalThis.operationalUI.committedSearch??globalThis.operationalUI.search;export const useLoaderData=()=>globalThis.operationalUI.data;export const useRouterState=(o)=>o.select({isLoading:!!globalThis.operationalUI.loading,location:{search:globalThis.operationalUI.search}});export const useNavigate=()=>async(v)=>{if(typeof v.search==='function')v={...v,search:v.search(globalThis.operationalUI.search)};globalThis.operationalUI.search=v.search;globalThis.operationalUI.navigate.push(v)};export const useRouter=()=>({invalidate:async()=>{globalThis.operationalUI.invalidations=(globalThis.operationalUI.invalidations??0)+1}});export const Link=({to,params,search,children,...props})=>createElement('a',{...props,href:to.replace('$outletId',params?.outletId??'').replace('$visitId',params?.visitId??'')+'?'+new URLSearchParams(search)},children);`,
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
const { ProductCombobox } = await load(
  "../src/features/stock-reports/components/product-combobox.tsx"
);
const { VisitStockFields } = await load(
  "../src/features/stock-reports/components/visit-stock-fields.tsx"
);
const { loadSchedules, personalProgress, scheduleSearch, pageNumbers } =
  await load("../src/features/visits/lib/schedule-data.ts");
const { SchedulesPage, SchedulesPending } = await load(
  "../src/features/visits/pages/schedules-page.tsx"
);
const { OperationalError } = await load(
  "../src/components/operational-state.tsx"
);
const { VisitsPage } = await load(
  "../src/features/visits/pages/visits-page.tsx"
);
const { validateVisitSearch } = await load(
  "../src/features/visits/lib/filter-visits.ts"
);
const { loadVisits, visitFilterQuery } = await load(
  "../src/features/visits/lib/visit-reads.ts"
);
const {
  loadOutletDirectory,
  loadOutletDetail,
  directorySearch,
  detailSearch,
  directoryReturn,
} = await load("../src/features/outlets/lib/outlet-data.ts");
const { OutletsPage } = await load(
  "../src/features/outlets/pages/outlets-page.tsx"
);
const { OutletDetailPage } = await load(
  "../src/features/outlets/pages/outlet-detail-page.tsx"
);
const { ReportHistory } = await load(
  "../src/features/stock-reports/components/report-history.tsx"
);
const { navigationFor, navigationActive } = await load(
  "../src/app/components/navigation.ts"
);
async function mount(Component) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(h(Component)));
  return {
    container,
    root,
    dispose: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}
async function click(el) {
  assert.ok(el, "click target exists");
  await act(async () => el.click());
}
async function input(el, text) {
  assert.ok(el, "input exists");
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value"
    ).set.call(el, text);
    el.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
}
const button = (root, text) =>
  [...root.querySelectorAll("button")].find((el) =>
    el.textContent.includes(text)
  );
const row = (id, weekday = 1, completedVisitId = null) => ({
  id,
  weekday,
  outletId: `outlet-${id}`,
  outletName: `Outlet ${id}`,
  outletBusinessId: `B-${id}`,
  outletNoRs: `RS-${id}`,
  salesForceId: "sf1",
  salesForceName: "Budi",
  applicableDate: "2026-11-23",
  completedVisitId,
  completedToday: false,
  createdAt: "",
  updatedAt: "",
  telegramUserId: null,
});
const page = (items, next = null) => ({
  scope: fixture.scope,
  items,
  next,
  total: items.length,
  page: 1,
  pageSize: 50,
  days: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
    weekday,
    total: items.filter((r) => r.weekday === weekday).length,
    completed: items.filter((r) => r.weekday === weekday && r.completedVisitId)
      .length,
  })),
  today: "2026-11-23",
  weekday: 1,
});
const filters = {
  weekday: "today",
  page: 1,
  q: "",
  salesForceId: "",
  status: "all",
  sort: "outletName",
  direction: "asc",
};

test("Dashboard is the first and sole authorized Dashboard for every role/realm; active matching remains distinct", () => {
  for (const role of ["owner", "admin", "supervisor", "sales_force"])
    for (const realm of ["real", "demo"]) {
      fixture.account = {
        role,
        realm,
        demo: realm === "demo" ? { writable: false } : undefined,
      };
      const items = navigationFor(role);
      const grouped = [...new Set(items.map((i) => i.group))].flatMap((group) =>
        items.filter((i) => i.group === group)
      );
      assert.equal(grouped[0].title, "Dashboard");
      assert.equal(
        grouped[0].to,
        role === "sales_force" ? "/workspace" : "/overview"
      );
      assert.equal(items.filter((i) => i.title === "Dashboard").length, 1);
      assert.ok(items.find((i) => i.to === "/schedules"));
      assert.ok(
        items.every(
          (i) => i.group !== "Administrasi" || ["owner", "admin"].includes(role)
        )
      );
    }
  assert.deepEqual(navigationFor(undefined), []);
  const items = navigationFor("admin");
  assert.equal(
    navigationActive(
      items.find((i) => i.to === "/visits"),
      "/visits/new",
      "products"
    ),
    false
  );
  assert.equal(
    navigationActive(
      items.find((i) => i.kind === "products"),
      "/directory",
      "sales-force"
    ),
    false
  );
});

test("table loader requests one server page, preserves all filters/sort, strips own identity injection and passes cancellation", async () => {
  const calls = [],
    signal = new AbortController().signal;
  fixture.api = async (path, init) => {
    calls.push({ path, init });
    return { ...page([row("a")]), total: 125, page: 2 };
  };
  const tableQuery = scheduleSearch({
    weekday: "7",
    page: 2,
    q: " Outlet ",
    salesForceId: "sf-team",
    sort: "weekday",
    direction: "desc",
  });
  const data = await loadSchedules(tableQuery, false, signal);
  const params = new URL(calls[0].path, "http://localhost").searchParams;
  assert.equal(params.get("view"), "table");
  assert.equal(params.get("q"), "Outlet");
  assert.equal(params.get("page"), "2");
  assert.equal(params.get("sort"), "weekday");
  assert.equal(params.get("direction"), "desc");
  assert.equal(params.get("salesForceId"), "sf-team");
  assert.equal(calls[0].init.signal, signal);
  assert.equal(data.total, 125);
  await loadSchedules(tableQuery, true, signal);
  assert.equal(
    new URL(calls[1].path, "http://localhost").searchParams.has("salesForceId"),
    false
  );
  assert.equal(calls.length, 2, "never crawl all authorized schedule pages");
});

test("personal progress uses server-wide day totals rather than the active page; query defaults and compact page windows are safe", () => {
  const data = {
    ...page([row("visible")]),
    days: [
      { weekday: 1, total: 80, completed: 20 },
      { weekday: 2, total: 45, completed: 30 },
    ],
  };
  assert.deepEqual(personalProgress(data, "today"), {
    total: 80,
    completed: 20,
    pending: 60,
    percent: 25,
  });
  assert.deepEqual(personalProgress(data, "all"), {
    total: 125,
    completed: 50,
    pending: 75,
    percent: 40,
  });
  assert.equal(personalProgress(data, "7").percent, 0);
  assert.equal(
    scheduleSearch({ sort: "DROP TABLE", direction: "sideways", page: -1 })
      .page,
    1
  );
  assert.equal(scheduleSearch({ sort: "DROP TABLE" }).sort, "outletName");
  assert.equal(scheduleSearch({ q: "  Budi   Outlet  " }).q, "Budi Outlet");
  assert.deepEqual(pageNumbers(1, 12), [1, 2, 3, 4, 5, "ellipsis", 12]);
  assert.deepEqual(pageNumbers(6, 12), [
    1,
    "ellipsis",
    5,
    6,
    7,
    "ellipsis",
    12,
  ]);
  assert.deepEqual(pageNumbers(12, 12), [1, "ellipsis", 8, 9, 10, 11, 12]);
  assert.deepEqual(pageNumbers(1, 1), [1]);
});

test("product combobox debounces, immediately aborts superseded requests, ignores late responses, retries and cancels on unmount", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  fixture.scope = "real:sf1";
  const requests = [];
  fixture.api = (path, init) =>
    new Promise((resolve, reject) =>
      requests.push({ path, init, resolve, reject })
    );
  const view = await mount(() =>
    h(ProductCombobox, {
      id: "product-test",
      value: null,
      excluded: new Set(),
      onChange() {},
    })
  );
  assert.equal(requests.length, 0, "closed rows do not prefetch catalogs");
  await click(view.container.querySelector("button"));
  assert.equal(requests.length, 1);
  const search = document.querySelector(
    "input[aria-label='Cari nama atau ID produk']"
  );
  await input(search, "baru");
  assert.equal(requests[0].init.signal.aborted, true);
  await act(async () => t.mock.timers.tick(299));
  assert.equal(requests.length, 1);
  await act(async () => t.mock.timers.tick(1));
  assert.equal(requests.length, 2);
  await act(async () =>
    requests[1].resolve({ items: [{ id: "new", name: "Baru" }], total: 1 })
  );
  await act(async () =>
    requests[0].resolve({ items: [{ id: "old", name: "Lama" }], total: 1 })
  );
  assert.match(document.querySelector("[role='listbox']").textContent, /Baru/);
  assert.doesNotMatch(
    document.querySelector("[role='listbox']").textContent,
    /Lama/
  );
  await input(search, "gagal");
  await act(async () => t.mock.timers.tick(300));
  await act(async () => requests[2].reject(new Error("network")));
  await click(button(document, "Coba lagi"));
  assert.equal(requests.length, 4);
  await view.dispose();
  assert.equal(requests[3].init.signal.aborted, true);
});

test("product search paginates past 100, persists selection labels and quantities, and disables duplicate selections", async () => {
  fixture.scope = "real:sf1";
  fixture.api = async (path) => {
    const offset = Number(
      new URL(path, "http://localhost").searchParams.get("offset")
    );
    return {
      items: Array.from({ length: Math.min(25, 101 - offset) }, (_, i) => ({
        id: `p${offset + i}`,
        name: `Produk ${offset + i}`,
      })),
      total: 101,
    };
  };
  let rowsNow;
  function Harness() {
    const [rows, setRows] = useState([
      {
        id: "one",
        productId: "p0",
        product: { id: "p0", name: "Produk 0" },
        quantity: "0",
      },
      { id: "two", productId: "", quantity: "7" },
    ]);
    rowsNow = rows;
    return h(VisitStockFields, {
      enabled: true,
      rows,
      errors: {},
      onToggle() {},
      onChange: setRows,
    });
  }
  const view = await mount(Harness);
  await click(view.container.querySelector("#product-two"));
  assert.equal(
    document.querySelector("[role='option']").getAttribute("aria-disabled"),
    "true"
  );
  await click(document.querySelector("[role='option']"));
  assert.equal(
    rowsNow[1].productId,
    "",
    "disabled duplicate cannot be selected"
  );
  for (let i = 0; i < 4; i++)
    await click(button(document, "Muat produk berikutnya"));
  assert.equal(document.querySelectorAll("[role='option']").length, 101);
  await click(
    [...document.querySelectorAll("[role='option']")].find((el) =>
      el.textContent.includes("ID: p100")
    )
  );
  assert.equal(rowsNow[1].productId, "p100");
  assert.equal(rowsNow[1].quantity, "7");
  assert.equal(
    view.container
      .querySelector("#product-two")
      .textContent.includes("Produk 100"),
    true
  );
  assert.match(view.container.textContent, /2 produk dipilih/);
  assert.match(view.container.textContent, /Total jumlah valid: 7/);
  await click(view.container.querySelector("#product-two"));
  assert.match(
    view.container.querySelector("#product-two").textContent,
    /Produk 100/
  );
  await view.dispose();
});

test("product keyboard selection does not submit a form; Escape closes and restores trigger focus", async () => {
  fixture.api = async () => ({
    items: [{ id: "p", name: "Produk panjang" }],
    total: 1,
  });
  let submitted = 0,
    selected = null;
  function Harness() {
    const [value, setValue] = useState(null);
    return h(
      "form",
      {
        onSubmit: (e) => {
          e.preventDefault();
          submitted++;
        },
      },
      h(ProductCombobox, {
        id: "keyboard-product",
        value,
        excluded: new Set(),
        onChange: (p) => {
          selected = p;
          setValue(p);
        },
      })
    );
  }
  const view = await mount(Harness);
  const trigger = view.container.querySelector("button");
  await click(trigger);
  const search = document.querySelector(
    "input[aria-label='Cari nama atau ID produk']"
  );
  await act(async () => {
    search.dispatchEvent(
      new window.KeyboardEvent("keydown", {
        key: "ArrowDown",
        bubbles: true,
        cancelable: true,
      })
    );
    search.dispatchEvent(
      new window.KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      })
    );
  });
  assert.equal(selected?.id, "p");
  assert.equal(submitted, 0);
  await click(trigger);
  await act(async () =>
    document
      .querySelector("input[aria-label='Cari nama atau ID produk']")
      .dispatchEvent(
        new window.KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        })
      )
  );
  assert.equal(trigger.getAttribute("aria-expanded"), "false");
  assert.equal(document.activeElement, trigger);
  await view.dispose();
});

test("account/realm change and row removal abort product reads; a late result cannot cross scope", async () => {
  fixture.scope = "real:before";
  const requests = [];
  fixture.api = (path, init) =>
    new Promise((resolve) => requests.push({ path, init, resolve }));
  const props = {
    enabled: true,
    rows: [{ id: "realm", productId: "", quantity: "" }],
    errors: {},
    onToggle() {},
    onChange() {},
  };
  const view = await mount(() => h(VisitStockFields, props));
  await click(view.container.querySelector("#product-realm"));
  fixture.scope = "demo:after";
  await act(async () => view.root.render(h(VisitStockFields, props)));
  assert.equal(requests[0].init.signal.aborted, true);
  await act(async () =>
    requests[0].resolve({
      items: [{ id: "sensitive", name: "Real secret" }],
      total: 1,
    })
  );
  assert.doesNotMatch(document.body.textContent, /Real secret/);
  await click(view.container.querySelector("#product-realm"));
  await act(async () =>
    view.root.render(h(VisitStockFields, { ...props, rows: [] }))
  );
  assert.equal(requests[1].init.signal.aborted, true);
  await view.dispose();
});

test("SF agenda shows day counts/progress, pending and repeat-report actions, and status-filtered empty state", async () => {
  fixture.account = { role: "sales_force" };
  fixture.search = { ...filters, status: "all" };
  fixture.data = {
    ...page([row("a"), row("b", 1, "visit-b")]),
    days: [
      { weekday: 1, total: 2, completed: 1 },
      { weekday: 2, total: 1, completed: 0 },
    ],
  };
  const view = await mount(SchedulesPage);
  assert.equal(
    view.container
      .querySelector("[role='progressbar']")
      .getAttribute("aria-valuenow"),
    "50"
  );
  const targetCard = [
    ...view.container.querySelectorAll('[data-slot="card"]'),
  ].find(
    (card) =>
      card.querySelector('[data-slot="card-description"]')?.textContent ===
      "Outlet terjadwal"
  );
  assert.equal(
    targetCard.querySelector('[data-slot="card-title"]').textContent,
    "2"
  );
  assert.ok(
    [...view.container.querySelectorAll("a")].some(
      (a) => a.getAttribute("href") === "/visits/new?outlet=outlet-a"
    )
  );
  assert.ok(
    [...view.container.querySelectorAll("a")].some(
      (a) => a.textContent === "Buat laporan lagi"
    )
  );
  assert.doesNotMatch(view.container.textContent, /Outlet c/);
  await click(button(view.container, "Selasa"));
  assert.equal(fixture.navigate.at(-1).search.weekday, "2");
  assert.equal(fixture.navigate.at(-1).search.page, 1);
  assert.equal(
    fixture.navigate.at(-1).replace,
    false,
    "explicit day navigation preserves browser history"
  );
  fixture.search = { ...filters, status: "completed" };
  fixture.data = { ...fixture.data, items: [row("b", 1, "visit-b")], total: 1 };
  await act(async () => view.root.render(h(SchedulesPage)));
  assert.doesNotMatch(view.container.textContent, /Outlet a/);
  assert.match(view.container.textContent, /Outlet b/);
  fixture.search = { ...filters, status: "all", weekday: "7" };
  fixture.data = { ...fixture.data, items: [], total: 0 };
  await act(async () => view.root.render(h(SchedulesPage)));
  assert.match(view.container.textContent, /Tidak ada jadwal yang cocok/);
  assert.equal(
    view.container
      .querySelector("[role='progressbar']")
      .getAttribute("aria-valuenow"),
    "0"
  );
  await view.dispose();
});

test("management view preserves SF identity, global monitoring, filters/pagination and role/read-only actions", async () => {
  for (const role of ["owner", "admin", "supervisor"])
    for (const readOnly of [false, true]) {
      fixture.account = {
        role,
        demo: readOnly ? { writable: false } : undefined,
      };
      fixture.search = { ...filters, page: 2 };
      fixture.data = {
        ...page([row("a")]),
        page: 2,
        total: 125,
        summary: {
          totalSalesForce: 56,
          totalOutlets: 1234,
          totalSchedules: 2000,
          completedSchedules: 1000,
          pendingSchedules: 1000,
        },
      };
      fixture.navigate = [];
      const view = await mount(SchedulesPage);
      assert.match(view.container.textContent, /Budi/);
      assert.match(view.container.textContent, /sf1/);
      assert.match(
        view.container.textContent,
        /Ringkasan seluruh jadwal kunjungan sesuai cakupan akses Anda, terlepas dari filter tabel/
      );
      const monitoring = view.container.querySelector(
        '[data-testid="schedule-monitoring"]'
      );
      assert.deepEqual(
        [...monitoring.querySelectorAll('[data-slot="card-title"]')].map(
          (el) => el.textContent
        ),
        ["56", "1.234", "2.000", "1.000", "1.000"]
      );
      assert.equal(
        monitoring
          .querySelector('[role="progressbar"]')
          .getAttribute("aria-valuenow"),
        "50"
      );
      assert.doesNotMatch(
        view.container.textContent,
        /di halaman ini|bukan total seluruh jadwal/
      );
      assert.equal(
        view.container.querySelectorAll("a[href^='/visits/new']").length,
        0
      );
      assert.equal(
        [...view.container.querySelectorAll("a")].some(
          (a) => a.textContent === "Kelola Sales Force"
        ),
        role !== "supervisor" && !readOnly
      );
      await click(
        view.container.querySelector('[aria-label="Halaman berikutnya"]')
      );
      assert.equal(fixture.navigate.at(-1).search.page, 3);
      await click(button(view.container, "Reset filter"));
      assert.equal(fixture.navigate.at(-1).search.page, 1);
      assert.equal(fixture.navigate.at(-1).search.salesForceId, "");
      await view.dispose();
    }
});

test("schedule response rejects realm changes and preserves authorization failures", async () => {
  fixture.scope = "real:weekly";
  fixture.api = async () => {
    fixture.scope = "demo:weekly";
    return page([row("demo")]);
  };
  await assert.rejects(
    loadSchedules(filters, true, new AbortController().signal),
    /Akun berubah/
  );
  const forbidden = Object.assign(new Error("Forbidden"), { status: 403 });
  fixture.api = async () => {
    throw forbidden;
  };
  await assert.rejects(
    loadSchedules(filters, false, new AbortController().signal),
    (error) => error === forbidden
  );
});

test("stock rows retain blank/zero distinctions, summarize large valid quantities exactly, and restore focus after removal/addition", async () => {
  fixture.scope = "real:quantities";
  let current;
  function Harness() {
    const [rows, setRows] = useState([
      { id: "blank", productId: "blank", quantity: "" },
      { id: "zero", productId: "zero", quantity: "0" },
      { id: "safe1", productId: "safe1", quantity: "9007199254740991" },
      { id: "safe2", productId: "safe2", quantity: "9007199254740991" },
      { id: "overflow", productId: "overflow", quantity: "9007199254740992" },
      { id: "negative", productId: "negative", quantity: "-1" },
      { id: "fraction", productId: "fraction", quantity: "1.5" },
    ]);
    current = rows;
    return h(VisitStockFields, {
      enabled: true,
      rows,
      errors: { "blank.quantity": "Jumlah wajib diisi" },
      onToggle() {},
      onChange: setRows,
    });
  }
  const view = await mount(Harness);
  assert.equal(view.container.querySelector("#quantity-blank").value, "");
  assert.equal(view.container.querySelector("#quantity-zero").value, "0");
  assert.equal(
    view.container
      .querySelector("#quantity-blank")
      .getAttribute("aria-describedby"),
    "quantity-blank-error"
  );
  assert.match(
    view.container.textContent,
    /Total jumlah valid: 18\.014\.398\.509\.481\.982/
  );
  await click(view.container.querySelector("[aria-label='Hapus produk 1']"));
  assert.equal(document.activeElement.id, "product-zero");
  assert.equal(current[0].quantity, "0");
  await click(view.container.querySelector("#add-stock-product"));
  assert.equal(document.activeElement.id, `product-${current.at(-1).id}`);
  assert.equal(current.at(-1).quantity, "");
  await view.dispose();
});

test("stock row limit remains 100; product errors and empty search have accessible feedback and no create-product action", async () => {
  const hundred = Array.from({ length: 100 }, (_, i) => ({
    id: `limit${i}`,
    productId: "",
    quantity: "",
  }));
  const limitView = await mount(() =>
    h(VisitStockFields, {
      enabled: true,
      rows: hundred,
      errors: {},
      onToggle() {},
      onChange() {},
    })
  );
  assert.equal(
    limitView.container.querySelector("#add-stock-product").disabled,
    true
  );
  await limitView.dispose();
  fixture.api = async () => ({ items: [], total: 0 });
  const view = await mount(() =>
    h(ProductCombobox, {
      id: "empty-product",
      value: null,
      excluded: new Set(),
      error: "Pilih produk",
      onChange() {},
    })
  );
  const trigger = view.container.querySelector("button");
  assert.equal(trigger.getAttribute("aria-invalid"), "true");
  assert.equal(trigger.getAttribute("aria-describedby"), "empty-product-error");
  await click(trigger);
  assert.match(document.body.textContent, /Tidak ada produk yang cocok/);
  const enter = new window.KeyboardEvent("keydown", {
    key: "Enter",
    bubbles: true,
    cancelable: true,
  });
  await act(async () =>
    document
      .querySelector("input[aria-label='Cari nama atau ID produk']")
      .dispatchEvent(enter)
  );
  assert.equal(
    enter.defaultPrevented,
    true,
    "unhighlighted Enter cannot submit the form"
  );
  assert.doesNotMatch(document.body.textContent, /Buat produk|Tambah master/);
  await view.dispose();
});

test("SF table uses exact server-wide summaries while rendering only the current page", async () => {
  fixture.account = { role: "sales_force" };
  fixture.search = { ...filters };
  fixture.data = {
    ...page([row("partial")]),
    total: 125,
    days: [{ weekday: 1, total: 125, completed: 50 }],
  };
  const view = await mount(SchedulesPage);
  assert.equal(
    view.container
      .querySelector("[role='progressbar']")
      .getAttribute("aria-valuenow"),
    "40"
  );
  const targetCard = [
    ...view.container.querySelectorAll('[data-slot="card"]'),
  ].find(
    (card) =>
      card.querySelector('[data-slot="card-description"]')?.textContent ===
      "Outlet terjadwal"
  );
  assert.equal(
    targetCard.querySelector('[data-slot="card-title"]').textContent,
    "125"
  );
  assert.equal(view.container.querySelectorAll("table").length, 1);
  assert.equal(view.container.querySelectorAll("tbody tr").length, 1);
  assert.equal(
    [...view.container.querySelectorAll("th")].some((th) =>
      th.textContent.includes("Sales Force")
    ),
    false
  );
  assert.match(
    view.container.querySelector('[data-slot="table-container"]').className,
    /overflow-x-auto/
  );
  assert.ok(
    view.container
      .querySelector('[data-testid="schedule-table-wrapper"]')
      .className.includes("min-w-0")
  );
  assert.equal(
    view.container.querySelectorAll('tbody [data-slot="card"]').length,
    0
  );
  assert.equal(button(view.container, "Muat ulang"), undefined);
  await view.dispose();
});

test("sortable headers toggle one primary key, reset pages, and never make reports sortable", async () => {
  fixture.account = { role: "admin" };
  fixture.search = { ...filters, page: 3, q: "Budi" };
  fixture.data = { ...page([row("a")]), total: 125, page: 3 };
  fixture.navigate = [];
  const view = await mount(SchedulesPage);
  assert.equal(view.container.querySelectorAll("table").length, 1);
  assert.match(view.container.textContent, /No\. RS/);
  const headers = [...view.container.querySelectorAll("th")];
  const reports = headers.find((th) => th.textContent === "Laporan");
  assert.equal(reports.querySelector("button"), null);
  assert.equal(reports.hasAttribute("aria-sort"), false);
  assert.equal(
    headers.find((th) => th.textContent === "Outlet").getAttribute("aria-sort"),
    "ascending"
  );
  await click(button(view.container, "ID Sales Force"));
  assert.equal(fixture.navigate.at(-1).search.sort, "salesForceId");
  assert.equal(fixture.navigate.at(-1).search.direction, "asc");
  assert.equal(fixture.navigate.at(-1).search.page, 1);
  assert.equal(fixture.navigate.at(-1).search.q, "Budi");
  // A second click while navigation is pending must use the latest URL state.
  await click(button(view.container, "ID Sales Force"));
  assert.equal(fixture.navigate.at(-1).search.direction, "desc");
  await act(async () => view.root.render(h(SchedulesPage)));
  assert.equal(
    [...view.container.querySelectorAll("th")]
      .find((th) => th.textContent === "ID Sales Force")
      .getAttribute("aria-sort"),
    "descending"
  );
  assert.equal(
    view.container.querySelectorAll('th[aria-sort="descending"]').length,
    1
  );
  await click(button(view.container, "Hari & tanggal WIB"));
  assert.equal(fixture.navigate.at(-1).search.sort, "weekday");
  assert.equal(fixture.navigate.at(-1).search.direction, "asc");
  await view.dispose();
});

test("numbered pagination uses exact totals/ranges, ellipsis, direct navigation and preserved filters", async () => {
  fixture.account = { role: "supervisor" };
  fixture.search = {
    ...filters,
    page: 6,
    weekday: "all",
    q: "Budi",
    sort: "weekday",
    direction: "desc",
    salesForceId: "sf1",
  };
  fixture.data = {
    ...page(Array.from({ length: 50 }, (_, i) => row(String(i)))),
    page: 6,
    total: 600,
  };
  const view = await mount(SchedulesPage);
  assert.match(
    view.container.textContent,
    /Menampilkan 251–300 dari 600 jadwal/
  );
  assert.equal(
    view.container.querySelector('[aria-current="page"]').textContent,
    "6"
  );
  const callsBefore = fixture.navigate.length;
  await click(view.container.querySelector('[aria-label="Halaman 6"]'));
  assert.equal(
    fixture.navigate.length,
    callsBefore,
    "active page does not issue redundant navigation"
  );
  assert.match(
    view.container.querySelector('nav[aria-label="Halaman jadwal"]')
      .textContent,
    /…/
  );
  await click(view.container.querySelector('[aria-label="Halaman 12"]'));
  assert.equal(fixture.navigate.at(-1).search.page, 12);
  assert.equal(fixture.navigate.at(-1).search.q, "Budi");
  assert.equal(fixture.navigate.at(-1).search.sort, "weekday");
  assert.equal(fixture.navigate.at(-1).search.salesForceId, "sf1");
  fixture.data = { ...fixture.data, page: 12 };
  await act(async () => view.root.render(h(SchedulesPage)));
  assert.equal(
    view.container.querySelector('[aria-label="Halaman berikutnya"]').disabled,
    true
  );
  await click(
    view.container.querySelector('[aria-label="Halaman sebelumnya"]')
  );
  assert.equal(fixture.navigate.at(-1).search.page, 11);
  fixture.data = { ...page([]), total: 0 };
  await act(async () => view.root.render(h(SchedulesPage)));
  assert.match(view.container.textContent, /Menampilkan 0–0 dari 0 jadwal/);
  assert.equal(
    view.container.querySelector('[aria-label="Halaman sebelumnya"]').disabled,
    true
  );
  assert.equal(
    view.container.querySelector('[aria-label="Halaman berikutnya"]').disabled,
    true
  );
  await view.dispose();
});

test("unified search debounces and clear cancels pending drafts while preserving other filters", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  fixture.account = { role: "admin" };
  fixture.scope = "real:search";
  fixture.search = {
    ...filters,
    page: 3,
    weekday: "3",
    sort: "status",
    direction: "desc",
  };
  fixture.data = page([row("a")]);
  fixture.navigate = [];
  const view = await mount(SchedulesPage);
  const search = view.container.querySelector("#schedule-search");
  await input(search, "Bu");
  await input(search, "Budi");
  await act(async () => t.mock.timers.tick(299));
  assert.equal(fixture.navigate.length, 0);
  await act(async () => t.mock.timers.tick(1));
  assert.equal(fixture.navigate.length, 1);
  assert.equal(fixture.navigate[0].search.q, "Budi");
  assert.equal(fixture.navigate[0].search.page, 1);
  assert.equal(fixture.navigate[0].search.weekday, "3");
  assert.equal(fixture.navigate[0].search.sort, "status");
  await act(async () => view.root.render(h(SchedulesPage)));
  await input(search, "pending");
  await click(view.container.querySelector('[aria-label="Hapus pencarian"]'));
  await act(async () => t.mock.timers.tick(300));
  assert.equal(fixture.navigate.length, 2);
  assert.equal(fixture.navigate.at(-1).search.q, "");
  assert.equal(view.container.querySelector("#schedule-search").value, "");
  await view.dispose();
});

test("newer typing survives a slow loader whose committed search still contains the old query", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => {
    delete fixture.committedSearch;
    fixture.loading = false;
  });
  fixture.scope = "real:pending-query";
  fixture.account = { role: "admin" };
  fixture.search = { ...filters };
  fixture.committedSearch = { ...filters };
  fixture.data = page([row("previous")]);
  fixture.navigate = [];
  fixture.loading = true;
  const view = await mount(SchedulesPage);
  const search = view.container.querySelector("#schedule-search");
  await input(search, "Budi");
  await act(async () => t.mock.timers.tick(300));
  assert.equal(fixture.search.q, "Budi");
  await act(async () => view.root.render(h(SchedulesPage)));
  await input(search, "Budi Pratama");
  assert.equal(search.value, "Budi Pratama");
  await act(async () => t.mock.timers.tick(300));
  assert.equal(fixture.search.q, "Budi Pratama");
  assert.equal(fixture.navigate.length, 2);
  await view.dispose();
});

test("an aborted late page response is rejected rather than replacing a newer result", async () => {
  const requests = [];
  fixture.scope = "real:pages";
  fixture.api = (path, init) =>
    new Promise((resolve) => requests.push({ path, init, resolve }));
  const oldController = new AbortController(),
    nextController = new AbortController();
  const old = loadSchedules(
    { ...filters, page: 1 },
    false,
    oldController.signal
  );
  const latest = loadSchedules(
    { ...filters, page: 2 },
    false,
    nextController.signal
  );
  oldController.abort();
  requests[1].resolve({ ...page([row("new")]), page: 2, total: 125 });
  assert.equal((await latest).items[0].id, "new");
  requests[0].resolve({ ...page([row("old")]), page: 1, total: 125 });
  await assert.rejects(old, { name: "AbortError" });
});

test("a role or realm change suppresses cached rows before the next loader commits", async () => {
  fixture.scope = "real:before-role-change";
  fixture.account = { role: "admin" };
  fixture.search = { ...filters };
  fixture.data = page([row("private")]);
  fixture.scope = "demo:after-role-change";
  fixture.account = { role: "sales_force", demo: { writable: false } };
  const view = await mount(SchedulesPage);
  assert.ok(view.container.querySelector('[aria-busy="true"]'));
  assert.doesNotMatch(view.container.textContent, /Outlet private|Budi/);
  await view.dispose();
});

test("API recovery retains its retry action after the page-level reload button is removed", async () => {
  fixture.invalidations = 0;
  const view = await mount(OperationalError);
  await click(button(view.container, "Coba lagi"));
  assert.equal(fixture.invalidations, 1);
  await view.dispose();
});

const listVisit = (id = "visit-1") => ({
  id,
  outletId: "0000123",
  salesForceId: "SF001",
  outlet: { id: "0000123", name: "Outlet Contoh" },
  member: { id: "SF001", name: "Budi" },
  visitedAt: "2026-11-02T03:00:00Z",
  digiposBalance: 1000,
  reportingYear: 2026,
  reportingMonth: 11,
  reportingWeek: 2,
  totalPurchase: 1000000,
  submissionChannel: "web",
  stockReportCount: 3,
});
const listData = (items = [listVisit()]) => ({
  scope: fixture.scope,
  offset: 25,
  total: 125,
  items,
  members: { items: [], total: 0 },
  outlets: { items: [], total: 0 },
});
function listSetup() {
  fixture.scope = "real:visit-list";
  fixture.account = { role: "admin" };
  fixture.loading = false;
  fixture.search = validateVisitSearch({ offset: "25" });
  fixture.data = listData();
  fixture.navigate = [];
  fixture.api = async () => ({ items: [], total: 0 });
}

test("Visit List preserves all nine columns and cells in one contained responsive table for every role/realm", async () => {
  for (const role of ["owner", "admin", "supervisor", "sales_force"])
    for (const demo of [false, true]) {
      listSetup();
      fixture.account = {
        role,
        ...(demo ? { demo: { writable: false } } : {}),
      };
      fixture.data = listData([
        listVisit(),
        {
          ...listVisit("legacy"),
          digiposBalance: undefined,
          totalPurchase: undefined,
          reportingWeek: undefined,
          reportingMonth: undefined,
          reportingYear: undefined,
          stockReportCount: 0,
        },
      ]);
      const view = await mount(VisitsPage);
      assert.equal(view.container.querySelectorAll("table").length, 1);
      assert.deepEqual(
        [...view.container.querySelectorAll("th")].map((th) => th.textContent),
        [
          "Outlet",
          "Sales Force",
          "Waktu kunjungan",
          "Saldo Digipos",
          "Periode",
          "Total Belanja",
          "Kanal pelaporan",
          "Laporan stok",
          "Detail",
        ]
      );
      const cells = [
        ...view.container.querySelector("tbody tr").querySelectorAll("td"),
      ];
      assert.match(cells[0].textContent, /Outlet Contoh.*0000123/);
      assert.equal(cells[1].textContent, "Budi");
      assert.match(cells[3].textContent, /1\.000/);
      assert.equal(cells[4].textContent, "Minggu ke-2 · 11/2026");
      assert.match(cells[5].textContent, /1\.000\.000/);
      assert.match(cells[6].textContent, /Dashboard Web/);
      assert.match(cells[7].textContent, /3 laporan/);
      assert.equal(view.container.querySelectorAll("th button").length, 8);
      assert.equal(
        [...view.container.querySelectorAll("th")]
          .at(-1)
          .querySelector("button"),
        null
      );
      assert.doesNotMatch(
        view.container.querySelector("tbody").textContent,
        /undefined|NaN/
      );
      assert.match(
        view.container.querySelector('[data-slot="table-container"]').className,
        /overflow-x-auto/
      );
      assert.ok(
        view.container.querySelector('[data-testid="visit-table-wrapper"]')
      );
      assert.equal(
        view.container.querySelectorAll("tbody [data-slot='card']").length,
        0
      );
      assert.equal(
        view.container
          .querySelector('[aria-label="Lihat kunjungan visit-1"]')
          .getAttribute("href")
          .includes("sort=visitedAt"),
        true
      );
      assert.equal(
        !!view.container.querySelector("#member"),
        role !== "sales_force"
      );
      await view.dispose();
    }
});

test("Visit List sorts toggle globally requested state, preserve filters/detail links and reset to newest first", async () => {
  listSetup();
  fixture.search = validateVisitSearch({
    offset: "25",
    dateFrom: "2026-11-01",
    reportingWeek: "2",
  });
  const view = await mount(VisitsPage);
  assert.equal(
    [...view.container.querySelectorAll("th")]
      .find((th) => th.textContent === "Waktu kunjungan")
      .getAttribute("aria-sort"),
    "descending"
  );
  for (const [label, field] of [
    ["Outlet", "outletName"],
    ["Sales Force", "salesForceName"],
    ["Waktu kunjungan", "visitedAt"],
    ["Saldo Digipos", "digiposBalance"],
    ["Periode", "reportingPeriod"],
    ["Total Belanja", "totalPurchase"],
    ["Kanal pelaporan", "submissionChannel"],
    ["Laporan stok", "stockReportCount"],
  ]) {
    fixture.search = validateVisitSearch({
      ...fixture.search,
      sort: field === "visitedAt" ? "outletName" : "visitedAt",
      offset: "25",
    });
    await act(async () => view.root.render(h(VisitsPage)));
    const header = [...view.container.querySelectorAll("th")]
      .find((th) => th.textContent === label)
      .querySelector("button");
    await click(header);
    assert.equal(fixture.search.sort, field);
    assert.equal(fixture.search.direction, "asc");
    assert.equal(fixture.search.offset, "");
    assert.equal(fixture.search.dateFrom, "2026-11-01");
    await click(header);
    assert.equal(fixture.search.direction, "desc");
  }
  await act(async () => view.root.render(h(VisitsPage)));
  assert.equal(
    view.container.querySelectorAll('th[aria-sort="descending"]').length,
    1
  );
  const href = view.container
    .querySelector('[aria-label="Lihat kunjungan visit-1"]')
    .getAttribute("href");
  assert.match(href, /sort=stockReportCount/);
  assert.match(href, /reportingWeek=2/);
  await click(button(view.container, "Hapus filter"));
  assert.equal(validateVisitSearch(fixture.search).sort, "visitedAt");
  assert.equal(validateVisitSearch(fixture.search).direction, "desc");
  await view.dispose();
});

test("Visit numbered pages keep 25 rows, actual ranges, filters and sort, with bounded empty navigation", async () => {
  listSetup();
  fixture.search = validateVisitSearch({
    offset: "25",
    q: "needle",
    sort: "totalPurchase",
    direction: "asc",
  });
  fixture.data = listData(
    Array.from({ length: 25 }, (_, i) => listVisit(`v${i}`))
  );
  const view = await mount(VisitsPage);
  assert.match(
    view.container.textContent,
    /Menampilkan 26–50 dari 125 kunjungan/
  );
  assert.equal(
    view.container.querySelector('[aria-current="page"]').textContent,
    "2"
  );
  await click(view.container.querySelector('[aria-label="Halaman 5"]'));
  assert.equal(fixture.search.offset, "100");
  assert.equal(fixture.search.q, "needle");
  assert.equal(fixture.search.sort, "totalPurchase");
  fixture.data = { ...listData([]), offset: 0, total: 0 };
  await act(async () => view.root.render(h(VisitsPage)));
  assert.match(view.container.textContent, /Menampilkan 0–0 dari 0 kunjungan/);
  assert.equal(
    view.container.querySelector('[aria-label="Halaman sebelumnya"]').disabled,
    true
  );
  assert.equal(
    view.container.querySelector('[aria-label="Halaman berikutnya"]').disabled,
    true
  );
  await view.dispose();
});

test("Visit loader separates export filters, normalizes/clamps offsets and rejects stale scope or aborted responses", async () => {
  listSetup();
  const queryFilters = validateVisitSearch({
      offset: "100",
      q: "needle",
      sort: "stockReportCount",
      direction: "asc",
    }),
    calls = [];
  fixture.api = async (path, init) => {
    calls.push({ path, init });
    if (!path.startsWith("/visits?")) return { items: [], total: 0 };
    const offset = new URL(path, "http://localhost").searchParams.get("offset");
    return { items: offset === "25" ? [listVisit()] : [], total: 30 };
  };
  assert.equal(validateVisitSearch({ offset: 25 }).offset, "25");
  assert.equal(validateVisitSearch({ offset: -1 }).offset, "");
  assert.equal(validateVisitSearch({ offset: 1.5 }).offset, "");
  assert.equal(validateVisitSearch({ offset: 100001 }).offset, "");
  const signal = new AbortController().signal,
    data = await loadVisits(queryFilters, signal);
  assert.equal(data.offset, 25);
  assert.equal(data.scope, fixture.scope);
  assert.equal(calls.filter((c) => c.path.startsWith("/visits?")).length, 2);
  assert.ok(calls.every((c) => c.init.signal === signal));
  const query = new URL(calls[0].path, "http://localhost").searchParams;
  assert.equal(query.get("sort"), "stockReportCount");
  assert.equal(query.get("limit"), "25");
  calls.length = 0;
  const normalized = await loadVisits(
    { ...queryFilters, offset: "26" },
    signal
  );
  assert.equal(normalized.offset, 25);
  assert.equal(calls.filter((c) => c.path.startsWith("/visits?")).length, 1);
  const exported = visitFilterQuery(queryFilters);
  assert.equal(exported.get("q"), "needle");
  for (const key of ["sort", "direction", "offset", "view", "limit"])
    assert.equal(exported.has(key), false);
  fixture.api = async () => {
    fixture.scope = "demo:changed";
    return { items: [], total: 0 };
  };
  await assert.rejects(loadVisits(queryFilters), /Akun berubah/);
  fixture.api = async () => ({ items: [], total: 0 });
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(loadVisits(queryFilters, controller.signal), {
    name: "AbortError",
  });
});

test("Visit slow search echoes requested URL without losing newer drafts, and scope/loading suppress stale rows", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => {
    delete fixture.committedSearch;
    fixture.loading = false;
  });
  listSetup();
  fixture.committedSearch = { ...fixture.search };
  const view = await mount(VisitsPage),
    search = view.container.querySelector("#visit-search");
  await input(search, "first");
  await act(async () => t.mock.timers.tick(300));
  await act(async () => view.root.render(h(VisitsPage)));
  await input(search, "latest");
  await act(async () => t.mock.timers.tick(300));
  assert.equal(fixture.search.q, "latest");
  assert.equal(fixture.search.offset, "");
  fixture.loading = true;
  await act(async () => view.root.render(h(VisitsPage)));
  assert.doesNotMatch(
    view.container.querySelector("tbody").textContent,
    /Outlet Contoh/
  );
  assert.match(
    view.container.querySelector("tbody").textContent,
    /Memuat kunjungan/
  );
  fixture.scope = "other:account";
  await act(async () => view.root.render(h(VisitsPage)));
  assert.doesNotMatch(view.container.textContent, /Outlet Contoh|Budi/);
  await view.dispose();
});

test("outlet loaders retain server filtering, mandatory Sales Force scope, cancellation and account-scoped results", async () => {
  fixture.scope = "real:supervisor-a";
  fixture.account = { role: "supervisor" };
  const requests = [],
    controller = new AbortController();
  fixture.api = async (path, options) => {
    requests.push({ path, options });
    return { items: [{ id: "o1", name: "Authorized outlet" }], total: 1 };
  };
  const data = await loadOutletDirectory(
    directorySearch({ q: "  Outlet  ", page: 2 }),
    controller.signal
  );
  assert.equal(data.scope, fixture.scope);
  assert.equal(data.total, 1);
  assert.equal(data.items[0].id, "o1");
  const query = new URL(requests[0].path, "http://localhost").searchParams;
  assert.equal(query.get("q"), "Outlet");
  assert.equal(query.get("page"), "2");
  assert.equal(query.get("view"), "directory");
  assert.equal(query.has("supervisorId"), false);
  assert.equal(requests[0].options.signal, controller.signal);
  fixture.account = { role: "sales_force" };
  requests.length = 0;
  await loadOutletDirectory(directorySearch({}));
  assert.equal(
    requests.length,
    1,
    "Sales Force has no redundant member lookup; server scope is mandatory without an optional own flag"
  );
  controller.abort();
  const before = requests.length;
  await assert.rejects(
    loadOutletDirectory(directorySearch({}), controller.signal),
    { name: "AbortError" }
  );
  assert.equal(requests.length, before);
});

test("outlet loaders reject stale account responses, including lazy detail history and cancelled bodies", async () => {
  fixture.account = { role: "supervisor" };
  fixture.scope = "real:supervisor-a";
  fixture.api = async () => {
    fixture.scope = "real:supervisor-b";
    return { items: [{ id: "private" }], total: 1 };
  };
  await assert.rejects(
    loadOutletDirectory(directorySearch({})),
    /Akun berubah/
  );
  fixture.scope = "real:supervisor-a";
  const requests = [];
  fixture.api = async (path) => {
    requests.push(path);
    fixture.scope = "demo:supervisor-a";
    return { outlet: { id: "private" } };
  };
  await assert.rejects(
    loadOutletDetail("private", detailSearch({})),
    /Akun berubah/
  );
  assert.equal(requests.length, 1, "inactive history must not be requested");
  fixture.scope = "real:supervisor-a";
  fixture.api = async (path) => {
    if (path.startsWith("/outlets/")) return { outlet: { id: "private" } };
    fixture.scope = "real:supervisor-b";
    return { items: [], total: 0 };
  };
  await assert.rejects(
    loadOutletDetail("private", detailSearch({ tab: "visits" })),
    /Akun berubah/
  );
  const controller = new AbortController();
  fixture.api = async () => {
    controller.abort();
    return { items: [], total: 0 };
  };
  await assert.rejects(
    loadOutletDirectory(directorySearch({}), controller.signal),
    { name: "AbortError" }
  );
});

test("Supervisor directory explains scope, retains server totals/navigation/search and hides cached account rows", async () => {
  fixture.account = { role: "supervisor" };
  fixture.scope = "real:supervisor-a";
  fixture.search = directorySearch({});
  delete fixture.committedSearch;
  fixture.navigate = [];
  fixture.data = {
    scope: fixture.scope,
    items: [
      {
        id: "private",
        name: "Private Team A",
        businessId: "0001",
        noRs: "001RS",
        assignedSalesForceCount: 2,
        totalVisits: 42,
        latestVisitAt: null,
        visitedInPeriod: false,
      },
    ],
    page: 1,
    period: { label: "Maret 2026" },
    members: { items: [], total: 0 },
    total: 31,
  };
  const view = await mount(OutletsPage);
  assert.match(
    view.container.textContent,
    /Daftar outlet yang pernah dikunjungi oleh Sales Force dalam pengawasan Anda/
  );
  assert.match(view.container.textContent, /31/);
  assert.ok(view.container.querySelector('a[href^="/outlets/private"]'));
  assert.doesNotMatch(view.container.textContent, /Tambah Outlet/);
  await input(
    view.container.querySelector("#outlet-search"),
    "authorized query"
  );
  await act(async () => {
    await new Promise((r) => setTimeout(r, 360));
  });
  assert.deepEqual(
    fixture.navigate.at(-1).search,
    directorySearch({ q: "authorized query", page: 1 })
  );
  assert.equal(view.container.querySelectorAll("th").length, 8);
  assert.equal(
    view.container.querySelectorAll('[data-slot="card-title"]').length,
    1,
    "only the table container, no directory metric cards"
  );
  assert.match(view.container.querySelector("tbody").textContent, /001RS/);
  assert.doesNotMatch(
    view.container.querySelector("tbody").textContent,
    /private/
  );
  fixture.scope = "real:supervisor-b";
  await act(async () => view.root.render(h(OutletsPage)));
  assert.doesNotMatch(view.container.textContent, /Private Team A|0001|31/);
  assert.match(
    view.container.querySelector('[role="status"]').textContent,
    /Memuat data operasional/
  );
  await view.dispose();
});

test("outlet detail does not render another account's cached metadata or histories", async () => {
  fixture.scope = "real:supervisor-b";
  fixture.account = { role: "supervisor" };
  fixture.data = {
    scope: "real:supervisor-a",
    outlet: { id: "private", name: "Private Team A", noRs: "secret-rs" },
    managed: null,
    visits: { items: [], total: 0 },
    stockReports: { items: [], total: 0 },
  };
  fixture.search = detailSearch({});
  const view = await mount(OutletDetailPage);
  assert.doesNotMatch(view.container.textContent, /Private Team A|secret-rs/);
  assert.match(
    view.container.querySelector('[role="status"]').textContent,
    /Memuat data operasional/
  );
  await view.dispose();
});

const outletIdentity = {
  id: "opaque-private",
  name: "Outlet Monitoring",
  businessId: null,
  noRs: "001234",
};
function outletSetup(tab = "overview") {
  fixture.account = { role: "supervisor" };
  fixture.scope = "real:outlet";
  fixture.loading = false;
  delete fixture.committedSearch;
  fixture.navigate = [];
  fixture.search = detailSearch({
    tab,
    vPage: 3,
    reportPage: 2,
    directory: JSON.stringify(
      directorySearch({ q: "000", page: 2, sort: "noRs", direction: "desc" })
    ),
  });
  fixture.data = {
    scope: fixture.scope,
    outlet: outletIdentity,
    managed: null,
    members: { items: [], total: 0 },
    dashboard: {
      outlet: outletIdentity,
      tab,
      period: { label: "Maret 2026", trendLabel: "Per hari (WIB)" },
      ...(tab === "overview"
        ? {
            overview: {
              totalVisits: 3,
              totalPurchase: 0,
              averagePurchase: 0,
              knownPurchases: 1,
              missingPurchases: 2,
              purchaseOverflow: false,
              stockReports: 2,
              assignedSalesForceCount: 2,
              weekdays: [1, 3],
              latest: {
                id: "v1",
                visitedAt: "2026-03-02T03:00:00Z",
                reporter: "Alpha",
                digiposBalance: null,
                cvm: null,
                voice: false,
                digital: true,
              },
              trend: [
                {
                  bucket: "2026-03-01",
                  total: 0,
                  reports: 1,
                  known: 1,
                  overflow: false,
                },
                {
                  bucket: "2026-03-02",
                  total: null,
                  reports: 2,
                  known: 0,
                  overflow: false,
                },
              ],
            },
          }
        : {}),
      ...(tab === "schedules"
        ? {
            schedules: {
              items: [
                {
                  id: "s1",
                  salesForceId: "SF1",
                  salesForceName: "Alpha",
                  weekday: 1,
                  applicableDate: "2026-03-02",
                  completedVisitId: "v1",
                },
              ],
              total: 1,
              page: 1,
              days: [{ weekday: 1, total: 1 }],
            },
          }
        : {}),
      ...(tab === "stock"
        ? {
            reports: {
              items: [
                {
                  id: "r1",
                  reportedAt: "2026-03-02T03:00:00Z",
                  reporter: "Alpha",
                  productCount: 1,
                  submissionChannel: "web",
                  hasVisit: false,
                  visitId: null,
                },
              ],
              total: 1,
              page: 1,
            },
          }
        : {}),
    },
    visits:
      tab === "visits" ? { items: [listVisit()], total: 1, page: 1 } : null,
  };
}

test("outlet dashboard renders all four URL tabs without visible internal outlet IDs; overview preserves unknown and zero", async () => {
  for (const tab of ["overview", "schedules", "visits", "stock"]) {
    outletSetup(tab);
    const view = await mount(OutletDetailPage);
    assert.equal(view.container.querySelectorAll('[role="tab"]').length, 4);
    assert.equal(
      view.container.querySelector('[role="tab"][aria-selected="true"]')
        .textContent,
      {
        overview: "Ringkasan",
        schedules: "Jadwal Kunjungan",
        visits: "Riwayat Kunjungan",
        stock: "Riwayat Stok",
      }[tab]
    );
    assert.match(view.container.textContent, /ID Outlet: — · No. RS: 001234/);
    assert.doesNotMatch(view.container.textContent, /opaque-private/);
    const back = view.container.querySelector('a[href^="/outlets?"]');
    assert.match(back.href, /000/);
    if (tab === "overview") {
      assert.match(view.container.textContent, /Saldo Digipos Terakhir/);
      assert.match(view.container.textContent, /Belum tersedia/);
      assert.match(view.container.textContent, /Tidak aktif/);
      assert.match(view.container.textContent, /Aktif/);
      assert.equal(
        view.container.querySelectorAll('[data-slot="card-title"]').length,
        8
      );
      assert.ok(view.container.querySelector('svg[role="img"]'));
      assert.match(view.container.textContent, /Rp\s*0/);
      fixture.data.dashboard.overview.averagePurchase = 32.5;
      await act(async () => view.root.render(h(OutletDetailPage)));
      assert.equal(
        view.container
          .querySelectorAll('[data-slot="card-title"]')[2]
          .textContent.replace(/\s+/g, " ")
          .trim(),
        "Rp 32,5"
      );
    }
    if (tab === "visits") {
      assert.equal(view.container.querySelectorAll("th").length, 8);
      assert.doesNotMatch(
        view.container.querySelector("tbody").textContent,
        /Outlet Contoh/
      );
      assert.match(
        view.container.querySelector("tbody").textContent,
        /3 laporan/
      );
      assert.match(
        view.container.querySelector('a[aria-label="Lihat kunjungan visit-1"]')
          .href,
        /outletReturn/
      );
    }
    if (tab === "stock")
      assert.match(
        view.container.textContent,
        /Riwayat stok berdasarkan laporan Sales Force, bukan stok aktual secara real-time/
      );
    await view.dispose();
  }
});

test("outlet tab navigation and independent filters keep URL history and directory return state", async () => {
  outletSetup();
  const original = fixture.search,
    view = await mount(OutletDetailPage);
  await click(
    [...view.container.querySelectorAll('[role="tab"]')].find(
      (t) => t.textContent === "Riwayat Stok"
    )
  );
  assert.equal(fixture.navigate.at(-1).search.tab, "stock");
  assert.equal(fixture.navigate.at(-1).search.vPage, 3);
  assert.equal(fixture.navigate.at(-1).search.reportPage, 2);
  assert.equal(fixture.navigate.at(-1).search.directory, original.directory);
  assert.deepEqual(
    directoryReturn(original.directory),
    directorySearch({ q: "000", page: 2, sort: "noRs", direction: "desc" })
  );
  assert.deepEqual(
    directoryReturn("https://evil.invalid"),
    directorySearch({})
  );
  await view.dispose();
});

test("inactive outlet tabs never request histories; active Visit tab reuses filtered/sorted backend and cancellation", async () => {
  fixture.account = { role: "supervisor" };
  fixture.scope = "real:lazy";
  const calls = [],
    controller = new AbortController();
  fixture.api = async (path, options) => {
    calls.push({ path, options });
    if (path.startsWith("/outlets/"))
      return {
        outlet: outletIdentity,
        tab: new URL(path, "http://localhost").searchParams.get("tab"),
      };
    return { items: [], total: 0 };
  };
  for (const tab of ["overview", "schedules", "stock"]) {
    calls.length = 0;
    const data = await loadOutletDetail(
      outletIdentity.id,
      detailSearch({ tab }),
      controller.signal
    );
    assert.equal(data.visits, null);
    assert.equal(
      calls.some(
        (c) =>
          c.path.startsWith("/visits?") || c.path.startsWith("/stock-reports?")
      ),
      false
    );
    assert.ok(calls.every((c) => c.options.signal === controller.signal));
  }
  calls.length = 0;
  await loadOutletDetail(
    outletIdentity.id,
    detailSearch({
      tab: "visits",
      vPage: 2,
      vFrom: "2026-03-01",
      vChannel: "web",
      vSort: "totalPurchase",
      vDirection: "asc",
    }),
    controller.signal
  );
  const q = new URL(
    calls.find((c) => c.path.startsWith("/visits?")).path,
    "http://localhost"
  ).searchParams;
  assert.equal(q.get("outletId"), outletIdentity.id);
  assert.equal(q.get("dateFrom"), "2026-03-01");
  assert.equal(q.get("sort"), "totalPurchase");
  assert.equal(q.get("direction"), "asc");
  assert.equal(q.get("offset"), "25");
  controller.abort();
  const before = calls.length;
  await assert.rejects(
    loadOutletDetail(
      outletIdentity.id,
      detailSearch({ tab: "stock" }),
      controller.signal
    ),
    { name: "AbortError" }
  );
  assert.equal(calls.length, before);
});

test("stock history expands only one authorized report on demand and preserves explicit zero quantities", async () => {
  outletSetup("stock");
  const calls = [];
  fixture.api = async (path) => {
    calls.push(path);
    return {
      id: "r1",
      items: [
        {
          productId: "000p",
          product: { id: "000p", name: "Produk Nol" },
          quantity: 0,
        },
      ],
    };
  };
  const view = await mount(OutletDetailPage);
  assert.deepEqual(calls, []);
  const stockDetails = view.container.querySelector("details");
  await act(async () => {
    stockDetails.open = true;
    stockDetails.dispatchEvent(new window.Event("toggle"));
  });
  assert.deepEqual(calls, ["/stock-reports/r1"]);
  assert.match(view.container.textContent, /Produk Nol/);
  assert.equal(
    view.container.querySelector("tbody tr td:last-child").textContent,
    "0"
  );
  await view.dispose();
});

test("retired Stock Reports is absent from every role navigation while Visit creation and data references remain", () => {
  for (const role of ["owner", "admin", "supervisor", "sales_force"])
    assert.ok(
      navigationFor(role).every(
        (item) => item.to !== "/stock-reports" && item.title !== "Laporan Stok"
      )
    );
  assert.ok(
    navigationFor("sales_force").some((item) => item.to === "/visits/new")
  );
});

test("management monitoring is independent of table rows/filters, zero-safe, scope-safe and honest on older APIs", async () => {
  fixture.account = { role: "supervisor" };
  fixture.scope = "real:summary";
  fixture.search = { ...filters };
  const summary = {
    totalSalesForce: 4,
    totalOutlets: 5,
    totalSchedules: 63,
    completedSchedules: 3,
    pendingSchedules: 60,
  };
  fixture.data = { ...page([row("private")]), summary };
  const view = await mount(SchedulesPage);
  const values = () =>
    [
      ...view.container.querySelectorAll(
        '[data-testid="schedule-monitoring"] [data-slot="card-title"]'
      ),
    ].map((e) => e.textContent);
  assert.deepEqual(values(), ["4", "5", "63", "3", "60"]);
  for (const patch of [
    { q: "absent" },
    { weekday: "7" },
    { page: 3 },
    { sort: "status", direction: "desc" },
    { status: "completed", salesForceId: "other" },
    filters,
  ]) {
    fixture.search = { ...fixture.search, ...patch };
    fixture.data = { ...fixture.data, items: [], total: 0 };
    await act(async () => view.root.render(h(SchedulesPage)));
    assert.deepEqual(values(), ["4", "5", "63", "3", "60"]);
    assert.equal(
      view.container
        .querySelector('[role="progressbar"]')
        .getAttribute("aria-valuenow"),
      "5"
    );
  }
  fixture.data = {
    ...fixture.data,
    summary: {
      totalSalesForce: 1,
      totalOutlets: 0,
      totalSchedules: 0,
      completedSchedules: 0,
      pendingSchedules: 0,
    },
  };
  await act(async () => view.root.render(h(SchedulesPage)));
  assert.equal(
    view.container
      .querySelector('[role="progressbar"]')
      .getAttribute("aria-valuenow"),
    "0"
  );
  delete fixture.data.summary;
  await act(async () => view.root.render(h(SchedulesPage)));
  assert.match(
    view.container.textContent,
    /Ringkasan operasional belum tersedia/
  );
  assert.equal(
    view.container.querySelector('[data-testid="schedule-monitoring"]'),
    null
  );
  fixture.scope = "demo:other";
  await act(async () => view.root.render(h(SchedulesPage)));
  assert.doesNotMatch(
    view.container.textContent,
    /Ringkasan operasional belum tersedia|Jumlah Sales Force/
  );
  assert.equal(view.container.querySelectorAll(".h-28").length, 5);
  await view.dispose();
});

test("Visit List never renders or fetches historical stock; shared history still preserves existing records and empty state", async () => {
  for (const records of [
    [],
    [
      {
        id: "historical",
        visitId: null,
        outletId: "o",
        reporterSalesForceId: "SF1",
        reportedAt: "2026-11-02T00:00:00Z",
        submissionChannel: "web",
        items: [],
      },
    ],
  ]) {
    listSetup();
    const requests = [];
    fixture.api = async (path) => {
      requests.push(path);
      return { items: records, total: records.length };
    };
    const visits = await mount(VisitsPage);
    assert.match(
      visits.container.querySelector("tbody").textContent,
      /Outlet Contoh/
    );
    assert.equal(visits.container.querySelectorAll("th").length, 9);
    assert.equal(visits.container.querySelector("#historical-stock"), null);
    assert.doesNotMatch(
      visits.container.textContent,
      /Laporan stok historis tanpa kunjungan|Tidak ada laporan stok historis tanpa kunjungan/
    );
    assert.deepEqual(
      requests,
      [],
      "no mount-time unlinked-history request on Visit List"
    );
    await visits.dispose();
    const history = await mount(ReportHistory);
    assert.match(
      history.container.textContent,
      /Laporan stok historis tanpa kunjungan/
    );
    assert.equal(requests.length, 1);
    assert.equal(
      new URL(requests[0], "http://localhost").searchParams.get("unlinked"),
      "true"
    );
    if (records.length)
      assert.match(history.container.textContent, /historical/);
    else
      assert.match(
        history.container.textContent,
        /Tidak ada laporan stok historis tanpa kunjungan/
      );
    await history.dispose();
  }
});

test("shared Table owns the single focusable native scroll container without affecting other scrollers", async () => {
  listSetup();
  const view = await mount(VisitsPage);
  const containers = view.container.querySelectorAll(
    '[data-slot="table-container"]'
  );
  assert.equal(containers.length, 1);
  const scroll = containers[0];
  assert.match(scroll.className, /scrollbar-hidden/);
  assert.match(scroll.className, /overflow-x-auto/);
  assert.doesNotMatch(scroll.className, /overflow-x-hidden/);
  assert.equal(scroll.getAttribute("tabindex"), "0");
  assert.equal(scroll.getAttribute("role"), "region");
  assert.match(scroll.className, /focus-visible:ring-2/);
  scroll.focus();
  assert.equal(document.activeElement, scroll);
  assert.equal(view.container.querySelectorAll(".scrollbar-hidden").length, 1);
  await view.dispose();
});

test("schedule loading state is accessible and contains no fabricated totals", async () => {
  const view = await mount(SchedulesPending);
  assert.ok(view.container.querySelector("[aria-busy='true']"));
  assert.match(
    view.container.querySelector("[role='status']").textContent,
    /Memuat/
  );
  await view.dispose();
});
