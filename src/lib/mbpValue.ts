// Per-project figures from an MBP document's items. Penawaran is the
// selling price (what the client is quoted), nilai MBP the material cost
// behind it; PPN is a pass-through to the tax office, so profit is always
// before PPN. Cancelled and client-rejected documents don't count.
export type MbpValueItem = { qty: number; cost: number; price: number };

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
