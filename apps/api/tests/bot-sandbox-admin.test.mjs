import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";

const bundle = await build({
  stdin: {
    contents:
      "export {Bot} from 'grammy'; export {registerCommands} from './registration/commands.ts';",
    resolveDir: fileURLToPath(new URL("../../bot/src/", import.meta.url)),
  },
  bundle: true,
  write: false,
  format: "esm",
  platform: "browser",
  target: "es2022",
});
const { Bot, registerCommands } = await import(
  "data:text/javascript;base64," +
    Buffer.from(bundle.outputFiles[0].text).toString("base64")
);
test("Demo Admin accepts opaque sandbox targets without sending notifications to numeric sandbox identities; real validation/notifications stay unchanged", async () => {
  let inDemo = true,
    calls = 0,
    sequence = 0;
  const deliveries = [];
  const bot = new Bot("123:synthetic", {
    botInfo: {
      id: 123,
      is_bot: true,
      first_name: "Test",
      username: "test_bot",
      can_join_groups: true,
      can_read_all_group_messages: true,
      supports_inline_queries: false,
    },
  });
  bot.api.config.use(async (_previous, method, payload) => {
    assert.equal(method, "sendMessage");
    deliveries.push(payload);
    return {
      ok: true,
      result: {
        message_id: 1,
        date: 1,
        chat: { id: payload.chat_id, type: "private" },
        text: payload.text,
      },
    };
  });
  const account = {
    id: "sandbox-user",
    telegramUserId: "777",
    status: "active",
    role: "supervisor",
    salesForceId: null,
    username: null,
    firstName: "Nama uji",
    lastName: null,
    createdAt: 1,
  };
  registerCommands(bot, {
    demoStatus: async () => ({
      ok: true,
      data: inDemo
        ? {
            account: {
              id: "demo-admin",
              name: "Admin",
              role: "admin",
              salesForceId: null,
            },
            expiresAt: Date.now() + 3600000,
            writable: true,
          }
        : null,
    }),
    approve: async (actor, input) => {
      calls++;
      assert.equal(actor.telegramUserId, "900");
      assert.ok(input.telegramUserId);
      return {
        ok: true,
        data: { ...account, ...(inDemo ? { realm: "demo" } : {}) },
      };
    },
    reject: async () => {
      calls++;
      return {
        ok: true,
        data: { ...account, status: "rejected", realm: "demo" },
      };
    },
  });
  const command = async (text) => {
    deliveries.length = 0;
    await bot.handleUpdate({
      update_id: ++sequence,
      message: {
        message_id: sequence,
        date: 1,
        from: { id: 900, is_bot: false, first_name: "Verified sender" },
        chat: { id: 900, type: "private" },
        text,
        entities: [
          { type: "bot_command", offset: 0, length: text.split(" ")[0].length },
        ],
      },
    });
  };
  await command("/approve internal-user-uuid supervisor");
  assert.equal(calls, 1);
  assert.ok(deliveries.every((d) => String(d.chat_id) === "900"));
  await command("/reject internal-user-uuid");
  assert.equal(calls, 2);
  assert.ok(deliveries.every((d) => String(d.chat_id) === "900"));
  await command("/approve 777 supervisor");
  assert.equal(calls, 3);
  assert.ok(deliveries.every((d) => String(d.chat_id) === "900"));
  inDemo = false;
  await command("/approve internal-user-uuid supervisor");
  assert.equal(
    calls,
    3,
    "opaque sandbox references cannot bypass real identity validation"
  );
  await command("/approve 777 supervisor");
  assert.equal(calls, 4);
  assert.ok(
    deliveries.some((d) => String(d.chat_id) === "777"),
    "real verified account notification behavior is preserved"
  );
});

test("me/register/start/help distinguish expired, unavailable, active demo and genuinely unregistered accounts", async () => {
  let code = "demo_expired",
    sequence = 0;
  const deliveries = [];
  const bot = new Bot("123:synthetic", {
    botInfo: {
      id: 123,
      is_bot: true,
      first_name: "Test",
      username: "test_bot",
      can_join_groups: true,
      can_read_all_group_messages: true,
      supports_inline_queries: false,
    },
  });
  bot.api.config.use(async (_previous, method, payload) => {
    if (method === "setMyCommands") return { ok: true, result: true };
    assert.equal(method, "sendMessage");
    deliveries.push(payload.text);
    return {
      ok: true,
      result: {
        message_id: 1,
        date: 1,
        chat: { id: 900, type: "private" },
        text: payload.text,
      },
    };
  });
  registerCommands(bot, {
    me: async () =>
      code === "real" ? { ok: true, data: null } : { ok: false, code },
    register: async () => ({ ok: false, code }),
    demoStatus: async () => ({ ok: true, data: null }),
  });
  async function command(text) {
    deliveries.length = 0;
    await bot.handleUpdate({
      update_id: ++sequence,
      message: {
        message_id: sequence,
        date: 1,
        from: { id: 900, is_bot: false, first_name: "Sender" },
        chat: { id: 900, type: "private" },
        text,
        entities: [{ type: "bot_command", offset: 0, length: text.length }],
      },
    });
    return deliveries.join("\n");
  }
  for (code of ["demo_expired", "demo_unavailable"])
    for (const verb of ["/me", "/register", "/start", "/help"]) {
      const text = await command(verb);
      assert.match(
        text,
        code === "demo_expired" ? /demo_logout/ : /Database demo/
      );
      assert.doesNotMatch(text, /Kamu belum terdaftar|Khusus administrator/);
    }
  code = "demo_active";
  assert.match(
    await command("/register"),
    /Keluar dari Demo Mode.*demo_logout/
  );
  code = "real";
  assert.match(await command("/me"), /belum terdaftar.*register/);
});
