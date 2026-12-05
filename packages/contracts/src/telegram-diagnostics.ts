// Deliberately allowlisted telemetry. Never serialize errors, messages, payloads,
// headers, URLs, actor IDs or arbitrary RPC/Telegram method names.
export type TelegramStage =
  | "request_parsing"
  | "command_installation"
  | "bot_initialization"
  | "middleware"
  | "service_binding"
  | "identity_operation"
  | "realm_resolution"
  | "owner_bootstrap"
  | "api_handler"
  | "telegram_response"
  | "command_menu"
  | "webhook_processing";
export const identityMethods = [
  "business",
  "demoAccounts",
  "demoLogin",
  "demoStatus",
  "demoLogout",
  "visitWizard",
  "ownSchedule",
  "listSchedules",
  "createSchedule",
  "listOutlets",
  "getOutlet",
  "createOutlet",
  "updateOutlet",
  "deleteOutlet",
  "register",
  "me",
  "users",
  "setRole",
  "disable",
  "enable",
  "pending",
  "approve",
  "reject",
] as const;
const stages = new Set<string>([
  "request_parsing",
  "command_installation",
  "bot_initialization",
  "middleware",
  "service_binding",
  "identity_operation",
  "realm_resolution",
  "owner_bootstrap",
  "api_handler",
  "telegram_response",
  "command_menu",
  "webhook_processing",
]);
const operations = new Set<string>([
  ...identityMethods,
  "getMe",
  "sendMessage",
  "sendDocument",
  "getFile",
  "setMyCommands",
  "answerCallbackQuery",
  "editMessageText",
]);
const names = new Set([
  "Error",
  "TypeError",
  "ReferenceError",
  "RangeError",
  "SyntaxError",
  "AbortError",
  "TimeoutError",
  "GrammyError",
  "HttpError",
  "BotError",
]);
export interface TelegramDiagnosticContext {
  layer: "bot" | "api";
  stage: TelegramStage;
  operation?: string;
  updateId?: number;
  updateType?: "message" | "callback_query" | "other";
  httpStatus: number | null;
  diagnosticId?: string;
  handled?: boolean;
}
function field(value: unknown, key: string): unknown {
  try {
    return value && typeof value === "object"
      ? Reflect.get(value, key)
      : undefined;
  } catch {
    return undefined;
  }
}
export function telegramDiagnostic(
  error: unknown,
  context: TelegramDiagnosticContext
) {
  const chain: unknown[] = [],
    seen = new Set<unknown>();
  let current = error;
  for (let i = 0; i < 4 && current && !seen.has(current); i++) {
    chain.push(current);
    seen.add(current);
    current = field(current, "error") ?? field(current, "cause");
  }
  const messages = chain
    .map((e) => field(e, "message"))
    .filter((m): m is string => typeof m === "string")
    .map((m) => m.slice(0, 4096))
    .join(" ");
  const uuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const remoteId = chain
    .map((e) => field(e, "message"))
    .filter((m): m is string => typeof m === "string")
    .map(
      (m) =>
        /^BotIdentity operation failed \[diagnostic:([0-9a-f-]{36})\]$/.exec(
          m
        )?.[1]
    )
    .find((id) => id !== undefined && uuid.test(id));
  const diagnosticId =
    typeof context.diagnosticId === "string" && uuid.test(context.diagnosticId)
      ? context.diagnosticId
      : (remoteId ?? null);
  const code = chain
    .map((e) => field(e, "error_code"))
    .find((n) => Number.isInteger(n) && Number(n) >= 100 && Number(n) <= 599);
  const rawName = chain
    .map((e) => field(e, "name"))
    .find(
      (n) =>
        typeof n === "string" &&
        names.has(n) &&
        n !== "Error" &&
        n !== "BotError"
    );
  const category = code
    ? "telegram_api"
    : chain.some((e) => field(e, "name") === "TimeoutError") ||
        /Request timed out after \d+ ms/.test(messages)
      ? "webhook_timeout"
      : /(?:bootstrap evidence|First Owner bootstrap|ID_TELEGRAM_OWNER_PERTAMA)/.test(
            messages
          )
        ? "owner_bootstrap"
        : /(?:D1_ERROR|SQLITE_|no such (?:table|column)|constraint failed|Incomplete D1 batch)/i.test(
              messages
            )
          ? "database_query"
          : /(?:authentication database|Database demo|DatabaseUnavailable)/.test(
                messages
              )
            ? "realm_resolution"
            : chain.some((e) => field(e, "name") === "HttpError")
              ? "telegram_transport"
              : rawName === "SyntaxError"
                ? "invalid_json"
                : rawName === "TypeError"
                  ? "type_error"
                  : "unknown";
  const classification = /Legacy Owner recovery required/.test(messages)
    ? "legacy_bootstrap_conflict"
    : /Invalid ID_TELEGRAM_OWNER_PERTAMA/.test(messages)
      ? "owner_configuration_invalid"
      : /Unsafe original bootstrap evidence|First Owner bootstrap conflict|First Owner bootstrap requires/.test(
            messages
          )
        ? "owner_evidence_unsafe"
        : category;
  const stack: { file: string; line: number; column: number }[] = [];
  for (const item of chain) {
    const value = field(item, "stack");
    if (typeof value !== "string") continue;
    // Fixed source basenames + numeric locations ONLY, not function names or paths.
    for (const match of value
      .slice(0, 12000)
      .matchAll(
        /\b((?:index|worker|commands|identity|bot-service|telegram-demo|database-context|wizard|webhook|menu|diagnostics)\.(?:ts|js)):(\d{1,8}):(\d{1,8})\b/g
      )) {
      stack.push({
        file: match[1]!,
        line: Number(match[2]),
        column: Number(match[3]),
      });
      if (stack.length === 8) break;
    }
    if (stack.length === 8) break;
  }
  return {
    event: "telegram_runtime_failure",
    layer: context.layer === "api" ? "api" : "bot",
    stage: stages.has(context.stage) ? context.stage : "webhook_processing",
    operation: operations.has(context.operation ?? "")
      ? context.operation
      : "other",
    updateId:
      Number.isSafeInteger(context.updateId) && context.updateId! >= 0
        ? context.updateId
        : null,
    updateType:
      context.updateType === "message" ||
      context.updateType === "callback_query"
        ? context.updateType
        : "other",
    httpStatus:
      typeof context.httpStatus === "number" &&
      Number.isInteger(context.httpStatus) &&
      context.httpStatus >= 100 &&
      context.httpStatus <= 599
        ? context.httpStatus
        : null,
    handled: context.handled === true,
    classification,
    errorType: rawName ?? "Error",
    telegramErrorCode: code ?? null,
    diagnosticId,
    stack,
  };
}
// Revalidate our wire events before a live-tail tool displays them. Cloudflare's
// surrounding tail envelope may contain credential-bearing request headers.
export function sanitizeTelegramDiagnosticEvent(value: unknown) {
  if (field(value, "event") !== "telegram_runtime_failure") return null;
  const clean = telegramDiagnostic(undefined, {
    layer: field(value, "layer") === "api" ? "api" : "bot",
    stage: field(value, "stage") as TelegramStage,
    operation:
      typeof field(value, "operation") === "string"
        ? (field(value, "operation") as string)
        : undefined,
    updateId: field(value, "updateId") as number,
    updateType: field(
      value,
      "updateType"
    ) as TelegramDiagnosticContext["updateType"],
    httpStatus: field(value, "httpStatus") as number,
    diagnosticId:
      typeof field(value, "diagnosticId") === "string"
        ? (field(value, "diagnosticId") as string)
        : undefined,
    handled: field(value, "handled") === true,
  });
  const classification = field(value, "classification");
  if (
    typeof classification === "string" &&
    [
      "telegram_api",
      "webhook_timeout",
      "owner_bootstrap",
      "legacy_bootstrap_conflict",
      "owner_configuration_invalid",
      "owner_evidence_unsafe",
      "database_query",
      "realm_resolution",
      "telegram_transport",
      "invalid_json",
      "type_error",
      "unknown",
    ].includes(classification)
  )
    clean.classification = classification as typeof clean.classification;
  const name = field(value, "errorType");
  if (typeof name === "string" && names.has(name)) clean.errorType = name;
  const code = field(value, "telegramErrorCode");
  if (Number.isInteger(code) && Number(code) >= 100 && Number(code) <= 599)
    clean.telegramErrorCode = code as number;
  const stack = field(value, "stack");
  if (Array.isArray(stack))
    for (const frame of stack.slice(0, 8)) {
      const file = field(frame, "file"),
        line = field(frame, "line"),
        column = field(frame, "column");
      if (
        typeof file === "string" &&
        /^(?:index|worker|commands|identity|bot-service|telegram-demo|database-context|wizard|webhook|menu|diagnostics)\.(?:ts|js)$/.test(
          file
        ) &&
        Number.isInteger(line) &&
        Number(line) >= 0 &&
        Number(line) < 100000000 &&
        Number.isInteger(column) &&
        Number(column) >= 0 &&
        Number(column) < 100000000
      )
        clean.stack.push({
          file,
          line: line as number,
          column: column as number,
        });
    }
  return clean;
}
export function reportTelegramFailure(
  error: unknown,
  context: TelegramDiagnosticContext
) {
  (
    globalThis as unknown as { console: { error(message: string): void } }
  ).console.error(JSON.stringify(telegramDiagnostic(error, context)));
}
export async function observeTelegramOperation<T>(
  stage: TelegramStage,
  operation: string,
  run: () => Promise<T>
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    reportTelegramFailure(error, {
      layer: "api",
      stage,
      operation,
      httpStatus: null,
    });
    throw error;
  }
}
