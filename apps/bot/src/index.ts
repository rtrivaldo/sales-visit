import { Bot, webhookCallback } from "grammy";

import { installCommands } from "./commands.ts";
import { initializeBot, WebhookDiagnostics } from "./diagnostics.ts";
import { readUpdate } from "./webhook.ts";

export default {
  async fetch(request: Request, env: CloudflareBindings): Promise<Response> {
    let pathname: string;
    try {
      pathname = new URL(request.url).pathname;
    } catch {
      return new Response("Invalid request URL", { status: 400 });
    }

    if (pathname === "/health" && request.method === "GET") {
      return Response.json({ status: "ok", service: "sales-visit-bot" });
    }

    if (pathname !== "/") {
      return new Response("Not found", { status: 404 });
    }

    if (request.method !== "POST") {
      return new Response("Method not allowed", {
        status: 405,
        headers: { Allow: "POST" },
      });
    }

    if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_WEBHOOK_SECRET) {
      return new Response("Bot is not configured", { status: 503 });
    }

    // Register the webhook with secret_token matching this Worker secret.
    // Reject unauthenticated requests before grammY calls Telegram's getMe API.
    if (
      request.headers.get("X-Telegram-Bot-Api-Secret-Token") !==
      env.TELEGRAM_WEBHOOK_SECRET
    ) {
      return new Response("Unauthorized", { status: 401 });
    }

    const trace = new WebhookDiagnostics();
    let stage: import("@sales-visit/contracts").TelegramStage =
      "request_parsing";
    try {
      const update = await trace.watch(stage, "other", () =>
        readUpdate(request)
      );
      if (update instanceof Response) {
        if (update.status >= 400)
          trace.report(
            update.status === 413
              ? new RangeError("Update too large")
              : new SyntaxError("Invalid bounded update"),
            stage,
            update.status
          );
        return update;
      }
      const metadata = JSON.parse(update) as {
        update_id: number;
        message?: unknown;
        callback_query?: unknown;
      };
      trace.updateId = metadata.update_id;
      trace.updateType = metadata.message
        ? "message"
        : metadata.callback_query
          ? "callback_query"
          : "other";
      const verifiedRequest = new Request(request.url, {
        method: "POST",
        headers: request.headers,
        body: update,
      });
      stage = "command_installation";
      const bot = new Bot(env.TELEGRAM_BOT_TOKEN);
      trace.telegram(bot);
      bot.use((ctx, next) => {
        trace.bind(ctx);
        return trace.watch("middleware", "other", next);
      });
      installCommands(bot, trace.service(env.IDENTITY));
      stage = "bot_initialization";
      await trace.watch(stage, "getMe", () => initializeBot(bot));
      stage = "webhook_processing";
      return await webhookCallback(bot, "cloudflare-mod", {
        secretToken: env.TELEGRAM_WEBHOOK_SECRET,
        onTimeout: "throw",
      })(verifiedRequest);
    } catch (error) {
      trace.report(error, stage);
      // A non-2xx response lets Telegram retry failed deliveries.
      return new Response("Webhook processing failed", { status: 500 });
    }
  },
};
