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
  "sessionStorage",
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
  { createRoot } = await import("react-dom/client"),
  f = (globalThis.sfConsole = {
    scope: "real:owner",
    account: { role: "owner" },
    search: {
      q: "",
      after: "",
      account: "all",
      supervisor: "all",
      outlet: "all",
      page: 1,
    },
    data: {},
    api: async () => ({ items: [], next: null }),
    navigate: [],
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
        name: "boundary",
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
                ? `export class ApiError extends Error{constructor(status,details){super('API error');this.status=status;this.details=details;}};export class SessionExpiredError extends Error{};export class SessionChangedError extends Error{};export const accountCacheKey=()=>globalThis.sfConsole.scope;export const api=(...a)=>globalThis.sfConsole.api(...a);export const useAccount=()=>globalThis.sfConsole.account;export const currentAccount=useAccount;`
                : `import{createElement}from'react';export const useSearch=()=>globalThis.sfConsole.search;export const useLoaderData=()=>globalThis.sfConsole.data;export const useRouterState=o=>o.select({isLoading:!!globalThis.sfConsole.loading,location:{search:globalThis.sfConsole.search}});export const useNavigate=()=>async v=>{if(typeof v.search==='function')v={...v,search:v.search(globalThis.sfConsole.search)};globalThis.sfConsole.search=v.search;globalThis.sfConsole.navigate.push(v)};export const useRouter=()=>({invalidate:async()=>globalThis.sfConsole.invalidations++});export const Link=({children,to,params,search,...p})=>createElement('a',{...p,href:to+'?'+new URLSearchParams(search)},children);`,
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
const { SalesForceManagementPage } = await load(
    "../src/features/sales-force-management/page.tsx"
  ),
  { OutletAssignmentEditor } = await load(
    "../src/features/sales-force-management/outlet-assignment-editor.tsx"
  ),
  { ScheduleAssignment } = await load(
    "../src/features/visits/components/schedule-management.tsx"
  ),
  { loadMaster, masterSearch, loadMemberDetail, memberDetailSearch } =
    await load("../src/features/sales-force-management/data.ts"),
  { navigationFor } = await load("../src/app/components/navigation.ts"),
  { loadDirectory } = await load("../src/features/directory/directory-data.ts");
async function mount(C, props = {}) {
  const element = document.createElement("div");
  document.body.append(element);
  const root = createRoot(element);
  await act(async () => root.render(h(C, props)));
  return {
    element,
    render: () => act(async () => root.render(h(C, props))),
    close: async () => {
      await act(async () => root.unmount());
      element.remove();
    },
  };
}
const button = (text) =>
    [...document.querySelectorAll("button")].find(
      (b) => b.textContent.trim() === text
    ),
  click = async (el) => {
    assert.ok(el);
    await act(async () => {
      const input =
        el.getAttribute("role") === "checkbox"
          ? el.closest("label")?.querySelector("input[type=checkbox]")
          : null;
      (input ?? el).click();
    });
  };
const member = { id: "../SF/001", name: "Alpha", supervisorName: "Pengawas" },
  outlet = {
    id: "out",
    name: "Outlet Aman",
    businessId: "0001",
    noRs: "RS-001",
    schedules: [
      { id: "s1", weekday: 1, updatedAt: 100 },
      { id: "s3", weekday: 3, updatedAt: 100 },
    ],
  };
test("navigation has one administrative SF destination, preserves products and Penugasan Supervisor, and retired directory loaders never call privileged/reference SF APIs", async () => {
  for (const role of ["owner", "admin", "supervisor", "sales_force"]) {
    const items = navigationFor(role);
    assert.equal(
      items.some((i) => i.title === "Daftar Sales Force"),
      false
    );
    assert.equal(
      items.filter((i) => i.to === "/master/sales-force").length,
      ["owner", "admin"].includes(role) ? 1 : 0
    );
    assert.equal(items.filter((i) => i.kind === "products").length, 1);
    assert.equal(
      items.some((i) => i.to === "/supervisor-assignments"),
      ["owner", "admin"].includes(role)
    );
  }
  let calls = 0;
  f.api = async () => {
    calls++;
    return {};
  };
  await assert.rejects(
    loadDirectory("sales-force", "", 0),
    /Kelola Sales Force/
  );
  assert.equal(calls, 0);
});
test("console renders actual server summaries, six columns, status badges and a query-safe immutable-code detail link; read-only/account-switch states hide writes and stale rows", async () => {
  f.scope = "real:owner";
  f.account = { role: "owner" };
  f.search = masterSearch({});
  f.data = {
    scope: f.scope,
    items: [
      {
        ...member,
        createdAt: 1,
        accountStatus: "active",
        supervisorUserId: "sup",
        supervisorStatus: "active",
        supervisorRole: "supervisor",
        outletCount: 2,
        scheduleCount: 4,
        references: ["schedule"],
      },
    ],
    total: 77,
    page: 1,
    next: null,
    summary: {
      total: 77,
      activeAccounts: 60,
      withoutSupervisor: 9,
      withoutOutlets: 11,
    },
  };
  const app = await mount(SalesForceManagementPage);
  assert.deepEqual(
    [...app.element.querySelectorAll("th")].map((e) => e.textContent),
    ["Sales Force", "Akun", "Supervisor", "Outlet", "Jadwal", "Tindakan"]
  );
  assert.match(app.element.textContent, /77/);
  assert.match(app.element.textContent, /60/);
  assert.match(app.element.textContent, /Pengawas/);
  assert.ok(button("Tambah Sales Force"));
  const link = app.element.querySelector("tbody a");
  assert.equal(new URL(link.href).pathname, "/master/sales-force/detail");
  assert.equal(new URL(link.href).searchParams.get("id"), member.id);
  f.account = { role: "owner", demo: { writable: false } };
  await app.render();
  assert.equal(button("Tambah Sales Force"), undefined);
  f.scope = "demo:other";
  await app.render();
  assert.doesNotMatch(app.element.textContent, /Alpha|Pengawas/);
  await app.close();
});
test("group editor carries the complete original CAS set and only changes selected weekdays; remove requires an explicit history-preserving confirmation", async () => {
  f.scope = "real:owner";
  f.account = { role: "owner" };
  const calls = [];
  f.api = async (path, init) => {
    calls.push({ path, init });
    return { changed: 1 };
  };
  let app = await mount(OutletAssignmentEditor, {
    outlet,
    member,
    mode: "edit",
    onMessage: () => {},
  });
  await click(button("Ubah hari"));
  assert.equal(document.querySelectorAll("[role=dialog]").length, 1);
  await click(
    [...document.querySelectorAll("label")]
      .find((l) => l.textContent.trim() === "Rabu")
      .querySelector("[role=checkbox]")
  );
  await click(button("Simpan Penugasan"));
  let sent = JSON.parse(calls[0].init.body);
  assert.deepEqual(sent.expected, outlet.schedules);
  assert.deepEqual(sent.weekdays, [1]);
  assert.equal(sent.salesForceId, member.id);
  assert.equal(calls[0].path, "/schedule-management/outlet");
  await app.close();
  app = await mount(OutletAssignmentEditor, {
    outlet,
    member,
    mode: "remove",
    onMessage: () => {},
  });
  await click(button("Lepas Outlet"));
  assert.equal(document.querySelectorAll("[role=alertdialog]").length, 1);
  assert.match(
    document.body.textContent,
    /laporan stok historis tetap disimpan/
  );
  assert.equal(calls.length, 1);
  await click(button("Ya, lepas penugasan"));
  sent = JSON.parse(calls[1].init.body);
  assert.deepEqual(sent.weekdays, []);
  assert.deepEqual(sent.expected, outlet.schedules);
  await app.close();
});
test("fixed-member assignment reuses the bounded existing preview/creation dialog without another member picker or nested dialog", async () => {
  f.scope = "real:owner";
  f.account = { role: "owner" };
  const calls = [];
  f.api = async (path, init) => {
    calls.push({ path, init });
    if (path.startsWith("/schedule-management/outlets"))
      return { items: [{ ...outlet, weekdays: [] }], next: null };
    if (path.endsWith("/preview"))
      return { created: 1, existing: 0, requested: 1 };
    return { changed: 1, existing: 0 };
  };
  const app = await mount(ScheduleAssignment, {
    fixedMember: member,
    triggerLabel: "Tugaskan Outlet",
    onMessage: () => {},
  });
  await click(button("Tugaskan Outlet"));
  assert.equal(document.querySelector("#schedule-member"), null);
  assert.equal(document.querySelectorAll("[role=dialog]").length, 1);
  await click(
    [...document.querySelectorAll("label")]
      .find((l) => l.textContent.trim() === "Senin")
      .querySelector("[role=checkbox]")
  );
  await click(
    [...document.querySelectorAll("label")]
      .find((l) => l.textContent.includes("Outlet Aman"))
      .querySelector("[role=checkbox]")
  );
  assert.equal(button("Simpan Jadwal").disabled, true);
  await click(button("Pratinjau penugasan"));
  await click(button("Simpan Jadwal"));
  const sent = JSON.parse(
    calls.find((c) => c.path.endsWith("/bulk")).init.body
  );
  assert.equal(sent.salesForceId, member.id);
  assert.deepEqual(sent.weekdays, [1]);
  assert.deepEqual(sent.outletIds, ["out"]);
  await app.close();
});
test("management/detail loaders request only bounded active-tab data, pass abort and reject a response from a changed account", async () => {
  f.scope = "real:owner";
  const calls = [],
    signal = new AbortController().signal;
  f.api = async (path, init) => {
    calls.push({ path, init });
    return path.startsWith("/admin/sales-force/outlet-assignments")
      ? { items: [outlet], total: 1, page: 1 }
      : { items: [member], summary: { total: 1 }, total: 1, page: 1 };
  };
  await assert.rejects(
    loadMemberDetail("", memberDetailSearch({}), signal),
    (error) => error.status === 400
  );
  assert.equal(
    calls.length,
    0,
    "a missing detail code cannot silently select the first master record"
  );
  await loadMaster(
    masterSearch({ q: "A", account: "active", outlet: "unassigned", page: 2 }),
    signal
  );
  let params = new URL(calls[0].path, "http://localhost").searchParams;
  assert.equal(params.get("view"), "management");
  assert.equal(params.get("page"), "2");
  assert.equal(params.get("account"), "active");
  assert.equal(calls[0].init.signal, signal);
  calls.length = 0;
  await loadMemberDetail(
    member.id,
    memberDetailSearch({ id: member.id, tab: "info" }),
    signal
  );
  assert.equal(calls.length, 1);
  calls.length = 0;
  await loadMemberDetail(
    member.id,
    memberDetailSearch({ id: member.id, tab: "outlets", page: 3 }),
    signal
  );
  assert.equal(calls.length, 2);
  params = new URL(calls[1].path, "http://localhost").searchParams;
  assert.equal(params.get("id"), member.id);
  assert.equal(params.get("page"), "3");
  assert.equal(calls[1].init.signal, signal);
  f.api = async () => {
    f.scope = "demo:other";
    return { items: [], total: 0, page: 1 };
  };
  await assert.rejects(loadMaster(masterSearch({}), signal), /Akun berubah/);
});
