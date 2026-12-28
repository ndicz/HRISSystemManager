import { db } from "@/lib/db";
import { ymdWib } from "@/lib/dates";
import { mbpBudgetOf, penawaranBudgetOf } from "@/lib/mbpValue";

// Laporan laba rugi of the penawaran (MBP page, Laporan tab, ADMIN only).
// One source for the page and the Excel download, so both always show the
// same figures. Laba = harga penawaran setelah diskon (before PPN, which
// only passes through) minus the MBP grand total, the same rule as
// mbpDocValues.

// "dibatalkan": the client had agreed, but its paid invoice was cancelled and
// the money given back, so it is listed without counting towards any total.
export type Hasil = "berhasil" | "menunggu" | "gagal" | "dibatalkan";
export type InvoiceState = "lunas" | "belum_dibayar" | "belum_ada" | "dibatalkan";

export type ReportRow = {
  id: string; mbpNo: string; client: string; date: Date; hasil: Hasil; priced: boolean;
  beforeDiscount: number; discount: number; penawaran: number; modal: number; laba: number; tagihan: number;
  invoice: InvoiceState; invoiceNo: string | null; invoiceDate: Date | null;
};

export type ReportFilter = { from: Date; to: Date; klien: string | null };

// "YYYY-MM-DD" (Jakarta day) to the start or the end of that day
export function parseDay(s: string | null | undefined, endOfDay: boolean): Date | undefined {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return undefined;
  const d = new Date(`${s}T00:00:00+07:00`);
  if (Number.isNaN(d.getTime())) return undefined;
  if (endOfDay) d.setTime(d.getTime() + 86_400_000 - 1);
  return d;
}

export type Preset = "bulan" | "3bulan" | "tahun" | "custom";

// The period from the page's query string; this year when nothing is given.
export function periodOf(sp: { periode?: string; from?: string; to?: string; klien?: string }, now = new Date()) {
  const today = ymdWib(now);
  const [y, m] = today.split("-").map(Number);
  let preset: Preset = sp.periode === "bulan" || sp.periode === "3bulan" ? sp.periode : "tahun";
  let fromS = `${y}-01-01`;
  if (preset === "bulan") fromS = `${today.slice(0, 7)}-01`;
  if (preset === "3bulan") {
    const start = new Date(Date.UTC(y, m - 3, 1));
    fromS = start.toISOString().slice(0, 10);
  }
  let toS = today;
  const from = parseDay(sp.from, false);
  const to = parseDay(sp.to, true);
  if (sp.periode === "custom" && from && to && from <= to) {
    preset = "custom";
    fromS = sp.from!;
    toS = sp.to!;
  }
  const klien = sp.klien?.trim() || null;
  return { preset, fromS, toS, filter: { from: parseDay(fromS, false)!, to: parseDay(toS, true)!, klien } satisfies ReportFilter };
}

export async function loadReportRows(f: ReportFilter): Promise<{ rows: ReportRow[]; clients: string[] }> {
  const mbps = await db.mbp.findMany({
    where: { isDraft: false, status: { not: "dibatalkan" }, date: { gte: f.from, lte: f.to } },
    include: {
      items: true,
      client: { select: { name: true } },
      invoiceBj: { select: { invoiceNo: true, status: true, date: true } },
    },
    orderBy: { date: "desc" },
  });
  const all = mbps.map((m): ReportRow => {
    const pen = penawaranBudgetOf(m);
    const modal = mbpBudgetOf(m).grand;
    const priced = !!m.priceAccAt;
    const hasil: Hasil = m.invoiceBj?.status === "dibatalkan" ? "dibatalkan" : m.status === "disetujui_klien" ? "berhasil" : m.status === "ditolak_klien" ? "gagal" : "menunggu";
    const invoice: InvoiceState = !m.invoiceBj ? "belum_ada" : m.invoiceBj.status === "lunas" ? "lunas" : m.invoiceBj.status === "dibatalkan" ? "dibatalkan" : "belum_dibayar";
    return {
      id: m.id, mbpNo: m.mbpNo, client: m.client?.name ?? m.clientNameManual ?? "-", date: m.date, hasil, priced,
      beforeDiscount: priced ? pen.beforeDiscount : 0, discount: priced ? pen.discount + pen.nego : 0, // diskon and the price lowered by nego
      penawaran: priced ? pen.afterDiscount : 0, modal, laba: priced ? pen.afterDiscount - modal : 0, tagihan: priced ? pen.grand : 0,
      invoice, invoiceNo: m.invoiceBj?.invoiceNo ?? null, invoiceDate: m.invoiceBj?.date ?? null,
    };
  });
  const clients = [...new Set(all.map((r) => r.client))].sort((a, b) => a.localeCompare(b, "id"));
  return { rows: f.klien ? all.filter((r) => r.client === f.klien) : all, clients };
}

const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0);

export function summarize(rows: ReportRow[], f: ReportFilter) {
  const priced = rows.filter((r) => r.priced);
  const won = priced.filter((r) => r.hasil === "berhasil");
  const bridge = {
    count: won.length,
    beforeDiscount: sum(won, (r) => r.beforeDiscount),
    discount: sum(won, (r) => r.discount),
    penawaran: sum(won, (r) => r.penawaran),
    modal: sum(won, (r) => r.modal),
    laba: sum(won, (r) => r.laba),
  };
  const outcome = (["berhasil", "menunggu", "gagal"] as const).map((h) => {
    const xs = priced.filter((r) => r.hasil === h);
    return { hasil: h, count: xs.length, penawaran: sum(xs, (r) => r.penawaran), laba: sum(xs, (r) => r.laba) };
  });
  const invoiced = won.filter((r) => r.invoice !== "belum_ada");
  const invoices = {
    lunas: { count: invoiced.filter((r) => r.invoice === "lunas").length, amount: sum(invoiced.filter((r) => r.invoice === "lunas"), (r) => r.tagihan) },
    belum: { count: invoiced.filter((r) => r.invoice === "belum_dibayar").length, amount: sum(invoiced.filter((r) => r.invoice === "belum_dibayar"), (r) => r.tagihan) },
    tanpaInvoice: won.length - invoiced.length,
    unpaid: invoiced
      .filter((r) => r.invoice === "belum_dibayar")
      .sort((a, b) => (a.invoiceDate?.getTime() ?? 0) - (b.invoiceDate?.getTime() ?? 0)),
  };
  // every month of the period, also the empty ones
  const months: { key: string; laba: number; count: number }[] = [];
  const start = ymdWib(f.from).slice(0, 7);
  const end = ymdWib(f.to).slice(0, 7);
  let [y, m] = start.split("-").map(Number);
  while (months.length < 36) {
    const key = `${y}-${String(m).padStart(2, "0")}`;
    if (key > end) break;
    const xs = won.filter((r) => ymdWib(r.date).slice(0, 7) === key);
    months.push({ key, laba: sum(xs, (r) => r.laba), count: xs.length });
    if (++m > 12) { m = 1; y++; }
  }
  const byClient = new Map<string, { client: string; count: number; penawaran: number; modal: number; laba: number }>();
  for (const r of won) {
    const c = byClient.get(r.client) ?? { client: r.client, count: 0, penawaran: 0, modal: 0, laba: 0 };
    c.count++; c.penawaran += r.penawaran; c.modal += r.modal; c.laba += r.laba;
    byClient.set(r.client, c);
  }
  const clients = [...byClient.values()].sort((a, b) => b.laba - a.laba);
  return { bridge, outcome, invoices, months, clients, unpriced: rows.length - priced.length, cancelled: rows.filter((r) => r.hasil === "dibatalkan").length, total: rows.length };
}

export const margin = (laba: number, penawaran: number) => (penawaran > 0 ? (laba / penawaran) * 100 : 0);

export const HASIL_LABEL: Record<Hasil, string> = { berhasil: "Berhasil", menunggu: "Menunggu klien", gagal: "Gagal", dibatalkan: "Dibatalkan" };
export const INVOICE_LABEL: Record<InvoiceState, string> = { lunas: "Lunas", belum_dibayar: "Belum dibayar", belum_ada: "Belum ada", dibatalkan: "Dibatalkan" };
const MONTH = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
export const monthLabel = (key: string, withYear = false) => {
  const [y, m] = key.split("-").map(Number);
  return withYear ? `${MONTH[m - 1]} ${y}` : MONTH[m - 1];
};
