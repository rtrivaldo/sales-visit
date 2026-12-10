import type { WorkloadPage } from "@sales-visit/contracts";

import {
  ResponsiveTable,
  NumberedPagination,
} from "@/components/data-table-controls";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "@/components/ui/table";

import { scheduleDays } from "../lib/schedule-data";
export function WeeklyWorkload({
  data,
  onPage,
  onCell,
}: {
  data: WorkloadPage;
  onPage: (n: number) => void;
  onCell: (id: string, day: number) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <p className="text-muted-foreground text-sm">
        Jumlah jadwal berulang per hari, bukan jumlah kunjungan selesai.
        Termasuk Sales Force tanpa jadwal. Total mencakup semua halaman sesuai
        pencarian; ketuk angka untuk melihat jadwal.
      </p>
      <ResponsiveTable>
        <Table
          aria-label="Distribusi beban jadwal mingguan; geser horizontal untuk hari lainnya"
          tabIndex={0}
        >
          <TableHeader>
            <TableRow>
              <TableHead>Sales Force</TableHead>
              {scheduleDays.map((day) => (
                <TableHead key={day} className="text-center">
                  {day}
                </TableHead>
              ))}
              <TableHead>Total pekan</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.items.map((row) => (
              <TableRow key={row.id}>
                <TableCell>
                  <span
                    className="block max-w-52 truncate font-medium"
                    title={row.name}
                  >
                    {row.name}
                  </span>
                  <span className="text-muted-foreground text-xs">
                    {row.id}
                  </span>
                </TableCell>
                {row.days.map((count, i) => (
                  <TableCell
                    key={i}
                    className={
                      count
                        ? "bg-muted/40 text-center"
                        : "text-muted-foreground text-center"
                    }
                  >
                    <Button
                      variant="ghost"
                      className="tabular-nums"
                      aria-label={`${row.name}, ${scheduleDays[i]}: ${count} jadwal. Lihat daftar`}
                      onClick={() => onCell(row.id, i + 1)}
                    >
                      {count.toLocaleString("id-ID")}
                    </Button>
                  </TableCell>
                ))}
                <TableCell className="text-center font-semibold tabular-nums">
                  {row.total.toLocaleString("id-ID")}
                </TableCell>
              </TableRow>
            ))}
            {!data.items.length && (
              <TableRow>
                <TableCell colSpan={9} className="whitespace-normal">
                  Tidak ada Sales Force yang cocok dalam cakupan akses Anda.
                </TableCell>
              </TableRow>
            )}
            <TableRow className="font-semibold">
              <TableCell>Total semua halaman</TableCell>
              {data.days.map((count, i) => (
                <TableCell key={i} className="text-center tabular-nums">
                  {count.toLocaleString("id-ID")}
                </TableCell>
              ))}
              <TableCell className="text-center tabular-nums">
                {data.weeklyTotal.toLocaleString("id-ID")}
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </ResponsiveTable>
      <NumberedPagination
        page={data.page}
        pageSize={25}
        total={data.total}
        count={data.items.length}
        recordLabel="Sales Force"
        navigationLabel="Halaman distribusi beban"
        onPage={onPage}
      />
    </div>
  );
}
