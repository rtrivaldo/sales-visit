import {
  identityMethods,
  reportTelegramFailure,
  type BotIdentityService,
  type TelegramStage,
} from "@sales-visit/contracts";
import type { Bot, Context } from "grammy";

const contexts = new WeakMap<Context, WebhookDiagnostics>();
export class WebhookDiagnostics {
  updateId?: number;
  updateType: "message" | "callback_query" | "other" = "other";
  private failures = new WeakMap<
    object,
    { stage: TelegramStage; operation: string }
  >();
  async watch<T>(
    stage: TelegramStage,
    operation: string,
    run: () => Promise<T>
  ): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error && typeof error === "object" && !this.failures.has(error))
        this.failures.set(error, { stage, operation });
      throw error;
    }
  }
  bind(ctx: Context) {
    contexts.set(ctx, this);
  }
  report(
    error: unknown,
    stage: TelegramStage,
    httpStatus = 500,
    handled = false
  ) {
    let item = error,
      location: { stage: TelegramStage; operation: string } | undefined;
    for (let i = 0; i < 4 && item && typeof item === "object"; i++) {
      location = this.failures.get(item) ?? location;
      try {
        // Telegram's ok:false response becomes GrammyError AFTER transformers
        // return, so it cannot be located by the transformer rejection alone.
        const code = Reflect.get(item, "error_code"),
          method = Reflect.get(item, "method");
        if (
          Number.isInteger(code) &&
          code >= 100 &&
          code <= 599 &&
          typeof method === "string"
        ) {
          location = {
            stage:
              stage === "command_menu"
                ? "command_menu"
                : method === "getMe"
                  ? "bot_initialization"
                  : "telegram_response",
            operation: method,
          };
        }
        item = Reflect.get(item, "error") ?? Reflect.get(item, "cause");
      } catch {
        break;
      }
    }
    reportTelegramFailure(error, {
      layer: "bot",
      stage: location?.stage ?? stage,
      operation: location?.operation,
      updateId: this.updateId,
      updateType: this.updateType,
      httpStatus,
      handled,
    });
  }
  service(api: BotIdentityService): BotIdentityService {
    return new Proxy(api, {
      get: (target, key, receiver) => {
        const value = Reflect.get(target, key, receiver);
        if (
          typeof key !== "string" ||
          !identityMethods.includes(key as (typeof identityMethods)[number]) ||
          typeof value !== "function"
        )
          return value;
        return (...args: unknown[]) =>
          this.watch("service_binding", key, async () =>
            Reflect.apply(value, target, args)
          );
      },
    });
  }
  telegram(bot: Bot) {
    bot.api.config.use((previous, method, payload, signal) =>
      this.watch(
        method === "getMe" ? "bot_initialization" : "telegram_response",
        method,
        () => previous(method, payload, signal)
      )
    );
  }
}
export function reportHandledFailure(
  ctx: Context,
  error: unknown,
  stage: TelegramStage
) {
  const trace = contexts.get(ctx);
  if (trace) trace.report(error, stage, 200, true);
  else
    reportTelegramFailure(error, {
      layer: "bot",
      stage,
      updateId: ctx.update?.update_id,
      updateType: ctx.callbackQuery ? "callback_query" : "message",
      httpStatus: 200,
      handled: true,
    });
}
// grammY's adapter starts its processing timeout AFTER init/getMe. Bound that
// separate retry loop too, without acknowledging a failed Telegram delivery.
export async function initializeBot(bot: Pick<Bot, "init">) {
  const controller = new AbortController();
  const timer = setTimeout(
    () =>
      controller.abort(
        new DOMException("Bot initialization deadline exceeded", "TimeoutError")
      ),
    8000
  );
  try {
    // grammY's Node declaration names its AbortSignal polyfill; the browser/
    // Worker bundle uses the native implementation with the same abort contract.
    await bot.init(
      controller.signal as unknown as NonNullable<Parameters<Bot["init"]>[0]>
    );
  } catch (error) {
    if (controller.signal.aborted) throw controller.signal.reason;
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
