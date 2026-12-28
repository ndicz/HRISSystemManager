import ExcelJS from "exceljs";
import { auth } from "@/auth";
import { canAccess } from "@/lib/rbac";
import {
  HASIL_LABEL, INVOICE_LABEL, loadReportRows, margin, monthLabel, parseDay, summarize,
} from "@/lib/mbpReport";

// Excel of the Laporan tab: one sheet per table, same figures as the page.
export async function GET(request: Request) {
  const session = await auth();
  // the overall rugi laba is for ADMIN only
  if (!session?.user || session.user.role !== "ADMIN" || !canAccess(session.user.role, "/mbp", session.user.pageAccess)) {
    return new Response("Akun Anda tidak punya akses.", { status: 403 });
  }
  const url = new URL(request.url);
  const fromS = url.searchParams.get("from");
  const toS = url.searchParams.get("to");
  const from = parseDay(fromS, false);
  const to = parseDay(toS, true);
  if (!from || !to || from > to) return new Response("Periode tidak valid.", { status: 400 });
  const klien = url.searchParams.get("klien")?.trim() || null;
  const filter = { from, to, klien };
  const { rows } = await loadReportRows(filter);
  const r = summarize(rows, filter);
  const b = r.bridge;

  const wb = new ExcelJS.Workbook();
  wb.created = new Date();
  const RP = '"Rp" #,##0;[Red]-"Rp" #,##0';
  const PCT = '0.0"%"';
  const bold = { bold: true };

  const ring = wb.addWorksheet("Ringkasan");
  ring.columns = [{ width: 34 }, { width: 20 }, { width: 22 }, { width: 22 }];
  ring.addRow(["Laporan laba rugi penawaran"]).font = { bold: true, size: 14 };
  ring.addRow(["Periode", `${fromS} sampai ${toS}`]);
  ring.addRow(["Klien", klien ?? "Semua klien"]);
  ring.addRow([]);
  ring.addRow(["Penawaran berhasil", b.count]).font = bold;
  for (const [label, v] of [
    ["Nilai penawaran sebelum diskon", b.beforeDiscount], ["Diskon & nego", -b.discount], ["Setelah diskon & nego (sebelum PPN)", b.penawaran],
    ["Modal barang (nilai MBP)", -b.modal], [b.laba < 0 ? "Rugi" : "Laba", b.laba],
  ] as const) ring.addRow([label, v]).getCell(2).numFmt = RP;
  ring.addRow(["Margin", margin(b.laba, b.penawaran)]).getCell(2).numFmt = PCT;
  ring.addRow([]);
  ring.addRow(["Hasil", "Penawaran", "Setelah diskon", "Laba"]).font = bold;
  for (const o of r.outcome) {
    const row = ring.addRow([HASIL_LABEL[o.hasil], o.count, o.penawaran, o.laba]);
    row.getCell(3).numFmt = RP; row.getCell(4).numFmt = RP;
  }
  if (r.unpriced > 0) ring.addRow([`${r.unpriced} penawaran belum di-ACC harganya, tidak dihitung`]);
  if (r.cancelled > 0) ring.addRow([`${r.cancelled} penawaran invoicenya dibatalkan, tidak dihitung`]);
  ring.addRow([]);
  ring.addRow(["Invoice (termasuk PPN)", "Jumlah invoice", "Nilai"]).font = bold;
  ring.addRow(["Lunas", r.invoices.lunas.count, r.invoices.lunas.amount]).getCell(3).numFmt = RP;
  ring.addRow(["Belum dibayar", r.invoices.belum.count, r.invoices.belum.amount]).getCell(3).numFmt = RP;
  ring.addRow(["Berhasil tapi belum ada invoice", r.invoices.tanpaInvoice]);

  const mon = wb.addWorksheet("Per bulan");
  mon.columns = [{ header: "Bulan", width: 14 }, { header: "Penawaran berhasil", width: 20 }, { header: "Laba", width: 20, style: { numFmt: RP } }];
  mon.getRow(1).font = bold;
  for (const m of r.months) mon.addRow([monthLabel(m.key, true), m.count, m.laba]);

  const kl = wb.addWorksheet("Per klien");
  kl.columns = [
    { header: "Klien", width: 34 }, { header: "Penawaran berhasil", width: 18 },
    { header: "Setelah diskon", width: 20, style: { numFmt: RP } }, { header: "Modal", width: 20, style: { numFmt: RP } },
    { header: "Laba", width: 20, style: { numFmt: RP } }, { header: "Margin", width: 10, style: { numFmt: PCT } },
  ];
  kl.getRow(1).font = bold;
  for (const c of r.clients) kl.addRow([c.client, c.count, c.penawaran, c.modal, c.laba, margin(c.laba, c.penawaran)]);
  kl.addRow(["Total", b.count, b.penawaran, b.modal, b.laba, margin(b.laba, b.penawaran)]).font = bold;

  const pen = wb.addWorksheet("Per penawaran");
  pen.columns = [
    { header: "No. penawaran", width: 22 }, { header: "Klien", width: 30 }, { header: "Tanggal", width: 12, style: { numFmt: "dd/mm/yyyy" } },
    { header: "Hasil", width: 16 }, { header: "Harga di-ACC", width: 13 },
    { header: "Sebelum diskon", width: 18, style: { numFmt: RP } }, { header: "Diskon & nego", width: 16, style: { numFmt: RP } },
    { header: "Setelah diskon", width: 18, style: { numFmt: RP } }, { header: "Modal", width: 18, style: { numFmt: RP } },
    { header: "Laba", width: 18, style: { numFmt: RP } }, { header: "Margin", width: 10, style: { numFmt: PCT } },
    { header: "Invoice", width: 18 }, { header: "Status invoice", width: 16 },
  ];
  pen.getRow(1).font = bold;
  for (const x of rows) {
    pen.addRow([
      x.mbpNo, x.client, new Date(x.date.getTime() + 7 * 3_600_000), HASIL_LABEL[x.hasil], x.priced ? "Ya" : "Belum",
      x.priced ? x.beforeDiscount : null, x.priced ? x.discount : null, x.priced ? x.penawaran : null, x.modal,
      x.priced ? x.laba : null, x.priced ? margin(x.laba, x.penawaran) : null, x.invoiceNo ?? "", INVOICE_LABEL[x.invoice],
    ]);
  }
  for (const ws of [mon, kl, pen]) ws.views = [{ state: "frozen", ySplit: 1 }];

  const buf = await wb.xlsx.writeBuffer();
  const name = `laporan-laba-rugi_${fromS}_${toS}.xlsx`;
  return new Response(buf as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
