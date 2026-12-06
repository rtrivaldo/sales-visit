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
          b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
            loader: "jsx",
            contents: `export const accountCacheKey=()=>globalThis.searchFixture.scope;export const api=(...args)=>globalThis.searchFixture.api(...args);`,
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
// Actual per-row product request/keyboard/focus coverage lives in operational-ui.test.mjs.
