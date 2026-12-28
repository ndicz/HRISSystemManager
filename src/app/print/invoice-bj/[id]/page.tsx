import { dateWib } from "@/lib/dates";
import { Fragment } from "react";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requirePageAccess } from "@/lib/authz";
import { formatRp } from "@/lib/payroll";
import { terbilang, invoiceBjSubtotal, invoiceBjDiscountValue } from "@/lib/finance";
import { PrintDocument } from "@/components/print/PrintDocument";

export default async function InvoiceBjPrintPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePageAccess("/print/invoice-bj/");
  const { id } = await params;
  const inv = await db.invoiceBj.findUnique({ where: { id }, include: { client: true, items: true } });
  if (!inv) notFound();

  const subtotal = invoiceBjSubtotal(inv.items);
  const discountValue = invoiceBjDiscountValue(inv.items, inv.discountPercent);
  const afterDiscount = subtotal - discountValue;
  const ppn = inv.withPpn ? Math.round(afterDiscount * (inv.ppnPercent / 100)) : 0;
  const total = afterDiscount + ppn;
  // Like the penawaran: the goods as rows, then diskon and nego (the negative
  // lines) as summary rows, each followed by the price after it.
  const goods = inv.items.filter((it) => it.price >= 0);
  const cuts = inv.items.filter((it) => it.price < 0);
  const goodsTotal = invoiceBjSubtotal(goods);
  let running = goodsTotal;
  const steps = cuts.map((it) => {
    running += it.qty * it.price;
    return { id: it.id, label: it.desc, amount: it.qty * it.price, after: running, afterLabel: /nego/i.test(it.desc) ? "Harga setelah nego" : "Harga setelah diskon" };
  });
  const right = { textAlign: "right" as const, fontFamily: "system-ui, sans-serif", borderBottom: "none" };

  return (
    <PrintDocument
      title={inv.invoiceNo}
      docTitle="Invoice Penagihan"
      meta={
        <>
          Ditagihkan kepada: <strong>{inv.client.name}</strong>
          <br />
          {inv.client.address && <>{inv.client.address}<br /></>}
          No. Invoice: <strong>{inv.invoiceNo}</strong>
          {inv.trxNo && <><br />Transaction Number: {inv.trxNo}</>}
          {inv.jobTitle && <><br />Nama Pekerjaan: <strong>{inv.jobTitle}</strong></>}
          <br />
          Tanggal: {dateWib(inv.date)} &middot; Jatuh tempo: {dateWib(inv.dueDate)}
        </>
      }
      signLeftLabel="Diterima oleh"
      signLeftName={inv.client.name}
      signRightName={inv.signerName || undefined}
    >
      <table>
        <thead>
          <tr>
            <th>Item</th>
            <th>Qty</th>
            <th>Harga satuan</th>
            <th>Subtotal</th>
          </tr>
        </thead>
        <tbody>
          {goods.map((it) => (
            <tr key={it.id}>
              <td>{it.desc}</td>
              <td>{it.qty}</td>
              <td>{formatRp(it.price)}</td>
              <td>{formatRp(it.qty * it.price)}</td>
            </tr>
          ))}
          <tr>
            <td colSpan={3} style={right}>Subtotal</td>
            <td>{formatRp(goodsTotal)}</td>
          </tr>
          {steps.map((st) => (
            <Fragment key={st.id}>
              <tr>
                <td colSpan={3} style={right}>{st.label}</td>
                <td>-{formatRp(-st.amount)}</td>
              </tr>
              <tr>
                <td colSpan={3} style={{ ...right, fontWeight: 600 }}>{st.afterLabel}</td>
                <td style={{ fontWeight: 600 }}>{formatRp(st.after)}</td>
              </tr>
            </Fragment>
          ))}
          {inv.discountPercent > 0 && (
            <>
              <tr>
                <td colSpan={3} style={right}>
                  Diskon {inv.discountPercent}%{inv.discountDesc ? ` (${inv.discountDesc})` : ""}
                </td>
                <td>-{formatRp(discountValue)}</td>
              </tr>
              <tr>
                <td colSpan={3} style={{ ...right, fontWeight: 600 }}>Harga setelah diskon</td>
                <td style={{ fontWeight: 600 }}>{formatRp(afterDiscount)}</td>
              </tr>
            </>
          )}
          {inv.withPpn && (
            <tr>
              <td colSpan={3} style={{ textAlign: "right", fontFamily: "system-ui, sans-serif", borderBottom: "none" }}>PPN {inv.ppnPercent}%</td>
              <td>{formatRp(ppn)}</td>
            </tr>
          )}
          <tr className="total">
            <td colSpan={3} style={{ textAlign: "right", fontFamily: "system-ui, sans-serif" }}>Total Tagihan</td>
            <td>{formatRp(total)}</td>
          </tr>
        </tbody>
      </table>
      <p style={{ fontFamily: "system-ui, sans-serif", fontSize: 11.5, fontStyle: "italic", marginTop: 10 }}>
        Terbilang: {terbilang(total)}
      </p>
    </PrintDocument>
  );
}
