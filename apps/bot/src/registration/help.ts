import { isAdministrator } from "@sales-visit/contracts";
import type { Account, BotDemoResult } from "@sales-visit/contracts";

const section = (title: string, lines: string[]) =>
  [title, ...lines].join("\n");

export function helpSections(
  account: Account | null,
  demo: BotDemoResult = { ok: false, code: "disabled" }
): string[] {
  const demoEnabled = demo.ok || demo.code !== "disabled";
  // An ineligible, unexpired demo session must not expose real-account commands.
  const inDemo = demoEnabled && (!demo.ok || demo.data !== null);
  const readOnly = inDemo && !(demo.ok && demo.data?.writable);
  const role = inDemo
    ? demo.ok
      ? demo.data?.account.role
      : null
    : account?.status === "active"
      ? account.role
      : null;
  const sections = [
    section("👤 Umum", [
      "/start — Mulai bot.",
      "/help — Lihat perintah yang tersedia.",
      "/me — Lihat profil dan status akun.",
      ...(!account && !inDemo
        ? ["/register — Daftar dan tunggu persetujuan Admin."]
        : []),
    ]),
  ];
  if (isAdministrator(role) || role === "supervisor")
    sections.push(
      section("📅 Monitoring", [
        "/jadwalsales kode_sf [hari] — Jadwal Sales Force.",
        "/outlet ID_OUTLET — Detail Outlet.",
      ])
    );
  if (isAdministrator(role)) {
    sections.push(
      section("👥 Pengguna", [
        "/pending — Lihat permintaan registrasi.",
        inDemo
          ? "/user ID_SANDBOX — Detail pengguna demo."
          : "/user ID_TELEGRAM — Detail pengguna.",
        "/templatepengguna — Template Excel pengguna.",
        ...(!readOnly
          ? [
              "/approve — Setujui registrasi.",
              "/reject — Tolak registrasi.",
              "/setrole — Ubah role pengguna aktif.",
              "/disable — Nonaktifkan pengguna.",
              "/enable — Aktifkan kembali pengguna.",
              "/importpengguna — Impor pengguna aktif.",
            ]
          : []),
      ])
    );
    if (!readOnly)
      sections.push(
        section("🏪 Outlet & Jadwal", [
          "/tambahoutlet — Tambah Outlet.",
          "/editoutlet — Ubah Outlet.",
          "/hapusoutlet — Hapus Outlet yang belum dirujuk.",
          "/tambahjadwal — Tambah rencana kunjungan.",
        ])
      );
  }
  if (isAdministrator(role) || role === "supervisor") {
    sections.push(
      section("👨‍💼 Sales Force", [
        "/detailsalesforce KODE_SF — Detail Sales Force.",
        ...(isAdministrator(role) && !readOnly
          ? [
              "/tambahsalesforce — Tambah Sales Force.",
              "/editsalesforce — Ubah nama Sales Force.",
              "/hapussalesforce — Hapus Sales Force tanpa referensi.",
            ]
          : []),
      ])
    );
  }
  if (isAdministrator(role))
    sections.push(
      section("🤝 Penugasan Supervisor", [
        "/supervisor ID_TELEGRAM — Detail Supervisor.",
        "/penugasan q=NAMA — Cari penugasan (5 per halaman).",
        ...(!readOnly
          ? [
              "/assignsupervisor — Tetapkan atau ganti Supervisor.",
              "/unassignsupervisor — Lepaskan penugasan.",
            ]
          : []),
      ])
    );
  if (role) {
    sections.push(section("📊 Ringkasan", ["/summary — Ringkasan aktivitas."]));
    sections.push(
      section("📦 Produk", ["/produk q=NAMA — Cari produk (10 per halaman)."])
    );
    if (role === "sales_force")
      sections.push(
        section("🏪 Outlet", ["/outlet ID_OUTLET — Detail Outlet."])
      );
    sections.push(
      section("📋 Riwayat Kunjungan", [
        "/riwayatvisit outletId=ID — Riwayat sesuai akses (10 per halaman).",
        "/detailvisit ID_KUNJUNGAN — Detail kunjungan.",
      ])
    );
    sections.push(
      section("📦 Laporan Stok", [
        "/stockreport outletId=ID — Riwayat stok (10 per halaman).",
        "/detailstok ID_LAPORAN — Detail laporan stok.",
      ])
    );
  }
  if (role === "sales_force") {
    const simulation = readOnly && !(demo.ok && demo.data?.writable);
    sections.push(
      section("📅 Monitoring", [
        "/jadwal — Lihat jadwal dan detail Outlet kunjungan sendiri.",
      ])
    );
    sections.push(
      section(simulation ? "🧪 Simulasi Kunjungan" : "📋 Kunjungan", [
        simulation
          ? "/buatlaporankunjungan — Simulasi laporan kunjungan outlet"
          : "/buatlaporankunjungan — Membuat laporan kunjungan outlet",
        simulation
          ? "/salesvisit — Mulai atau lanjutkan simulasi kunjungan."
          : "/salesvisit — Mulai atau lanjutkan draf Visit (perintah lama).",
        simulation
          ? "/konfirmasi — Konfirmasi simulasi; bukan data operasional."
          : "/konfirmasi — Simpan Visit atau cek hasilnya.",
        simulation
          ? "/batal — Batalkan draf simulasi."
          : "/batal — Batalkan draf Visit.",
      ])
    );
  }
  if (demoEnabled)
    sections.push(
      section("🧪 Demo Mode", [
        "/demo — Daftar akun demo.",
        "/demo_login account_id — Pilih atau ganti akun demo.",
        "/demo_status — Lihat akun demo dan sisa sesi.",
        "/demo_logout — Keluar demo dan pulihkan akses Telegram.",
        ...(isAdministrator(role) && inDemo && !readOnly
          ? ["/tambahakundemo — Buat akun demo Web dan Bot."]
          : []),
      ])
    );
  return sections;
}
