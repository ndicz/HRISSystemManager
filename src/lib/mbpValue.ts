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
  const afterDiscount = beforeDiscount - disc;
  const tax = Math.round((afterDiscount * taxPercent) / 100);
  return { total, lines, beforeDiscount, discount: disc, afterDiscount, tax, grand: afterDiscount + tax };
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
};

// The MBP side: items at harga MBP + biaya lain-lain. No pajak, no diskon.
export function mbpBudgetOf(d: Omit<MbpDoc, "withPpn" | "ppnPercent"> & Partial<MbpDoc>) {
  return mbpBudget(d.items, d.ongkir ?? 0, d.dllPercent ?? 0, parseExtraCosts(d.extraCosts));
}

// The Penawaran side: items at harga penawaran (or `prices` while they're
// being edited) + the same biaya lain-lain, then diskon, then PPN.
export function penawaranBudgetOf(d: MbpDoc, prices?: number[]) {
  const items = d.items.map((i, k) => ({ qty: i.qty, cost: prices ? (prices[k] ?? 0) : i.price }));
  return mbpBudget(items, d.ongkir ?? 0, d.dllPercent ?? 0, parseExtraCosts(d.extraCosts), d.withPpn ? d.ppnPercent : 0, discountOf(d.discountKind, d.discountValue));
}

export const MBP_STATUS_NOT_COUNTED = ["dibatalkan", "ditolak_klien"];

// Rugi laba of one document: the penawaran after diskon and before PPN
// (PPN only passes through to the tax office) against the MBP grand total.
export function mbpDocValues(d: MbpDoc) {
  const penawaran = penawaranBudgetOf(d).afterDiscount;
  const nilaiMbp = mbpBudgetOf(d).grand;
  return { penawaran, nilaiMbp, laba: penawaran - nilaiMbp };
}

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
