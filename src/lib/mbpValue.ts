import { invoiceBjDiscountValue } from "@/lib/finance";

// One document, two sides.
// - The MBP (budgeting plan, Jibal): Total of the items at harga MBP, then
//   the biaya lain-lain lines the user writes — each a percentage of the
//   item total ("DLL 10%") or a fixed amount ("Ongkir Rp150.000") — and the
//   Grand Total. No pajak or diskon on this side.
// - The Penawaran (Marketing): the same lines on the harga penawaran
//   total = harga sebelum diskon; then Diskon (% of that, or a fixed
//   amount) = harga setelah diskon; then PPN on that; Total penawaran.
// `ongkir` and `dllPercent` are the older fixed fields, still counted for
// documents saved before the lines existed.
export type MbpExtraCost = { label: string; kind: "percent" | "amount"; value: number };
export type MbpDiscount = { kind: "percent" | "amount"; value: number };
export const discountOf = (kind: string | null | undefined, value: number | null | undefined): MbpDiscount =>
  ({ kind: kind === "amount" ? "amount" : "percent", value: Math.max(0, value ?? 0) });

export function parseExtraCosts(v: unknown): MbpExtraCost[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((x): MbpExtraCost => {
      const o = (x ?? {}) as { label?: unknown; kind?: unknown; value?: unknown; percent?: unknown };
      const kind = o.kind === "amount" ? "amount" : "percent";
      // lines saved before `kind` existed were {label, percent}
      const value = Math.max(0, Number(o.value ?? o.percent) || 0);
      return { label: String(o.label ?? "").trim(), kind, value };
    })
    .filter((x) => x.value > 0);
}

export function mbpBudget(
  items: { qty: number; cost: number; otherCost?: number }[],
  ongkir: number,
  dllPercent: number,
  extras: MbpExtraCost[] = [],
  taxPercent = 0,
  discount: MbpDiscount = { kind: "percent", value: 0 },
  negoPrice: number | null = null,
) {
  const total = items.reduce((s, i) => s + i.qty * i.cost + (i.otherCost ?? 0), 0);
  const lines = [
    ...(ongkir > 0 ? [{ label: "Ongkir", kind: "amount" as const, value: ongkir }] : []),
    ...(dllPercent > 0 ? [{ label: "DLL", kind: "percent" as const, value: dllPercent }] : []),
    ...extras.filter((x) => x.value > 0),
  ].map((x) => ({ ...x, amount: x.kind === "amount" ? Math.round(x.value) : Math.round((total * x.value) / 100) }));
  const beforeDiscount = total + lines.reduce((s, x) => s + x.amount, 0);
  const dv = Math.max(0, discount.value || 0);
  const disc = Math.min(beforeDiscount, Math.round(discount.kind === "amount" ? dv : (beforeDiscount * dv) / 100));
  const afterDiscountOnly = beforeDiscount - disc;
  const taxOf = (base: number) => Math.round((base * taxPercent) / 100);
  const grandNoNego = afterDiscountOnly + taxOf(afterDiscountOnly);
  // Harga nego: the Total Penawaran agreed with the client, PPN included. It
  // can only lower the price; an empty one (null) or a higher one changes
  // nothing. The price before PPN is worked back from it, picking the base
  // whose base + PPN lands on the agreed total (or just under it).
  let nego = 0;
  if (negoPrice !== null && negoPrice >= 0 && Math.round(negoPrice) < grandNoNego) {
    const target = Math.round(negoPrice);
    let base = Math.floor((target * 100) / (100 + taxPercent));
    while (base + 1 + taxOf(base + 1) <= target) base++;
    while (base > 0 && base + taxOf(base) > target) base--;
    nego = afterDiscountOnly - Math.min(base, afterDiscountOnly);
  }
  // afterDiscount is the final price before PPN (after diskon and nego): the
  // revenue the laba and the invoice are counted from
  const afterDiscount = afterDiscountOnly - nego;
  const tax = taxOf(afterDiscount);
  return { total, lines, beforeDiscount, discount: disc, afterDiscountOnly, nego, afterDiscount, tax, grand: afterDiscount + tax, grandNoNego };
}

// "DLL 10%" / "Ongkir" — the label a line is shown and printed with
export function extraCostLabel(x: MbpExtraCost) {
  const name = x.label || "Biaya lain";
  return x.kind === "percent" ? `${name} ${x.value}%` : name;
}

export type MbpDoc = {
  items: { qty: number; cost: number; price: number; otherCost?: number }[];
  ongkir?: number; dllPercent?: number; extraCosts?: unknown;
  withPpn: boolean; ppnPercent: number;
  discountKind?: string | null; discountValue?: number | null;
  negoPrice?: number | null;
};

// The MBP side: items at harga MBP + biaya lain-lain. No pajak, no diskon.
export function mbpBudgetOf(d: Omit<MbpDoc, "withPpn" | "ppnPercent"> & Partial<MbpDoc>) {
  return mbpBudget(d.items, d.ongkir ?? 0, d.dllPercent ?? 0, parseExtraCosts(d.extraCosts));
}

// The Penawaran side: items at harga penawaran (or `prices` while they're
// being edited) + the same biaya lain-lain, then diskon, then PPN.
export function penawaranBudgetOf(d: MbpDoc, prices?: number[]) {
  const items = d.items.map((i, k) => ({ qty: i.qty, cost: prices ? (prices[k] ?? 0) : i.price }));
  return mbpBudget(items, d.ongkir ?? 0, d.dllPercent ?? 0, parseExtraCosts(d.extraCosts), d.withPpn ? d.ppnPercent : 0, discountOf(d.discountKind, d.discountValue), d.negoPrice ?? null);
}

// The invoice made from an approved penawaran: the items at harga penawaran,
// each biaya lain-lain as a line of its own, and the diskon — so the invoice
// asks for exactly the Total penawaran the client agreed to. An invoice only
// has a whole-percent discount, so a fixed-amount or fractional one becomes
// a negative line instead.
export function invoiceFromPenawaran(d: Omit<MbpDoc, "items"> & { items: (MbpDoc["items"][number] & { desc: string })[] }) {
  const b = penawaranBudgetOf(d);
  const items = [
    ...d.items.map((i) => ({ desc: i.desc, qty: i.qty, price: i.price })),
    ...b.lines.filter((x) => x.amount !== 0).map((x) => ({ desc: extraCostLabel(x), qty: 1, price: x.amount })),
  ];
  const disc = discountOf(d.discountKind, d.discountValue);
  // the price lowered after negotiation is a line of its own
  const negoLine = b.nego > 0 ? [{ desc: "Potongan harga (nego)", qty: 1, price: -b.nego }] : [];
  if (b.discount === 0) return { items: [...items, ...negoLine], discountPercent: 0 };
  if (b.nego === 0 && disc.kind === "percent" && Number.isInteger(disc.value) && disc.value <= 100 && invoiceBjDiscountValue(items, disc.value) === b.discount) {
    return { items, discountPercent: disc.value };
  }
  const label = disc.kind === "percent" ? `Diskon ${disc.value}%` : "Diskon";
  return { items: [...items, { desc: label, qty: 1, price: -b.discount }, ...negoLine], discountPercent: 0 };
}

export const MBP_STATUS_NOT_COUNTED = ["dibatalkan", "ditolak_klien"];

// Rugi laba of one document: the penawaran after diskon and before PPN
// (PPN only passes through to the tax office) against the MBP grand total.
export function mbpDocValues(d: MbpDoc) {
  const penawaran = penawaranBudgetOf(d).afterDiscount;
  const nilaiMbp = mbpBudgetOf(d).grand;
  return { penawaran, nilaiMbp, laba: penawaran - nilaiMbp };
}

// Rp999 triliun: far above any real job, and still exact as a JS number (see
// lib/rupiah). Checked up front, so a slip of the keys can't be ACC'd.
export const MAX_RP = 999_999_999_999_999;

// The price dialog reports itself open every PRICE_OPEN_PING_MS. A browser that
// was closed or lost its connection stops counting after PRICE_OPEN_MS (more
// than two pings, as a background tab's timers may run only once a minute).
export const PRICE_OPEN_PING_MS = 30_000;
export const PRICE_OPEN_MS = 150_000;
export const priceOpenSince = () => new Date(Date.now() - PRICE_OPEN_MS);

// Why a numbered MBP can no longer be changed, or null while it still can: it
// is locked as soon as its penawaran is open, saved as a draft or ACC'd.
export type MbpLock = "closed" | "acc" | "draft" | "open";
export function mbpLock(m: { isDraft: boolean; status: string; invoiceBjId: string | null; priceAccAt: Date | null; priceDraftAt: Date | null; priceOpenAt: Date | null; items: { price: number }[] }): MbpLock | null {
  if (m.isDraft || (m.status !== "draft" && m.status !== "terkirim") || m.invoiceBjId) return "closed";
  if (m.priceAccAt) return "acc";
  if (m.priceDraftAt || m.items.some((i) => i.price > 0)) return "draft";
  return m.priceOpenAt && m.priceOpenAt > priceOpenSince() ? "open" : null;
}
export const MBP_LOCK_TEXT: Record<MbpLock, string> = {
  closed: "MBP ini sudah selesai diproses, jadi tidak bisa diubah lagi.",
  acc: "Harganya sudah di-ACC di penawaran, jadi MBP ini tidak bisa diubah lagi.",
  draft: "Penawarannya sudah disimpan sebagai draft, jadi MBP ini tidak bisa diubah lagi.",
  open: "Penawarannya sedang dibuka, jadi MBP ini belum bisa diubah. Coba lagi setelah ditutup.",
};

export const MBP_STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  terkirim: "Terkirim",
  disetujui_klien: "Disetujui klien",
  ditolak_klien: "Ditolak klien",
  dibatalkan: "Dibatalkan",
};

// Requests anyone in the office sees: everything except other people's
// unsubmitted drafts.
export const mbpRequestVisibleTo = (userId: string) => ({
  OR: [{ status: { not: "draft" } }, { createdById: userId }],
});
