import type * as P from "@prisma/client";

// Rupiah columns are BIGINT, which Prisma hands over as a JS bigint. The app
// counts in plain numbers (exact up to Rp9.007 triliun), so lib/db turns these
// into numbers on every read. A new BigInt column has to be listed here.
const num = (v: bigint) => Number(v);
const money = <F extends string>(field: F) => ({
  needs: { [field]: true } as { [K in F]: true },
  compute: (row: { [K in F]: bigint }) => num(row[field]),
});

export const rupiahAsNumber = {
  client: { feeValue: money("feeValue") },
  invoice: { gajiTotal: money("gajiTotal"), feeTotal: money("feeTotal"), total: money("total") },
  invoiceBjItem: { price: money("price") },
  account: { budget: { needs: { budget: true as const }, compute: (a: { budget: bigint | null }) => (a.budget === null ? null : num(a.budget)) } },
  cashAccount: { opening: money("opening") },
  transaction: { amount: money("amount") },
  payable: { amount: money("amount") },
  inventoryItem: { price: money("price") },
  inventoryRequest: { unitPrice: money("unitPrice") },
  mbpRequest: { cost: money("cost") },
  mbp: {
    ongkir: money("ongkir"),
    negoPrice: { needs: { negoPrice: true as const }, compute: (m: { negoPrice: bigint | null }) => (m.negoPrice === null ? null : num(m.negoPrice)) },
  },
  mbpItem: { otherCost: money("otherCost"), cost: money("cost"), price: money("price") },
  lead: { estimatedValue: money("estimatedValue") },
};

// The models as lib/db returns them.
type Read<T> = { [K in keyof T]: T[K] extends bigint ? number : T[K] extends bigint | null ? Exclude<T[K], bigint> | number : T[K] };
export type Client = Read<P.Client>;
export type Invoice = Read<P.Invoice>;
export type InvoiceBj = P.InvoiceBj;
export type InvoiceBjItem = Read<P.InvoiceBjItem>;
export type Account = Read<P.Account>;
export type CashAccount = Read<P.CashAccount>;
export type Transaction = Read<P.Transaction>;
export type Payable = Read<P.Payable>;
export type InventoryItem = Read<P.InventoryItem>;
export type InventoryRequest = Read<P.InventoryRequest>;

// What the computed fields above leave behind is an object with a hidden
// symbol property, which Next refuses to pass from a server page to a client
// component. Copy every result into plain objects (dates and JSON stay as is).
export function plainCopy<T>(v: T): T {
  if (Array.isArray(v)) return v.map(plainCopy) as T;
  if (v && typeof v === "object" && !(v instanceof Date) && !(v instanceof Uint8Array)) {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v)) out[k] = plainCopy((v as Record<string, unknown>)[k]);
    return out as T;
  }
  return typeof v === "bigint" ? (Number(v) as T) : v;
}
