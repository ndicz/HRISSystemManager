import { test, expect } from "@playwright/test";
import { invoiceBjTotal } from "../src/lib/finance";
import { dateWib, monthWib, ymdWib } from "../src/lib/dates";
import { invoiceFromPenawaran, mbpBudgetOf, penawaranBudgetOf } from "../src/lib/mbpValue";

// No browser or database: the arithmetic itself, on many made-up documents.
test("Hitungan: 50.000 penawaran acak, tagihan invoice selalu sama dengan total penawaran", () => {
  let seed = 20261221;
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let k = 0; k < 50_000; k++) {
    const d = {
      items: Array.from({ length: 1 + rnd(5) }, (_, i) => ({ desc: `Barang ${i}`, qty: 1 + rnd(300), cost: rnd(5_000_000), price: rnd(7_000_000) })),
      ongkir: 0, dllPercent: 0,
      extraCosts: Array.from({ length: rnd(4) }, (_, i) => (rnd(2) ? { label: `Biaya ${i}`, kind: "amount", value: rnd(900_000) } : { label: `Persen ${i}`, kind: "percent", value: rnd(200) / 10 })),
      withPpn: rnd(2) === 1, ppnPercent: [11, 12, 0][rnd(3)],
      ...(rnd(2) ? { discountKind: "percent", discountValue: rnd(1001) / 10 } : { discountKind: "amount", discountValue: rnd(3_000_000) }),
    };
    const pen = penawaranBudgetOf(d);
    const bill = invoiceFromPenawaran(d);
    // plain comparisons: 200.000 expect() calls would take minutes
    const wrong = [
      invoiceBjTotal(bill.items, bill.discountPercent, d.withPpn, d.ppnPercent) !== pen.grand && "invoice berbeda dari penawaran",
      pen.beforeDiscount - pen.discount !== pen.afterDiscount && "diskon tidak pas",
      pen.grand < 0 && "total minus",
      // diskon, PPN and selling prices never change what the goods cost
      mbpBudgetOf(d).grand !== mbpBudgetOf({ ...d, withPpn: false, discountValue: 0, items: d.items.map((x) => ({ ...x, price: 0 })) }).grand && "modal berubah",
    ].filter(Boolean);
    if (wrong.length) expect(wrong, JSON.stringify(d)).toEqual([]);
  }
});

test("Tanggal: subuh di awal bulan dan tahun tetap tanggal Indonesia, di server mana pun", () => {
  const d = new Date("2026-12-31T18:30:00Z"); // 1 January 2027, 01:30 WIB
  expect(ymdWib(d)).toBe("2027-01-01");
  expect(monthWib(d)).toEqual({ yyyy: "2027", mm: "01" });
  expect(dateWib(d)).toBe("1/1/2027");
  expect(ymdWib(new Date("2026-12-31T16:59:59Z"))).toBe("2026-12-31"); // 23:59 WIB
});
