// Per-project figures from an MBP document's items. Penawaran is the
// selling price (what the client is quoted), nilai MBP the material cost
// behind it; PPN is a pass-through to the tax office, so profit is always
// before PPN. Cancelled and client-rejected documents don't count.
export type MbpValueItem = { qty: number; cost: number; price: number };

// The budgeting-plan sheet: Total (items at their price, plus any old
// per-item biaya lain), then the biaya lain-lain lines the user writes —
// each either a percentage of the item total ("DLL 10%") or a fixed
// amount ("Ongkir Rp150.000") — then PAJAK % on all of that, and the Grand
// Total. `ongkir` and `dllPercent` are the older fixed fields, still
// counted for documents saved before the lines existed.
export type MbpExtraCost = { label: string; kind: "percent" | "amount"; value: number };
// Diskon comes last, under PAJAK: a % of the total after tax, or a fixed amount.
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
  const beforeTax = total + lines.reduce((s, x) => s + x.amount, 0);
  const tax = Math.round((beforeTax * taxPercent) / 100);
  const afterTax = beforeTax + tax;
  const dv = Math.max(0, discount.value || 0);
  const disc = Math.min(afterTax, Math.round(discount.kind === "amount" ? dv : (afterTax * dv) / 100));
  return { total, lines, tax, discount: disc, grand: afterTax - disc };
}

// "DLL 10%" / "Ongkir" — the label a line is shown and printed with
export function extraCostLabel(x: MbpExtraCost) {
  const name = x.label || "Biaya lain";
  return x.kind === "percent" ? `${name} ${x.value}%` : name;
}

// The whole MBP document's figures, both sides of it: the budgeting plan
// (harga MBP) and the penawaran (harga penawaran) — the same biaya
// lain-lain lines, pajak and diskon applied to each. A % line or diskon
// follows its side's total; a fixed Rp line is the same on both.
export type MbpDoc = {
  items: { qty: number; cost: number; price: number; otherCost?: number }[];
  ongkir?: number; dllPercent?: number; extraCosts?: unknown;
  withPpn: boolean; ppnPercent: number;
  discountKind?: string | null; discountValue?: number | null;
};

const docExtras = (d: MbpDoc) => ({
  extras: parseExtraCosts(d.extraCosts),
  tax: d.withPpn ? d.ppnPercent : 0,
  discount: discountOf(d.discountKind, d.discountValue),
});

export function mbpBudgetOf(d: MbpDoc) {
  const x = docExtras(d);
  return mbpBudget(d.items, d.ongkir ?? 0, d.dllPercent ?? 0, x.extras, x.tax, x.discount);
}

export function penawaranBudgetOf(d: MbpDoc, prices?: number[]) {
  const x = docExtras(d);
  const items = d.items.map((i, k) => ({ qty: i.qty, cost: prices ? (prices[k] ?? 0) : i.price }));
  return mbpBudget(items, d.ongkir ?? 0, d.dllPercent ?? 0, x.extras, x.tax, x.discount);
}

export const MBP_STATUS_NOT_COUNTED = ["dibatalkan", "ditolak_klien"];

export function mbpValues(items: MbpValueItem[]) {
  const penawaran = items.reduce((s, i) => s + i.qty * i.price, 0);
  const nilaiMbp = items.reduce((s, i) => s + i.qty * i.cost, 0);
  const laba = penawaran - nilaiMbp;
  const marginPct = penawaran > 0 ? (laba / penawaran) * 100 : 0;
  return { penawaran, nilaiMbp, laba, marginPct };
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
