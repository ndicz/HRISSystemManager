import { mbpSideOf, type MbpSide } from "@/lib/rbac";

export { mbpSideOf, type MbpSide };

// The MBP side (Admin MBP) never receives the selling price: not hidden in
// the UI but zeroed before it leaves the server, so it can't be read from
// the page payload either. Its own figures (cost, biaya lain-lain) stay.
export function hidePenawaranPrices<T extends { items: { price: number | null }[]; discountValue?: number; negoPrice?: number | null }>(m: T): T {
  return {
    ...m,
    items: m.items.map((it) => ({ ...it, price: 0 })),
    ...(m.discountValue !== undefined ? { discountValue: 0 } : {}),
    ...(m.negoPrice !== undefined ? { negoPrice: null } : {}),
  };
}
