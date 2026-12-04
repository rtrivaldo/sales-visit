import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

import { createTelegramDiagnosticFilter } from "./telegram-diagnostics.mjs";
const safe = {
  event: "telegram_runtime_failure",
  layer: "bot",
  stage: "service_binding",
  operation: "me",
  updateId: 42,
  updateType: "message",
  httpStatus: 500,
  handled: false,
  classification: "database_query",
  errorType: "Error",
  telegramErrorCode: null,
  diagnosticId: null,
  stack: [{ file: "worker.js", line: 12, column: 34 }],
};
const envelope = {
  event: {
    request: {
      url: "https://private.invalid/?token=PRIVATE_TOKEN",
      headers: {
        Authorization: "Bearer PRIVATE_SESSION",
        "X-Telegram-Bot-Api-Secret-Token": "PRIVATE_SECRET",
      },
      body: "PRIVATE_BODY",
    },
  },
  exceptions: [{ message: "PRIVATE_PERSON", stack: "PRIVATE_STACK" }],
  logs: [
    { message: ["PRIVATE_BODY"] },
    { message: [JSON.stringify({ ...safe, secret: "PRIVATE_TOKEN" })] },
  ],
};
test("live tail filter strips request/exception envelopes and revalidates only safe diagnostic fields across pretty/JSONL chunks", () => {
  const output = [],
    consume = createTelegramDiagnosticFilter((line) =>
      output.push(JSON.parse(line))
    );
  const wire =
    "CLI private noise\n" +
    JSON.stringify(envelope, null, 2) +
    "\n" +
    JSON.stringify({
      ...safe,
      operation: "PRIVATE_TOKEN",
      stack: [{ file: "https://private/PRIVATE_TOKEN.js", line: 1, column: 1 }],
    }) +
    "\n";
  for (let i = 0; i < wire.length; i += 7) consume(wire.slice(i, i + 7));
  assert.deepEqual(output[0], safe);
  assert.equal(output.length, 2);
  assert.equal(output[1].operation, "other");
  assert.deepEqual(output[1].stack, []);
  assert.doesNotMatch(
    JSON.stringify(output),
    /PRIVATE_|https?:|authorization|headers|exceptions/i
  );
});
test("oversized, malformed and truncated frames are dropped; CLI prints no surrounding private data", () => {
  const output = [],
    consume = createTelegramDiagnosticFilter((line) => output.push(line));
  consume(JSON.stringify({ ignored: "PRIVATE_BODY".repeat(100000) }));
  consume("{bad json}\n");
  consume(JSON.stringify(safe));
  consume('{"unclosed":"PRIVATE_TOKEN');
  assert.equal(output.length, 1);
  assert.deepEqual(JSON.parse(output[0]), safe);
  const result = spawnSync(
    process.execPath,
    ["scripts/telegram-diagnostics.mjs"],
    { input: JSON.stringify(envelope, null, 2), encoding: "utf8" }
  );
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  assert.deepEqual(JSON.parse(result.stdout), safe);
});
