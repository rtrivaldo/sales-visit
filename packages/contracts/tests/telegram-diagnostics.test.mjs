import assert from "node:assert/strict";
import { test } from "node:test";

import {
  telegramDiagnostic,
  reportTelegramFailure,
} from "../src/telegram-diagnostics.ts";

const context = {
  layer: "bot",
  stage: "bot_initialization",
  operation: "getMe",
  updateId: 42,
  updateType: "message",
  httpStatus: 500,
};
const secrets = [
  "123456789:AA_PRIVATE_TOKEN",
  "WEBHOOK_PRIVATE",
  "Bearer SESSION_PRIVATE",
  "PRIVATE_PERSON",
  "PRIVATE_BODY",
  "user@example.invalid",
];
function hostileError(name = "GrammyError") {
  const error = new Error(
    secrets.join(" ") +
      " https://api.telegram.org/bot" +
      secrets[0] +
      "/getMe?secret=" +
      secrets[1]
  );
  error.name = name;
  error.error_code = 401;
  error.method = "getMe";
  error.payload = { text: secrets[4], chat_id: 987654321 };
  error.stack =
    error.message +
    "\n at PRIVATE_PERSON (https://api.telegram.org/bot" +
    secrets[0] +
    "/index.js:12:34)\n at evil (" +
    secrets[5] +
    ":23:45)";
  error.toJSON = () => {
    throw new Error("Never serialize the exception");
  };
  return error;
}
function safe(value) {
  const serialized = JSON.stringify(value);
  for (const secret of secrets) assert.ok(!serialized.includes(secret), secret);
  assert.doesNotMatch(serialized, /https?:|chat_id|payload|authorization/i);
}
test("nested grammY failures emit only allowlisted diagnostic fields and source locations", () => {
  const diagnostic = telegramDiagnostic(
    { name: "BotError", error: hostileError() },
    context
  );
  assert.equal(diagnostic.classification, "telegram_api");
  assert.equal(diagnostic.telegramErrorCode, 401);
  assert.equal(diagnostic.errorType, "GrammyError");
  assert.equal(diagnostic.updateId, 42);
  assert.deepEqual(diagnostic.stack, [
    { file: "index.js", line: 12, column: 34 },
  ]);
  safe(diagnostic);
});
test("database, unsafe bootstrap, realm, timeout and unknown errors remain classifiable without messages", () => {
  for (const [message, classification] of [
    [
      "D1_ERROR: no such table: first_owner_bootstrap PRIVATE_BODY",
      "database_query",
    ],
    [
      "Unsafe original bootstrap evidence; audited recovery required PRIVATE_PERSON",
      "owner_evidence_unsafe",
    ],
    ["Database demo belum diinisialisasi. PRIVATE_PERSON", "realm_resolution"],
    ["Request timed out after 10000 ms PRIVATE_BODY", "webhook_timeout"],
    ["PRIVATE_BODY", "unknown"],
  ]) {
    const value = telegramDiagnostic(new Error(message), context);
    assert.equal(value.classification, classification);
    safe(value);
  }
});
test("hostile getters, cycles and arbitrary method/name/path strings cannot leak or break reporting", () => {
  const error = { name: secrets[0], message: secrets[1], stack: secrets[2] };
  error.cause = error;
  Object.defineProperty(error, "error", {
    get() {
      throw new Error(secrets[3]);
    },
  });
  const value = telegramDiagnostic(error, {
    ...context,
    operation: secrets[4],
    stage: secrets[5],
    updateId: -1,
  });
  assert.equal(value.operation, "other");
  assert.equal(value.stage, "webhook_processing");
  assert.equal(value.updateId, null);
  safe(value);
  assert.equal(telegramDiagnostic(null, context).classification, "unknown");
});
test("logger receives one JSON string, never an error object or unsanitized extra fields", (t) => {
  const calls = [];
  t.mock.method(console, "error", (...args) => calls.push(args));
  reportTelegramFailure(hostileError(), {
    ...context,
    handled: true,
    httpStatus: 200,
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].length, 1);
  assert.equal(typeof calls[0][0], "string");
  const value = JSON.parse(calls[0][0]);
  assert.equal(value.httpStatus, 200);
  assert.equal(value.handled, true);
  safe(value);
});
