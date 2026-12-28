import { ymdWib } from "@/lib/dates";
import type { Account, Client, Invoice, InvoiceBj, InvoiceBjItem, Transaction } from "@/lib/rupiah";

// Modules that post to Kas on their own (Transaction.source).
export const TRANSACTION_SOURCE_LABEL: Record<string, string> = {
  gaji: "Penggajian",
  thr: "THR",
  penugasan: "Penugasan karyawan",
  invoice: "Klien & Tagihan",
  gudang: "Gudang",
  hutang: "Hutang Usaha",
  transfer: "Transfer antar rekening",
};

export function monthKey(d: Date): string {
  return ymdWib(d).slice(0, 7); // Indonesian month, on any server
}

const MONTH_NAMES = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

// A calendar-month period picker's option list — rolling window relative
// to today instead of a year hardcoded into the option values, so it keeps
// offering the current month (and recent/upcoming ones) without a code
// change every January.
export function monthKeyOptions(monthsBack = 12, monthsForward = 3): { value: string; label: string }[] {
  const now = new Date();
  const options = [];
  for (let i = -monthsBack; i <= monthsForward; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
    const value = monthKey(d);
    options.push({ value, label: `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}` });
  }
  return options;
}

// ── Invoice Barang & Jasa totals ────────────────────────────────────────

export function invoiceBjSubtotal(items: { qty: number; price: number }[]): number {
  return items.reduce((s, it) => s + it.qty * it.price, 0);
}

export function invoiceBjDiscountValue(items: { qty: number; price: number }[], discountPercent: number): number {
  return Math.round(invoiceBjSubtotal(items) * (discountPercent / 100));
}

export function invoiceBjTotal(items: { qty: number; price: number }[], discountPercent: number, withPpn: boolean, ppnPercent = 11): number {
  const afterDiscount = invoiceBjSubtotal(items) - invoiceBjDiscountValue(items, discountPercent);
  return afterDiscount + invoiceBjPpn(items, discountPercent, withPpn, ppnPercent);
}

// The PPN part of an invoice B&J total (11% unless the MBP it came from used another rate). It's collected on the state's
// behalf (owed onward as Utang PPN), so it isn't the company's revenue —
// payments book total − PPN to Pendapatan and the PPN to a Kewajiban account.
export function invoiceBjPpn(items: { qty: number; price: number }[], discountPercent: number, withPpn: boolean, ppnPercent = 11): number {
  if (!withPpn) return 0;
  const afterDiscount = invoiceBjSubtotal(items) - invoiceBjDiscountValue(items, discountPercent);
  return Math.round(afterDiscount * (ppnPercent / 100));
}

// ── MBP (Material Budget Plan / penawaran) totals ───────────────────────

export function mbpPpnValue(items: { qty: number; price: number }[], withPpn: boolean, ppnPercent: number): number {
  return withPpn ? Math.round(invoiceBjSubtotal(items) * (ppnPercent / 100)) : 0;
}

export function mbpTotal(items: { qty: number; price: number }[], withPpn: boolean, ppnPercent: number): number {
  return invoiceBjSubtotal(items) + mbpPpnValue(items, withPpn, ppnPercent);
}

// ── Aging piutang, shared by /klien (full breakdown) and /kas (total card) ─

type InvoiceBjAging = InvoiceBj & { client: Client; items: InvoiceBjItem[] };
type InvoiceAging = Invoice & { client: Client };

export const AGING_BUCKET_ORDER = ["Belum jatuh tempo", "1-30 hari", "31-60 hari", "61-90 hari", ">90 hari"];

export function agingBucket(dueDate: Date, ref: Date): string {
  const days = Math.floor((ref.getTime() - dueDate.getTime()) / 86400000);
  if (days <= 0) return "Belum jatuh tempo";
  if (days <= 30) return "1-30 hari";
  if (days <= 60) return "31-60 hari";
  if (days <= 90) return "61-90 hari";
  return ">90 hari";
}

export type AgingRow = { id: string; type: "bj" | "outsourcing"; name: string; source: string; dueDate: Date; docHandoverDate: Date | null; amount: number; bucket: string };

export function computeAgingRows(invoicesBj: InvoiceBjAging[], invoices: InvoiceAging[], now: Date): AgingRow[] {
  const rows: AgingRow[] = [];

  for (const inv of invoicesBj) {
    if (inv.status === "lunas" || inv.status === "dibatalkan") continue;
    rows.push({
      id: inv.id,
      type: "bj",
      name: inv.client.name + " — " + inv.invoiceNo,
      source: "Barang & Jasa",
      dueDate: inv.dueDate,
      docHandoverDate: inv.docHandoverDate,
      amount: invoiceBjTotal(inv.items, inv.discountPercent, inv.withPpn, inv.ppnPercent),
      bucket: agingBucket(inv.dueDate, now),
    });
  }
  for (const inv of invoices) {
    if (inv.status === "lunas" || inv.status === "dibatalkan" || !inv.dueDate) continue;
    rows.push({
      id: inv.id,
      type: "outsourcing",
      name: inv.client.name + " — " + inv.invoiceNo,
      source: "Outsourcing",
      dueDate: inv.dueDate,
      docHandoverDate: inv.docHandoverDate,
      amount: inv.total,
      bucket: agingBucket(inv.dueDate, now),
    });
  }

  rows.sort((a, b) => AGING_BUCKET_ORDER.indexOf(a.bucket) - AGING_BUCKET_ORDER.indexOf(b.bucket));
  return rows;
}

// ── Terbilang: converts a Rupiah amount to Indonesian words, for printed
// invoices (e.g. "Lima juta rupiah") ────────────────────────────────────

const ONES = ["", "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan"];

function spellBelowThousand(n: number): string {
  if (n === 0) return "";
  if (n < 10) return ONES[n];
  if (n < 20) return (n === 10 ? "sepuluh" : n === 11 ? "sebelas" : ONES[n - 10] + " belas");
  if (n < 100) {
    const tens = Math.floor(n / 10);
    const rest = n % 10;
    return (tens === 1 ? "sepuluh" : ONES[tens] + " puluh") + (rest ? " " + ONES[rest] : "");
  }
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  return (hundreds === 1 ? "seratus" : ONES[hundreds] + " ratus") + (rest ? " " + spellBelowThousand(rest) : "");
}

function spellInteger(n: number): string {
  if (n === 0) return "nol";
  const groups: [number, string][] = [
    [1_000_000_000_000, "triliun"],
    [1_000_000_000, "miliar"],
    [1_000_000, "juta"],
    [1_000, "ribu"],
  ];
  let remaining = n;
  const parts: string[] = [];
  for (const [value, label] of groups) {
    const count = Math.floor(remaining / value);
    if (count > 0) {
      // "seribu", not "satu ribu"
      parts.push((value === 1_000 && count === 1 ? "se" : spellBelowThousand(count) + " ") + label);
      remaining -= count * value;
    }
  }
  if (remaining > 0) parts.push(spellBelowThousand(remaining));
  return parts.join(" ").trim();
}

export function terbilang(amount: number): string {
  const n = Math.round(Math.abs(amount));
  const words = spellInteger(n);
  const capitalized = words.charAt(0).toUpperCase() + words.slice(1);
  return (amount < 0 ? "Minus " + capitalized : capitalized) + " rupiah";
}

export function laporanLabaRugi(accounts: Account[], transactions: Transaction[], period: string) {
  const inPeriod = transactions.filter((t) => monthKey(t.date) === period && !t.isTransfer);

  // Net per account: a reversal posts the opposite direction on the same
  // account (Batalkan invoice = keluar on 4001, pembatalan pengambilan
  // gudang = masuk on 5011), so it has to be subtracted, not ignored —
  // otherwise a cancelled invoice still showed as revenue.
  const net = (accountId: string, positive: "masuk" | "keluar") => inPeriod
    .filter((t) => t.accountCoaId === accountId)
    .reduce((s, t) => s + (t.type === positive ? t.amount : -t.amount), 0);

  // Only pendapatan/beban accounts belong on an income statement —
  // aset/kewajiban/modal accounts are balance-sheet categories and are
  // correctly left out here rather than falling into either bucket.
  const pendapatanRows = accounts
    .filter((a) => a.type === "pendapatan")
    .map((a) => {
      return { account: a, amt: net(a.id, "masuk") };
    });
  const bebanRows = accounts
    .filter((a) => a.type === "beban")
    .map((a) => {
      return { account: a, amt: net(a.id, "keluar") };
    });

  const totalPendapatan = pendapatanRows.reduce((s, r) => s + r.amt, 0);
  const totalBeban = bebanRows.reduce((s, r) => s + r.amt, 0);
  return { pendapatanRows, bebanRows, totalPendapatan, totalBeban, labaRugi: totalPendapatan - totalBeban };
}

export function saldoKasSampai(openingTotal: number, transactions: Transaction[], period: string) {
  return (
    openingTotal +
    transactions
      .filter((t) => monthKey(t.date) <= period)
      .reduce((s, t) => s + (t.type === "masuk" ? t.amount : -t.amount), 0)
  );
}

export function saldoKasSebelum(openingTotal: number, transactions: Transaction[], period: string) {
  return (
    openingTotal +
    transactions
      .filter((t) => monthKey(t.date) < period)
      .reduce((s, t) => s + (t.type === "masuk" ? t.amount : -t.amount), 0)
  );
}
