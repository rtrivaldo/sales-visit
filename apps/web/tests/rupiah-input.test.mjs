import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test, after } from "node:test";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";
import { Window } from "happy-dom";

import { parseVisitAnswer } from "../../../packages/contracts/src/visit-report.ts";
const window = new Window({ url: "http://localhost" });
for (const key of [
  "window",
  "document",
  "HTMLElement",
  "HTMLInputElement",
  "Element",
  "Node",
  "Event",
  "MouseEvent",
  "KeyboardEvent",
  "MutationObserver",
  "ResizeObserver",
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
const { createElement, act, useState } = await import("react"),
  { createRoot } = await import("react-dom/client");
const bundle = await build({
  entryPoints: [
    fileURLToPath(
      new URL(
        "../src/features/visits/components/rupiah-input.tsx",
        import.meta.url
      )
    ),
  ],
  bundle: true,
  write: false,
  format: "cjs",
  platform: "node",
  jsx: "automatic",
  external: ["react", "react/*", "react-dom", "react-dom/*"],
  tsconfig: fileURLToPath(new URL("../tsconfig.app.json", import.meta.url)),
});
const module = { exports: {} };
new Function("require", "module", "exports", bundle.outputFiles[0].text)(
  createRequire(import.meta.url),
  module,
  module.exports
);
const { RupiahInput } = module.exports;
after(() => window.happyDOM.abort());
async function mount(initial = "") {
  let set;
  const values = [];
  function Harness() {
    const [value, setValue] = useState(initial);
    set = setValue;
    return createElement(
      "div",
      null,
      createElement(RupiahInput, {
        id: "amount",
        value,
        onValueChange: (v) => {
          values.push(v);
          setValue(v);
        },
        "aria-label": "Total Belanja",
      }),
      createElement("output", null, value)
    );
  }
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(createElement(Harness)));
  const input = container.querySelector("input");
  input.focus();
  return {
    input,
    values,
    raw: () => container.querySelector("output").textContent,
    reset: async (v) => act(async () => set(v)),
    dispose: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}
async function change(
  input,
  text,
  start = text.length,
  end = start,
  event = {}
) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value"
    ).set.call(input, text);
    input.setSelectionRange(start, end);
    input.dispatchEvent(
      event.generic === false
        ? new window.InputEvent("input", {
            bubbles: true,
            inputType: event.inputType ?? "",
            data: event.data ?? null,
          })
        : new window.Event("input", { bubbles: true })
    );
  });
}

async function edit(
  view,
  {
    start = view.input.selectionStart ?? view.input.value.length,
    end = start,
    text = "",
    inputType = "insertText",
    before = true,
    keyboard = false,
    generic = true,
  } = {}
) {
  const input = view.input;
  input.setSelectionRange(start, end);
  await act(async () => {
    if (keyboard)
      input.dispatchEvent(
        new window.KeyboardEvent("keydown", {
          bubbles: true,
          key: inputType === "deleteContentBackward" ? "Backspace" : "Delete",
        })
      );
    if (before)
      input.dispatchEvent(
        inputType === null
          ? new window.Event("beforeinput", { bubbles: true })
          : new window.InputEvent("beforeinput", {
              bubbles: true,
              inputType,
              data: null,
            })
      );
  });
  let from = start,
    to = end;
  if (start === end && inputType === "deleteContentBackward")
    from = Math.max(0, start - 1);
  if (start === end && inputType === "deleteContentForward")
    to = Math.min(input.value.length, end + 1);
  await change(
    input,
    input.value.slice(0, from) + text + input.value.slice(to),
    from + text.length,
    from + text.length,
    { generic, inputType, data: null }
  );
}
async function paste(view, text) {
  await act(async () =>
    view.input.dispatchEvent(new window.Event("paste", { bubbles: true }))
  );
  const start = view.input.selectionStart ?? 0,
    end = view.input.selectionEnd ?? start;
  await change(
    view.input,
    view.input.value.slice(0, start) + text + view.input.value.slice(end),
    start + text.length
  );
}

test("sequential typing regroups every change even when inputType and data are absent", async () => {
  const view = await mount();
  try {
    for (const digit of "1000000")
      await change(view.input, view.input.value + digit);
    assert.equal(view.input.value, "1.000.000");
    assert.equal(view.raw(), "1000000");
  } finally {
    await view.dispose();
  }
});
test("all expected amounts and replacement events preserve raw numeric form values", async (t) => {
  for (const event of [
    { generic: true },
    { generic: false, inputType: "", data: null },
    { generic: false, inputType: "insertReplacementText", data: null },
    { generic: false, inputType: "insertText", data: null },
  ])
    await t.test(JSON.stringify(event), async () => {
      const view = await mount();
      try {
        const expected = {
          100: "100",
          1000: "1.000",
          10000: "10.000",
          100000: "100.000",
          1000000: "1.000.000",
          10000000: "10.000.000",
        };
        for (const digit of "10000000") {
          await change(
            view.input,
            view.input.value + digit,
            undefined,
            undefined,
            event
          );
          if (expected[view.raw()])
            assert.equal(view.input.value, expected[view.raw()]);
          assert.equal(
            parseVisitAnswer("totalPurchase", view.raw()),
            Number(view.raw())
          );
          assert.equal(
            parseVisitAnswer("digiposBalance", view.raw()),
            Number(view.raw())
          );
        }
        assert.equal(view.input.type, "text");
        assert.equal(view.input.inputMode, "numeric");
        assert.equal(view.raw(), "10000000");
      } finally {
        await view.dispose();
      }
    });
});
test("middle insertion and range replacement restore the caret by logical digits, not punctuation offsets", async () => {
  const view = await mount("12345");
  try {
    await edit(view, { start: 2, text: "9", inputType: null });
    assert.equal(view.input.value, "129.345");
    assert.equal(view.raw(), "129345");
    assert.equal(view.input.selectionStart, 3);
    await view.reset("1234567");
    await edit(view, {
      start: 2,
      end: 5,
      text: "9",
      inputType: "insertReplacementText",
    });
    assert.equal(view.input.value, "19.567");
    assert.equal(view.raw(), "19567");
    assert.equal(view.input.selectionStart, 2);
    await edit(view, { start: 0, text: "8" });
    assert.equal(view.raw(), "819567");
    assert.equal(view.input.selectionStart, 1);
  } finally {
    await view.dispose();
  }
});
test("backspace/delete remove logical digits around separators without getting stuck", async () => {
  const view = await mount("1234");
  try {
    await edit(view, { start: 2, inputType: "deleteContentBackward" });
    assert.equal(view.input.value, "234");
    assert.equal(view.input.selectionStart, 0);
    await view.reset("1234");
    await edit(view, { start: 1, inputType: "deleteContentForward" });
    assert.equal(view.input.value, "134");
    assert.equal(view.input.selectionStart, 1);
    await view.reset("1000");
    await edit(view, { start: 5, inputType: "deleteContentBackward" });
    assert.equal(view.input.value, "100");
    assert.equal(view.raw(), "100");
    assert.equal(view.input.selectionStart, 3);
    await view.reset("1234567");
    await edit(view, { start: 1, end: 5, inputType: "deleteContentBackward" });
    assert.equal(view.input.value, "1.567");
    assert.equal(view.raw(), "1567");
    assert.equal(view.input.selectionStart, 1);
    await view.reset("1234");
    await edit(view, {
      start: 2,
      inputType: "deleteContentBackward",
      before: false,
      keyboard: true,
    });
    assert.equal(view.raw(), "234");
    await view.reset("1234");
    await edit(view, {
      start: 2,
      inputType: "deleteContentBackward",
      before: false,
      keyboard: false,
      generic: false,
    });
    assert.equal(
      view.input.value,
      "1.234",
      "without pre-edit selection evidence, cross punctuation without guessing a digit deletion"
    );
  } finally {
    await view.dispose();
  }
});
test("formatted/unformatted paste, select-all, clear, invalid drafts and overflow keep strict numeric validation", async () => {
  const view = await mount();
  try {
    for (const [text, raw, display] of [
      ["1000000", "1000000", "1.000.000"],
      ["Rp1.000.000", "1000000", "1.000.000"],
      ["Rp 1.000.000", "1000000", "1.000.000"],
      ["1 000 000", "1000000", "1.000.000"],
    ]) {
      view.input.select();
      await paste(view, text);
      assert.equal(view.raw(), raw);
      assert.equal(view.input.value, display);
      assert.equal(view.input.selectionStart, display.length);
    }
    for (const bad of ["1.00", "1,5", "-100", "abc100", "1.000,50"]) {
      view.input.select();
      await paste(view, bad);
      assert.equal(view.raw(), bad);
      assert.equal(parseVisitAnswer("totalPurchase", view.raw()), undefined);
    }
    view.input.select();
    await paste(view, "9007199254740991");
    assert.equal(view.raw(), "9007199254740991");
    assert.equal(
      parseVisitAnswer("totalPurchase", view.raw()),
      Number.MAX_SAFE_INTEGER
    );
    await edit(view, { start: view.input.value.length, text: "0" });
    assert.equal(view.raw(), "90071992547409910");
    assert.equal(parseVisitAnswer("totalPurchase", view.raw()), undefined);
    assert.equal(view.input.value, "90.071.992.547.409.910");
    view.input.select();
    await edit(view, {
      start: 0,
      end: view.input.value.length,
      inputType: "deleteContentBackward",
    });
    assert.equal(view.input.value, "");
    assert.equal(view.raw(), "");
    assert.equal(parseVisitAnswer("totalPurchase", view.raw()), undefined);
    await paste(view, "0");
    assert.equal(view.raw(), "0");
    assert.equal(parseVisitAnswer("totalPurchase", view.raw()), 0);
  } finally {
    await view.dispose();
  }
});
test("composition is not reformatted mid-edit; the committed numeric draft is normalized once composition ends", async () => {
  const view = await mount("100");
  try {
    await act(async () =>
      view.input.dispatchEvent(
        new window.CompositionEvent("compositionstart", { bubbles: true })
      )
    );
    await change(view.input, "1000");
    assert.equal(view.input.value, "1000");
    assert.equal(view.raw(), "100");
    await act(async () =>
      view.input.dispatchEvent(
        new window.CompositionEvent("compositionend", {
          bubbles: true,
          data: "0",
        })
      )
    );
    assert.equal(view.input.value, "1.000");
    assert.equal(view.raw(), "1000");
    await act(async () =>
      view.input.dispatchEvent(
        new window.CompositionEvent("compositionstart", { bubbles: true })
      )
    );
    await change(view.input, "10000");
    await act(async () => view.input.blur());
    assert.equal(view.raw(), "10000");
    assert.equal(view.input.value, "10.000");
  } finally {
    await view.dispose();
  }
});
test("currency-prefix spacing from Intl cannot put a second Rp into the editable value", async (t) => {
  t.mock.method(Intl, "NumberFormat", function () {
    return { format: (value) => "Rp" + value };
  });
  const view = await mount();
  try {
    for (const digit of "1000000")
      await change(view.input, view.input.value + digit, undefined, undefined, {
        generic: false,
        inputType: "insertText",
        data: digit,
      });
    assert.equal(view.input.value, "1.000.000");
    assert.equal(view.raw(), "1000000");
    assert.equal(
      view.input.parentElement.querySelector('[data-slot="input-group-addon"]')
        .textContent,
      "Rp"
    );
  } finally {
    await view.dispose();
  }
});
test("caret commits synchronously across rapid edits and parent resets, without queued RAF callbacks", async () => {
  const view = await mount("12345");
  try {
    await edit(view, { start: 1, text: "9" });
    assert.equal(view.input.selectionStart, 2);
    await edit(view, { start: 2, text: "8" });
    assert.equal(view.raw(), "1982345");
    assert.equal(view.input.selectionStart, 4);
    await view.reset("");
    assert.equal(view.input.value, "");
    await view.reset("1000000");
    assert.equal(view.input.value, "1.000.000");
    assert.ok(!view.input.value.includes("Rp"));
  } finally {
    await view.dispose();
  }
});
