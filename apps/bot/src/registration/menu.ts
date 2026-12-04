import type {
  Account,
  BotDemoResult,
  BotIdentityService,
} from "@sales-visit/contracts";
import type { Context } from "grammy";

import { reportHandledFailure } from "../diagnostics.ts";
import { helpSections } from "./help.ts";

// Help and Telegram's per-chat command menu share one role/demo-aware source.
// No global menu with SF/admin mutations is published to unauthorized users.
export function commandMenu(account: Account | null, demo: BotDemoResult) {
  return helpSections(account, demo).flatMap((section) =>
    section.split("\n").flatMap((line) => {
      const match = /^\/(\w+)(?: [^—\n]+)? — (.+)$/.exec(line);
      return match ? [{ command: match[1]!, description: match[2]! }] : [];
    })
  );
}
export async function refreshCommandMenu(
  ctx: Context,
  api: BotIdentityService
) {
  try {
    const [profile, demo] = await Promise.all([
      api.me({ telegramUserId: String(ctx.from!.id) }),
      api.demoStatus({ telegramUserId: String(ctx.from!.id) }),
    ]);
    await syncCommandMenu(ctx, profile.ok ? profile.data : null, demo);
  } catch (error) {
    reportHandledFailure(ctx, error, "command_menu");
  }
}

export async function syncCommandMenu(
  ctx: Context,
  account: Account | null,
  demo: BotDemoResult
) {
  if (!ctx.chat || ctx.chat.type !== "private" || ctx.chat.id !== ctx.from?.id)
    return;
  try {
    await ctx.api.setMyCommands(commandMenu(account, demo), {
      scope: { type: "chat", chat_id: ctx.chat.id },
    });
  } catch (error) {
    // A Telegram menu/network failure must not block /help or alter a draft.
    // The next /start or /help retries synchronization using the current role.
    reportHandledFailure(ctx, error, "command_menu");
  }
}
