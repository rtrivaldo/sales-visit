import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";
import { Window } from "happy-dom";

import { installFreshness } from "../src/features/auth/freshness.ts";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
test("focus, reconnect and visibility revalidate once, respect hidden tabs/throttle and unsubscribe without polling", async () => {
  const window = new Window(),
    page = window.document;
  let time = 0,
    calls = 0,
    release;
  Object.defineProperty(page, "visibilityState", {
    configurable: true,
    value: "visible",
  });
  const dispose = installFreshness(
    () => {
      calls++;
      return new Promise((resolve) => {
        release = resolve;
      });
    },
    window,
    page,
    () => time
  );
  window.dispatchEvent(new window.Event("focus"));
  window.dispatchEvent(new window.Event("online"));
  page.dispatchEvent(new window.Event("visibilitychange"));
  assert.equal(calls, 1);
  release();
  await settle();
  time = 14999;
  window.dispatchEvent(new window.Event("focus"));
  assert.equal(calls, 1);
  time = 15000;
  window.dispatchEvent(new window.Event("online"));
  assert.equal(calls, 2);
  release();
  await settle();
  Object.defineProperty(page, "visibilityState", {
    configurable: true,
    value: "hidden",
  });
  time = 30000;
  window.dispatchEvent(new window.Event("focus"));
  assert.equal(calls, 2);
  Object.defineProperty(page, "visibilityState", {
    configurable: true,
    value: "visible",
  });
  page.dispatchEvent(new window.Event("visibilitychange"));
  assert.equal(calls, 3);
  release();
  await settle();
  dispose();
  time = 45000;
  window.dispatchEvent(new window.Event("online"));
  assert.equal(calls, 3);
  await window.happyDOM.close();
});
test("a failed revalidation can recover on the next lifecycle event", async () => {
  const window = new Window();
  Object.defineProperty(window.document, "visibilityState", {
    value: "visible",
  });
  let calls = 0,
    time = 0;
  const dispose = installFreshness(
    async () => {
      calls++;
      throw new Error("offline");
    },
    window,
    window.document,
    () => time
  );
  window.dispatchEvent(new window.Event("focus"));
  await settle();
  time = 15000;
  window.dispatchEvent(new window.Event("online"));
  await settle();
  assert.equal(calls, 2);
  dispose();
  await window.happyDOM.close();
});
test("session scope includes realm/account/role/generation without tokens, and old in-flight data cannot cross a persona change", async (t) => {
  const window = new Window();
  const previousStorage = Object.getOwnPropertyDescriptor(
      globalThis,
      "sessionStorage"
    ),
    previousFetch = globalThis.fetch;
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: window.sessionStorage,
  });
  t.after(async () => {
    globalThis.fetch = previousFetch;
    if (previousStorage)
      Object.defineProperty(globalThis, "sessionStorage", previousStorage);
    else delete globalThis.sessionStorage;
    await window.happyDOM.close();
  });
  const bundle = await build({
    entryPoints: [
      fileURLToPath(
        new URL("../src/features/auth/session.ts", import.meta.url)
      ),
    ],
    bundle: true,
    write: false,
    format: "cjs",
    platform: "node",
    external: ["react"],
    define: {
      "import.meta.env.VITE_API_URL": JSON.stringify("https://api.example"),
    },
  });
  const module = { exports: {} };
  new Function("require", "module", "exports", bundle.outputFiles[0].text)(
    createRequire(import.meta.url),
    module,
    module.exports
  );
  const session = module.exports;
  assert.equal(
    session.safeReturn("/stock-reports/new"),
    "/stock-reports/new",
    "legacy bookmarks survive authentication before canonical redirection"
  );
  assert.equal(session.safeReturn("//evil.example"), "/overview");
  let generation = 0,
    realm = "demo",
    role = "admin",
    writable = true,
    release,
    lastSignal;
  const account = () => ({
    id: "identical-user",
    name: "Akun",
    role,
    salesForceId: null,
    realm,
    ...(realm === "demo" ? { demo: { environment: "local", writable } } : {}),
  });
  globalThis.fetch = async (url, options) => {
    const path = new URL(url).pathname;
    if (path === "/auth/demo/login" || path === "/auth/telegram")
      return Response.json({
        token:
          (realm === "demo" ? "demo." : "") + String(++generation).repeat(64),
        account: account(),
      });
    if (path === "/auth/me") return Response.json({ account: account() });
    lastSignal = options.signal;
    return new Promise((resolve, reject) => {
      release = resolve;
      options.signal.addEventListener(
        "abort",
        () => reject(options.signal.reason),
        { once: true }
      );
    });
  };
  await session.finishDemoLogin("identical-user");
  const demoScope = session.accountCacheKey();
  assert.match(demoScope, /demo/);
  assert.ok(!demoScope.includes("1".repeat(64)));
  const pending = session.api("/products");
  realm = "real";
  await session.finishLogin("verified-elsewhere", "challenge");
  const realScope = session.accountCacheKey();
  assert.notEqual(realScope, demoScope);
  release(Response.json([{ name: "Old demo data" }]));
  await assert.rejects(pending, session.SessionChangedError);
  assert.equal(session.currentAccount().realm, "real");
  const staleRole = session.api("/products");
  role = "supervisor";
  await session.restoreSession();
  assert.notEqual(session.accountCacheKey(), realScope);
  release(Response.json([{ name: "Old Admin data" }]));
  await assert.rejects(
    staleRole,
    session.SessionChangedError,
    "role changes reject old data even with an unchanged credential"
  );
  const controller = new AbortController(),
    cancelled = session.api("/products", { signal: controller.signal });
  assert.notEqual(
    lastSignal,
    controller.signal,
    "caller cancellation composes with the request timeout"
  );
  controller.abort(new DOMException("cancelled", "AbortError"));
  assert.equal(lastSignal.aborted, true);
  await assert.rejects(cancelled, (error) => error.name === "AbortError");
  const before = session.accountCacheKey();
  await session.finishLogin("verified-elsewhere", "fresh-challenge");
  assert.notEqual(
    session.accountCacheKey(),
    before,
    "new credential generation invalidates same-account state"
  );
  realm = "demo";
  await session.finishDemoLogin("identical-user");
  const staleWritable = session.api("/products"),
    writableScope = session.accountCacheKey();
  writable = false;
  await session.restoreSession();
  assert.notEqual(session.accountCacheKey(), writableScope);
  release(Response.json([{ name: "Old writable context" }]));
  await assert.rejects(staleWritable, session.SessionChangedError);
  session.clearSession();
  assert.equal(session.currentAccount(), null);
  assert.match(session.accountCacheKey(), /^anonymous:/);
});
