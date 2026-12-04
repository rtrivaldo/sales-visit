import {
  approvalSchema,
  rejectionSchema,
  roleChangeSchema,
  planningIdSchema,
  type Account,
  type BotIdentityService,
  type IdentityResult,
  type UserPage,
} from "@sales-visit/contracts";
import { Bot, type Context } from "grammy";

import { actor } from "../actor.ts";
import { reportHandledFailure } from "../diagnostics.ts";
import { label, replyBlocks } from "../planning/shared.ts";
import { helpSections } from "./help.ts";
import { commandMenu, syncCommandMenu } from "./menu.ts";

const sandboxRoleSchema = approvalSchema.safeExtend({
  telegramUserId: planningIdSchema,
});
const sandboxTargetSchema = rejectionSchema.safeExtend({
  telegramUserId: planningIdSchema,
});
const approvalUsage =
  "Format: /approve TELEGRAM_ID owner|admin|supervisor\natau /approve TELEGRAM_ID sales SALES_FORCE_ID\nPastikan identitas Sales Force sudah diverifikasi sebelum menyetujui.";
const errors = {
  invalid: "Parameter tidak valid. Ketik /help untuk bantuan.",
  forbidden: "Akses ditolak. Khusus Owner atau Admin aktif sesuai kewenangan.",
  demo_active:
    "Keluar dari Demo Mode dengan /demo_logout sebelum mendaftarkan akun Telegram.",
  demo_expired:
    "Sesi Demo Mode telah berakhir atau berasal dari versi lama. Gunakan /demo_logout sebelum melanjutkan.",
  demo_unavailable:
    "Database demo belum tersedia. Akses tetap diblokir; coba /demo_logout setelah layanan pulih.",
  last_owner:
    "Owner aktif terakhir tidak dapat dinonaktifkan atau diturunkan perannya.",
  not_found: "Pengguna tidak ditemukan.",
  not_pending:
    "Pengguna bukan berstatus pending. Keputusan tidak diubah (termasuk akun disabled).",
  sales_force_unavailable:
    "Sales Force tidak ditemukan atau sudah terkait dengan akun lain. Hubungi administrator untuk verifikasi.",
  invalid_transition:
    "Perubahan tidak valid. /setrole hanya untuk akun active; /disable dari active; /enable dari disabled. Akun pending harus disetujui, akun rejected tidak dapat diaktifkan.",
  protected_admin:
    "Admin dilindungi. Hanya Owner aktif dapat mengubah peran atau menonaktifkannya.",
  last_admin:
    "Admin aktif terakhir harus dipertahankan. Perubahan ditolak; gunakan prosedur pemulihan operator yang ditinjau terpisah.",
  association_locked:
    "Asosiasi Sales Force yang sudah ada tidak dapat diganti melalui perintah ini. Verifikasi dan koordinasikan perubahan dengan operator.",
};
function statusMessage(account: Account | null): string {
  if (!account) return "Kamu belum terdaftar. Gunakan /register.";
  switch (account.status) {
    case "active":
      return `Akun kamu sudah aktif dengan role ${account.role === "owner" ? "Owner" : account.role}.`;
    case "pending":
      return "Registrasi berhasil atau sedang menunggu persetujuan admin (pending).";
    case "rejected":
      return "Registrasi kamu ditolak (rejected). Hubungi administrator; registrasi ulang belum tersedia.";
    case "disabled":
      return "Akun kamu sedang dinonaktifkan (disabled). Hubungi administrator.";
  }
}
async function result<T>(
  ctx: Context,
  response: IdentityResult<T>
): Promise<T | undefined> {
  if (response.ok) return response.data;
  await ctx.reply(errors[response.code]);
  return undefined;
}
const displayRole = (role: Account["role"]) =>
  role === "owner" ? "Owner" : (role ?? "-");
function profile(account: Account): string {
  return [
    "━━━━━━━━━━━━━━━━━━━━",
    "PROFIL PENGGUNA",
    "━━━━━━━━━━━━━━━━━━━━",
    account.realm === "demo"
      ? `ID Akun Demo: ${account.id}\nReferensi sandbox / aktor: ${account.telegramUserId}`
      : `Telegram ID: ${account.telegramUserId}`,
    `Username: ${label(account.username ?? "-")}`,
    `Nama: ${label([account.firstName, account.lastName].filter(Boolean).join(" ")) || "-"}`,
    `Role: ${displayRole(account.role)}`,
    `Status: ${account.status}`,
    `Sales Force ID: ${label(account.salesForceId ?? "-")}`,
    `Terdaftar: ${new Date(account.createdAt).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB`,
  ].join("\n");
}
export function registerCommands(bot: Bot, api: BotIdentityService) {
  async function validMutation(ctx: Context, input: unknown, role: boolean) {
    const selected = await api.demoStatus(actor(ctx));
    const sandbox = selected.ok && selected.data !== null;
    return (
      role
        ? sandbox
          ? sandboxRoleSchema
          : roleChangeSchema
        : sandbox
          ? sandboxTargetSchema
          : rejectionSchema
    ).safeParse(input).success;
  }
  bot.command("register", async (ctx) => {
    const account = await result(ctx, await api.register(actor(ctx)));
    if (account) await ctx.reply(statusMessage(account));
  });
  bot.command("start", async (ctx) => {
    const response = await api.me(actor(ctx));
    if (!response.ok) {
      await result(ctx, response);
      return;
    }
    const demo = await api.demoStatus(actor(ctx));
    await syncCommandMenu(ctx, response.data, demo);
    const canCreateVisit = commandMenu(response.data, demo).some(
      (entry) => entry.command === "buatlaporankunjungan"
    );
    await ctx.reply(
      [
        "Halo! Selamat datang di Sales Visit Bot.",
        "",
        ...(!response.data
          ? ["Gunakan /register untuk mendaftarkan akun."]
          : []),
        "Gunakan /me untuk melihat profil.",
        "Gunakan /help untuk melihat panduan.",
        ...(canCreateVisit
          ? [
              demo.ok && demo.data && !demo.data.writable
                ? "Gunakan /buatlaporankunjungan untuk mencoba simulasi laporan kunjungan tanpa mengubah data operasional. /salesvisit tetap dapat digunakan."
                : "Gunakan /buatlaporankunjungan untuk membuat laporan kunjungan. /salesvisit tetap dapat digunakan.",
            ]
          : []),
        "",
        statusMessage(response.data),
        "Layanan hanya melalui chat pribadi.",
      ].join("\n")
    );
  });
  bot.command("help", async (ctx) => {
    const response = await api.me(actor(ctx));
    if (!response.ok) {
      await result(ctx, response);
      return;
    }
    // me() resolves demo before real authentication; status supplies the live
    // feature gate and selected role without modifying the session.
    const demo = await api.demoStatus(actor(ctx));
    await syncCommandMenu(ctx, response.data, demo);
    await replyBlocks(ctx, helpSections(response.data, demo));
  });
  bot.command("me", async (ctx) => {
    const response = await api.me(actor(ctx));
    if (!response.ok) {
      await result(ctx, response);
      return;
    }
    await ctx.reply(
      response.data ? profile(response.data) : statusMessage(null)
    );
  });
  bot.command("pending", async (ctx) => {
    const args = ctx.match.trim().split(/\s+/).filter(Boolean);
    if (args.length > 1) {
      await ctx.reply("Format: /pending [KURSOR]");
      return;
    }
    const page = await result(ctx, await api.pending(actor(ctx), args[0]));
    if (!page) return;
    if (!page.accounts.length) {
      await ctx.reply("Tidak ada permintaan registrasi.");
      return;
    }
    await replyBlocks(ctx, [
      "DAFTAR PERMINTAAN REGISTRASI",
      ...page.accounts.map(profile),
      ...(page.next ? [`Berikutnya: /pending ${page.next}`] : []),
    ]);
  });
  bot.command("user", async (ctx) => {
    const telegramId = ctx.match.trim();
    const selected = await api.demoStatus(actor(ctx));
    if (
      selected.ok && selected.data
        ? !planningIdSchema.safeParse(telegramId).success
        : !/^[1-9][0-9]{0,19}$/.test(telegramId)
    ) {
      await ctx.reply("Penggunaan: /user ID_TELEGRAM");
      return;
    }
    const response = await api.business(actor(ctx), {
      path: `/admin/users?limit=1&telegramId=${encodeURIComponent(telegramId)}`,
    });
    if (!response.ok) {
      await ctx.reply(response.error);
      return;
    }
    const page = response.data as UserPage;
    await replyBlocks(ctx, [
      page.items.length ? "DETAIL PENGGUNA" : "Pengguna tidak ditemukan.",
      ...page.items.map((account) =>
        [
          `Nama: ${label(account.displayName ?? [account.firstName, account.lastName].filter(Boolean).join(" ")) || "-"}`,
          account.realm === "demo"
            ? `ID Sandbox: ${account.sandboxIdentity ?? account.id}`
            : `Telegram ID: ${account.telegramUserId}`,
          `Role: ${displayRole(account.role)}`,
          `Status: ${account.status}`,
          `Sales Force ID: ${label(account.salesForceId ?? "-")}`,
        ].join("\n")
      ),
    ]);
  });
  bot.command("setrole", async (ctx) => {
    const args = ctx.match.trim().split(/\s+/);
    const input = {
      telegramUserId: args[0],
      role: args[1],
      ...(args[2] ? { salesForceId: args[2] } : {}),
    };
    if (args.length > 3 || !(await validMutation(ctx, input, true))) {
      await ctx.reply(
        "Format: /setrole TELEGRAM_ID owner|admin|supervisor\natau /setrole TELEGRAM_ID sales SALES_FORCE_ID\nRole sales_force juga diterima. Verifikasi ID bisnis SF; asosiasi yang sudah ada tidak dapat diganti."
      );
      return;
    }
    const account = await result(ctx, await api.setRole(actor(ctx), input));
    if (account)
      await ctx.reply(
        `Role pengguna ${account.telegramUserId}: ${account.role}. Asosiasi Sales Force: ${label(account.salesForceId ?? "-")}.`
      );
  });
  for (const command of ["disable", "enable"] as const) {
    bot.command(command, async (ctx) => {
      const args = ctx.match.trim().split(/\s+/);
      const input = { telegramUserId: args[0] };
      if (args.length !== 1 || !(await validMutation(ctx, input, false))) {
        await ctx.reply(`Format: /${command} TELEGRAM_ID`);
        return;
      }
      const account = await result(ctx, await api[command](actor(ctx), input));
      if (account)
        await ctx.reply(
          `Akun ${account.telegramUserId} ${account.status === "disabled" ? "dinonaktifkan" : "aktif kembali"}. Role dan asosiasi Sales Force dipertahankan. Pengulangan tidak membuat audit tambahan.`
        );
    });
  }
  bot.command("approve", async (ctx) => {
    const args = ctx.match.trim().split(/\s+/);
    const input = {
      telegramUserId: args[0],
      role: args[1],
      ...(args[2] ? { salesForceId: args[2] } : {}),
    };
    if (args.length > 3 || !(await validMutation(ctx, input, true))) {
      await ctx.reply(approvalUsage);
      return;
    }
    const account = await result(ctx, await api.approve(actor(ctx), input));
    if (!account) return;
    await ctx.reply(
      `Pengguna ${account.telegramUserId} berhasil disetujui dengan role ${account.role}.`
    );
    await notify(
      ctx,
      account,
      `Registrasi kamu telah disetujui!\nRole: ${account.role}\nKetik /me untuk profil.`
    );
  });
  bot.command("reject", async (ctx) => {
    const args = ctx.match.trim().split(/\s+/);
    const input = { telegramUserId: args[0] };
    if (args.length !== 1 || !(await validMutation(ctx, input, false))) {
      await ctx.reply("Format: /reject TELEGRAM_ID");
      return;
    }
    const account = await result(ctx, await api.reject(actor(ctx), input));
    if (!account) return;
    await ctx.reply("Permintaan registrasi berhasil ditolak.");
    await notify(
      ctx,
      account,
      "Maaf, permintaan registrasi kamu ditolak oleh administrator."
    );
  });
}
async function notify(ctx: Context, account: Account, text: string) {
  // Sandbox references can look numeric but are NOT verified Telegram targets.
  // Trust the mutation result's immutable realm, not a later persona lookup.
  if (account.realm === "demo") return;
  try {
    await ctx.api.sendMessage(account.telegramUserId, text);
  } catch (error) {
    reportHandledFailure(ctx, error, "telegram_response");
    await ctx.reply(
      "Keputusan tersimpan, tetapi notifikasi pengguna gagal. Pengguna dapat memeriksa /me."
    );
  }
}
