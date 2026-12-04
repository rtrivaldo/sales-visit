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
  "Element",
  "Node",
  "Event",
  "MouseEvent",
  "MutationObserver",
  "ResizeObserver",
  "HTMLInputElement",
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
const { createElement, useState, act } = await import("react"),
  { createRoot } = await import("react-dom/client");
const fixture = (globalThis.searchFixture = {
  scope: "real:user:1",
  api: () => Promise.resolve({ items: [] }),
});
async function component(entry, name) {
  const result = await build({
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
        name: "fixtures",
        setup(b) {
          b.onResolve({ filter: /features\/auth\/session$/ }, () => ({
            path: "session",
            namespace: "fixture",
          }));
          b.onResolve({ filter: /\.\/stock-report-fields$/ }, () => ({
            path: "stock",
            namespace: "fixture",
          }));
          b.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({
            loader: "jsx",
            contents:
              path === "session"
                ? `export const accountCacheKey=()=>globalThis.searchFixture.scope;export const api=(...args)=>globalThis.searchFixture.api(...args);`
                : `import{createElement}from'react';export const StockReportFields=({catalog})=>createElement('output',null,catalog.map(p=>p.name).join(','));`,
          }));
        },
      },
    ],
  });
  const m = { exports: {} };
  new Function("require", "module", "exports", result.outputFiles[0].text)(
    createRequire(import.meta.url),
    m,
    m.exports
  );
  return m.exports[name];
}
const Search = await component(
    "../src/components/debounced-search-input.tsx",
    "DebouncedSearchInput"
  ),
  Products = await component(
    "../src/features/stock-reports/components/visit-stock-fields.tsx",
    "VisitStockFields"
  );
async function mount(Component) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(createElement(Component)));
  return {
    container,
    root,
    dispose: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}
async function input(element, value) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value"
    ).set.call(element, value);
    element.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
}

test("search input is immediate; 300ms debounce coalesces typing, resets pagination once, handles clear/back/scope and unmount cancellation", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let external, reset;
  const calls = [];
  function Harness() {
    const [value, setValue] = useState(""),
      [page, setPage] = useState(50),
      [resetVersion, setResetVersion] = useState(0);
    external = setValue;
    reset = () => setResetVersion((n) => n + 1);
    return createElement(
      "div",
      null,
      createElement(Search, {
        key: resetVersion,
        value,
        onValueChange: (q) => {
          calls.push(q);
          setValue(q);
          setPage(0);
        },
      }),
      createElement("output", null, page)
    );
  }
  const view = await mount(Harness);
  let element = view.container.querySelector("input");
  await input(element, "a");
  await input(element, "alpha");
  assert.equal(element.value, "alpha");
  assert.deepEqual(calls, []);
  await act(async () => t.mock.timers.tick(299));
  assert.deepEqual(calls, []);
  await act(async () => t.mock.timers.tick(1));
  assert.deepEqual(calls, ["alpha"]);
  assert.equal(view.container.querySelector("output").textContent, "0");
  await input(element, " beta ");
  await act(async () => external(""));
  assert.equal(element.value, "");
  await act(async () => t.mock.timers.tick(300));
  assert.deepEqual(calls, ["alpha"]);
  await input(element, "pending-clear-with-unchanged-url");
  await act(async () => reset());
  element = view.container.querySelector("input");
  assert.equal(element.value, "");
  await act(async () => t.mock.timers.tick(300));
  assert.deepEqual(calls, ["alpha"]);
  await act(async () => external("back"));
  assert.equal(element.value, "back");
  await act(async () => t.mock.timers.tick(300));
  assert.deepEqual(calls, ["alpha"]);
  await input(element, "stale-scope");
  fixture.scope = "demo:user:2";
  await act(async () => view.root.render(createElement(Harness)));
  await act(async () => t.mock.timers.tick(300));
  assert.deepEqual(calls, ["alpha"]);
  await input(element, "unmounted");
  await view.dispose();
  await act(async () => t.mock.timers.tick(1000));
  assert.deepEqual(calls, ["alpha"]);
});
test("debounced product search aborts replaced requests and rejects responses arriving out of order", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const requests = [];
  fixture.api = (path, options) =>
    new Promise((resolve) => requests.push({ path, options, resolve }));
  const view = await mount(() =>
    createElement(Products, {
      enabled: true,
      rows: [],
      errors: {},
      onToggle: () => {},
      onChange: () => {},
    })
  );
  assert.equal(requests.length, 1);
  await input(view.container.querySelector("input"), "baru");
  await act(async () => t.mock.timers.tick(299));
  assert.equal(requests.length, 1);
  await act(async () => t.mock.timers.tick(1));
  assert.equal(requests.length, 2);
  assert.ok(requests[0].options.signal.aborted);
  await act(async () =>
    requests[1].resolve({ items: [{ id: "new", name: "Baru" }] })
  );
  await act(async () =>
    requests[0].resolve({ items: [{ id: "old", name: "Lama" }] })
  );
  assert.equal(view.container.querySelector("output").textContent, "Baru");
  assert.match(requests[1].path, /q=baru/);
  await input(view.container.querySelector("input"), "");
  await act(async () => t.mock.timers.tick(300));
  assert.equal(requests.length, 3);
  assert.doesNotMatch(requests[2].path, /q=/);
  await view.dispose();
  assert.ok(requests[2].options.signal.aborted);
});
