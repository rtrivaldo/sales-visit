import { ApiError } from "@/features/auth/session";
export function managementError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 409)
      return "Data berubah, duplikat, atau pilihan tidak lagi tersedia. Periksa pilihan; tutup dialog dan muat ulang halaman sebelum mengedit data yang berubah.";
    if (error.status === 403)
      return "Izin atau penugasan berubah. Muat ulang akun dan pilihan sesuai akses terbaru.";
    if (error.status === 400)
      return "Data tidak valid. Periksa nama, pilihan dan batas transaksi, lalu coba lagi.";
  }
  return error instanceof Error
    ? error.message
    : "Perubahan belum dapat disimpan. Coba lagi.";
}
