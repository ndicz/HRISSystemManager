// Per-project figures from an MBP document's items. Penawaran is the
// selling price (what the client is quoted), nilai MBP the material cost
// behind it; PPN is a pass-through to the tax office, so profit is always
// before PPN. Cancelled and client-rejected documents don't count.
export type MbpValueItem = { qty: number; cost: number; price: number };

// The budgeting-plan sheet: Total (items at their price, plus any old
// per-item biaya lain), then ONGKIR, the biaya lain-lain lines — each a
// percentage of the total, like "DLL 10%" — then PAJAK % on all of that,
// and the Grand Total. dllPercent is the older single DLL field, still
// counted for documents saved before the lines existed.
export type MbpExtraCost = { label: string; percent: number };

export function parseExtraCosts(v: unknown): MbpExtraCost[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((x) => ({ label: String((x as MbpExtraCost)?.label ?? "").trim(), percent: Math.max(0, Number((x as MbpExtraCost)?.percent) || 0) }))
    .filter((x) => x.percent > 0);
}

export function mbpBudget(
  items: { qty: number; cost: number; otherCost?: number }[],
  ongkir: number,
  dllPercent: number,
  extras: MbpExtraCost[] = [],
  taxPercent = 0,
) {
  const total = items.reduce((s, i) => s + i.qty * i.cost + (i.otherCost ?? 0), 0);
  const lines = [
    ...(dllPercent > 0 ? [{ label: "DLL", percent: dllPercent }] : []),
    ...extras.filter((x) => x.percent > 0),
  ].map((x) => ({ ...x, amount: Math.round((total * x.percent) / 100) }));
  const beforeTax = total + ongkir + lines.reduce((s, x) => s + x.amount, 0);
  const tax = Math.round((beforeTax * taxPercent) / 100);
  return { total, lines, tax, grand: beforeTax + tax };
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
