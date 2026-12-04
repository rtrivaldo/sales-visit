import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { sanitizeTelegramDiagnosticEvent } from "../packages/contracts/src/telegram-diagnostics.ts";

// Accept pretty JSON or JSONL from Wrangler. Never forward the tail envelope,
// exceptions, request headers/URLs, CLI errors or unknown console messages.
export function createTelegramDiagnosticFilter(emit) {
  let depth = 0,
    quoted = false,
    escaped = false,
    buffer = "",
    discard = false;
  function event(value) {
    const direct = sanitizeTelegramDiagnosticEvent(value);
    if (direct) {
      emit(JSON.stringify(direct));
      return;
    }
    if (!Array.isArray(value?.logs)) return;
    for (const log of value.logs)
      if (Array.isArray(log?.message))
        for (const message of log.message) {
          if (typeof message !== "string") continue;
          try {
            const safe = sanitizeTelegramDiagnosticEvent(JSON.parse(message));
            if (safe) emit(JSON.stringify(safe));
          } catch {
            /* Never echo malformed/private logs. */
          }
        }
  }
  return (chunk) => {
    for (const character of chunk) {
      if (depth === 0) {
        if (character !== "{") continue;
        depth = 1;
        buffer = "{";
        quoted = false;
        escaped = false;
        discard = false;
        continue;
      }
      if (!discard) {
        buffer += character;
        if (buffer.length > 1024 * 1024) {
          buffer = "";
          discard = true;
        }
      }
      if (quoted) {
        if (escaped) escaped = false;
        else if (character === "\\") escaped = true;
        else if (character === '"') quoted = false;
      } else if (character === '"') quoted = true;
      else if (character === "{") depth++;
      else if (character === "}" && --depth === 0) {
        if (!discard)
          try {
            event(JSON.parse(buffer));
          } catch {
            /* Fail closed. */
          }
        buffer = "";
      }
    }
  };
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const consume = createTelegramDiagnosticFilter((line) =>
    process.stdout.write(line + "\n")
  );
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", consume);
  process.stdin.on("error", () => {
    process.exitCode = 1;
  });
  process.stdout.on("error", () => {
    process.exitCode = 1;
    process.stdin.destroy();
  });
}
