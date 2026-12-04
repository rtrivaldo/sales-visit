import type { BotIdentityService } from "@sales-visit/contracts";
import { type Bot } from "grammy";

import { businessCommands } from "./business/commands.ts";
import { demoCommands } from "./demo/commands.ts";
import { reportHandledFailure } from "./diagnostics.ts";
import { outletCommands } from "./outlets/commands.ts";
import { registerCommands } from "./registration/commands.ts";
import { scheduleCommands } from "./schedules/commands.ts";
import { visitCommands } from "./visits/commands.ts";

export function installCommands(bot: Bot, api: BotIdentityService) {
  bot.use(async (ctx, next) => {
    if (
      !ctx.from ||
      ctx.from.is_bot ||
      !Number.isSafeInteger(ctx.from.id) ||
      ctx.from.id <= 0
    )
      return;
    if (
      ctx.callbackQuery &&
      (ctx.chat?.type !== "private" || ctx.chat.id !== ctx.from.id)
    ) {
      await ctx
        .answerCallbackQuery({
          text: "Gunakan tombol di chat pribadi milikmu.",
        })
        .catch((error) =>
          reportHandledFailure(ctx, error, "telegram_response")
        );
      return;
    }
    if (!ctx.message && !ctx.callbackQuery?.message) return;
    if (ctx.chat?.type !== "private") {
      if (
        ctx.message?.entities?.some(
          (entity) => entity.type === "bot_command" && entity.offset === 0
        )
      ) {
        await ctx.reply(
          "Gunakan chat pribadi dengan bot untuk registrasi dan administrasi."
        );
      }
      return;
    }
    await next();
  });
  demoCommands(bot, api);
  registerCommands(bot, api);
  visitCommands(bot, api);
  bot.on("callback_query", async (ctx) => {
    await ctx
      .answerCallbackQuery({
        text: "Tombol tidak tersedia. Ketik /help untuk perintah saat ini.",
      })
      .catch((error) => reportHandledFailure(ctx, error, "telegram_response"));
  });
  // Planning deliveries are acknowledged even if a reply fails: Telegram must
  // not redeliver a non-idempotent create after an ambiguous API/delivery error.
  bot.use(async (ctx, next) => {
    try {
      await next();
    } catch (error) {
      reportHandledFailure(ctx, error, "middleware");
    }
  });
  outletCommands(bot, api);
  scheduleCommands(bot, api);
  businessCommands(bot, api);
  bot.on("message:text", (ctx) =>
    ctx.reply(
      "Ketik /help untuk melihat perintah. Sales Force aktif dapat membuat laporan: /buatlaporankunjungan (atau /salesvisit). Jawab pertanyaan dengan teks biasa; /batal untuk membatalkan."
    )
  );
}
