import {
  visitQuestions,
  visitReportSummary,
  reportingCalendar,
  formatRupiah,
  type BotIdentityService,
  type VisitWizardInput,
  type VisitWizardResult,
  type VisitDraftView,
} from "@sales-visit/contracts";
import { InlineKeyboard, type Bot, type Context } from "grammy";

import { actor as actorFromContext } from "../actor.ts";
import { reportHandledFailure } from "../diagnostics.ts";
import { replyBlocks } from "../planning/shared.ts";
import { demoVisitNotice, demoVisitSuccess } from "./messages.ts";

function buttonData(draft: VisitDraftView, choice: string) {
  return `${draft.simulation || draft.demo ? "dv" : "vw"}:${draft.draftKey}:${draft.revision}:${choice}`;
}
function keyboard(draft: VisitDraftView) {
  const buttons = new InlineKeyboard();
  if (draft.step === "review")
    return buttons
      .text(
        draft.simulation ? "Konfirmasi Simulasi" : "Konfirmasi dan Simpan",
        buttonData(draft, "c")
      )
      .text("Batalkan", buttonData(draft, "x"));
  if (["submitted", "cancelled", "expired", "submitting"].includes(draft.step))
    return undefined;
  if (draft.step === "stockChoice")
    return buttons
      .text("Ya", buttonData(draft, "y"))
      .text("Lewati", buttonData(draft, "n"))
      .row()
      .text("Batalkan", buttonData(draft, "x"));
  if (draft.step === "stockItems")
    return buttons
      .text("Selesai", buttonData(draft, "d"))
      .text("Batalkan", buttonData(draft, "x"));
  const question = visitQuestions.find(
    ([key]) => draft.payload[key] === undefined
  );
  if (draft.step !== "outlet" && question?.[2] === "week") {
    for (const week of [1, 2, 3, 4])
      buttons.text(`Minggu ${week}`, buttonData(draft, String(week)));
    buttons.row();
  } else if (draft.step !== "outlet" && question?.[2] === "boolean") {
    buttons
      .text("Ya", buttonData(draft, "y"))
      .text("Tidak", buttonData(draft, "n"))
      .row();
  }
  return buttons.text("Batalkan", buttonData(draft, "x"));
}
async function render(
  ctx: Context,
  result: VisitWizardResult,
  starting = false
) {
  if (!result.ok) {
    if (result.code === "unavailable")
      throw new Error("Visit service unavailable");
    await ctx.reply(
      result.code === "demo_expired"
        ? "Sesi simulasi telah berakhir atau berubah. Gunakan /demo_login account_id untuk simulasi baru, atau /demo_logout untuk kembali ke akun Telegram."
        : result.code === "forbidden"
          ? "Akses ditolak. Hanya Sales Force aktif dapat melaporkan. Periksa /me."
          : "Parameter tidak valid. Periksa /help."
    );
    return;
  }
  const { draft, notice } = result.data;
  const blocks: string[] = [];
  if (draft?.demo)
    blocks.push(
      "🧪 Demo Mode — Data tersimpan di lingkungan Demo Development."
    );
  if (draft?.simulation && draft.step !== "submitted")
    blocks.push(
      starting
        ? demoVisitNotice
        : "🧪 Simulasi Demo Mode — tidak mengubah data operasional."
    );
  if (notice)
    blocks.push(
      notice === "outlet_missing"
        ? "Outlet tidak ditemukan atau tidak dapat diakses. Masukkan ID Outlet lain."
        : notice === "product_inactive"
          ? "Produk nonaktif dikeluarkan dari pilihan stok. Jawaban kunjungan dan jumlah produk aktif tetap tersimpan. Pilih produk pengganti, lalu Selesai. Jika katalog kosong, pilih Lewati."
          : notice === "invalid_input"
            ? "Jawaban tidak valid. Jawaban sebelumnya tetap tersimpan; coba lagi."
            : notice === "link_changed"
              ? "Tautan Sales Force berubah. Gunakan /batal lalu /buatlaporankunjungan."
              : notice === "busy"
                ? "Pengiriman masih diproses. Periksa /konfirmasi."
                : "Pesan atau tombol lama tidak diterapkan. Periksa langkah terbaru di bawah."
    );
  if (!draft)
    blocks.push("Mulai laporan dengan /buatlaporankunjungan atau /salesvisit.");
  else if (draft.step === "submitted") {
    const p = draft.payload;
    const date = p.visitedAt
      ? new Intl.DateTimeFormat("id-ID", {
          timeZone: "Asia/Jakarta",
          dateStyle: "long",
          timeStyle: "short",
        }).format(new Date(p.visitedAt))
      : "—";
    const calendar = p.visitedAt ? reportingCalendar(p.visitedAt) : null;
    if (draft.simulation) {
      blocks.push(demoVisitSuccess);
      blocks.push(
        `ID Outlet: ${p.outletBusinessId ?? p.outletId}\nNama Outlet: ${p.outletName}\nTanggal: ${date} WIB\n${visitReportSummary({ ...p, ...(p.visitedAt ? reportingCalendar(p.visitedAt) : {}) })}`
      );
    } else
      blocks.push(
        `Kunjungan berhasil disimpan. ID: ${draft.visitId}\nTanggal: ${date} WIB\nID Outlet: ${p.outletBusinessId ?? p.outletId ?? "—"}\nNama Outlet: ${p.outletName ?? "—"}\nPeriode: ${p.reportingWeek === undefined ? "—" : `Minggu ${p.reportingWeek}`} · ${calendar ? `${calendar.reportingMonth}/${calendar.reportingYear}` : "—"}\nTotal Belanja: ${p.totalPurchase === undefined ? "—" : formatRupiah(p.totalPurchase)}`
      );
  } else if (draft.step === "cancelled" || draft.step === "expired")
    blocks.push(
      "Draf dibatalkan atau kedaluwarsa. Mulai lagi: /buatlaporankunjungan (atau /salesvisit)."
    );
  else if (draft.step === "submitting")
    blocks.push(
      "Pengiriman sedang diproses. /konfirmasi untuk memeriksa hasil dengan aman."
    );
  else if (draft.step === "outlet")
    blocks.push(
      "Langkah 1/19 — Masukkan ID Outlet:\nNama outlet akan diambil otomatis. /batal untuk membatalkan."
    );
  else if (draft.step === "stockChoice")
    blocks.push("Apakah ingin menyertakan laporan stok?");
  else if (draft.step === "stockItems")
    blocks.push(
      `Laporan Stok — masukkan ID_PRODUK JUMLAH (bilangan bulat nol atau lebih). Ulangi untuk produk berikutnya; kirim Selesai setelah minimal satu produk. ID produk aktif lain tetap dapat digunakan. Cari di seluruh katalog: /cariproduk NAMA. ${draft.payload.stockCatalogNext ? "Halaman selanjutnya: /produklanjut." : ""}\n${(draft.payload.stockCatalog ?? []).map((p) => `${p.id} — ${p.name}`).join("\n") || "Tidak ada produk aktif yang cocok."}\nTerisi: ${(draft.payload.stockItems ?? []).map((i) => `${i.productId}: ${i.quantity}`).join(", ") || "belum ada"}`
    );
  else if (draft.step === "review") {
    const date = new Intl.DateTimeFormat("id-ID", {
      timeZone: "Asia/Jakarta",
      dateStyle: "long",
      timeStyle: "short",
    }).format(new Date(draft.payload.visitedAt!));
    blocks.push(
      `Langkah 19/19 — 📋 ${draft.simulation ? "KONFIRMASI SIMULASI" : "KONFIRMASI KUNJUNGAN SALES"}\n\nOutlet ID: ${draft.payload.outletBusinessId ?? draft.payload.outletId}\nNama Outlet: ${draft.payload.outletName}\nTanggal: ${date} WIB\n${visitReportSummary({ ...draft.payload, ...reportingCalendar(draft.payload.visitedAt!) })}\n\nApakah data sudah benar?\nKetik Y untuk ${draft.simulation ? "mengonfirmasi simulasi" : "menyimpan"} atau N untuk membatalkan, atau gunakan tombol.`
    );
  } else {
    const index = visitQuestions.findIndex(
      ([key]) => draft.payload[key] === undefined
    );
    const question = visitQuestions[index];
    if (question) {
      if (question[0] === "reportingWeek")
        blocks.push(
          `Langkah 2/19 — Outlet ditemukan.\n\nID Outlet: ${draft.payload.outletBusinessId ?? draft.payload.outletId}\nNama Outlet: ${draft.payload.outletName}`
        );
      blocks.push(
        `Langkah ${index + 3}/19 — ${
          question[2] === "week"
            ? "Pilih periode kunjungan:\n\n1. Minggu ke-1\n2. Minggu ke-2\n3. Minggu ke-3\n4. Minggu ke-4\n\nMasukkan angka 1–4 atau gunakan tombol."
            : `${question[1]}:\n${question[2] === "boolean" ? "Pilih Ya atau Tidak (teks Y/N juga diterima)." : question[2] === "currency" ? "Masukkan Rupiah bulat, misalnya Rp 1.000.000. Nol diperbolehkan." : "Masukkan bilangan bulat nol atau lebih."}`
        }`
      );
    }
  }
  if (
    draft?.payload.stockReport &&
    ["review", "submitted"].includes(draft.step)
  )
    blocks.push(
      `Laporan Stok\n${draft.payload.stockReport.items.map((i) => `${i.productId}: ${i.quantity}`).join("\n")}${draft.visitId ? `\nID Laporan Stok: ${draft.visitId}-stock` : ""}`
    );
  await replyBlocks(
    ctx,
    blocks,
    draft ? { reply_markup: keyboard(draft) } : undefined
  );
}
export function visitCommands(bot: Bot, api: BotIdentityService) {
  const call = async (
    ctx: Context,
    input: Omit<VisitWizardInput, "messageId">
  ) => {
    const actor = actorFromContext(ctx);
    const messageId =
      ctx.message?.message_id ?? ctx.callbackQuery?.message?.message_id;
    if (!actor || !messageId) return;
    await render(
      ctx,
      await api.visitWizard(actor, { ...input, messageId }),
      input.action === "start"
    );
  };
  // Both public commands enter the exact same durable wizard and operation.
  bot.command("buatlaporankunjungan", (ctx) => call(ctx, { action: "start" }));
  bot.command("salesvisit", (ctx) => call(ctx, { action: "start" }));
  bot.command("konfirmasi", (ctx) => call(ctx, { action: "confirm" }));
  bot.command("batal", (ctx) => call(ctx, { action: "cancel" }));
  const catalog = async (ctx: Context, value: string) => {
    const actor = actorFromContext(ctx);
    if (!actor || !ctx.message?.message_id) return;
    const state = await api.visitWizard(actor, {
      action: "peek",
      messageId: ctx.message.message_id,
    });
    if (!state.ok) return render(ctx, state);
    if (state.data.draft?.step !== "stockItems") {
      await ctx.reply(
        "Pencarian produk tersedia saat memilih stok pada draf kunjungan."
      );
      return;
    }
    return call(ctx, { action: "answer", value });
  };
  bot.command("cariproduk", (ctx) =>
    catalog(ctx, "/cariproduk " + ctx.match.trim())
  );
  bot.command("produklanjut", (ctx) => catalog(ctx, "/produklanjut"));
  bot.callbackQuery(/^(vw|dv):/, async (ctx) => {
    await ctx
      .answerCallbackQuery()
      .catch((error) => reportHandledFailure(ctx, error, "telegram_response"));
    const match = /^(vw|dv):([0-9a-f-]{36}):([0-9]{1,16}):([1-4yndcx])$/.exec(
      ctx.callbackQuery.data
    );
    if (!match) {
      await ctx.reply(
        "Tombol tidak valid. Gunakan /buatlaporankunjungan untuk melanjutkan draf."
      );
      return;
    }
    const [, scope, draftKey, revision, choice] = match;
    try {
      await call(ctx, {
        ...(scope === "dv" ? { demo: true as const } : {}),
        draftKey,
        revision: Number(revision),
        action:
          choice === "c" ? "confirm" : choice === "x" ? "cancel" : "answer",
        ...(choice === "c" || choice === "x"
          ? {}
          : { value: choice === "d" ? "selesai" : choice }),
      });
    } catch (error) {
      reportHandledFailure(ctx, error, "middleware");
      await ctx.reply(
        "Layanan belum tersedia. Draf tetap tersimpan. Gunakan /buatlaporankunjungan untuk melanjutkan atau /konfirmasi untuk memeriksa pengiriman."
      );
    }
  });
  bot.on("message:text", async (ctx, next) => {
    const text = ctx.message.text.trim();
    if (text.startsWith("/")) return next();
    const actor = actorFromContext(ctx);
    if (!actor) return next();
    const state = await api.visitWizard(actor, {
      action: "peek",
      messageId: ctx.message.message_id,
    });
    if (!state.ok && state.code === "demo_expired") return render(ctx, state);
    if (
      !state.ok ||
      !state.data.draft ||
      ["submitted", "cancelled", "expired"].includes(state.data.draft.step)
    )
      return next();
    if (state.data.draft.step === "review") {
      if (/^(y|ya)$/i.test(text)) return call(ctx, { action: "confirm" });
      if (/^(n|tidak)$/i.test(text)) return call(ctx, { action: "cancel" });
      await ctx.reply(
        state.data.draft.simulation
          ? "Ketik Y untuk mengonfirmasi simulasi atau N untuk membatalkan, atau gunakan tombol."
          : "Ketik Y untuk menyimpan atau N untuk membatalkan, atau gunakan tombol."
      );
      return;
    }
    await call(ctx, { action: "answer", value: text });
  });
}
