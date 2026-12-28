import { dateWib } from "@/lib/dates";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requirePageAccess } from "@/lib/authz";
import { formatRp } from "@/lib/payroll";
import { terbilang } from "@/lib/finance";
import { penawaranBudgetOf, extraCostLabel } from "@/lib/mbpValue";
import { PrintDocument } from "@/components/print/PrintDocument";

export default async function MbpPrintPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePageAccess("/print/mbp/");
  const { id } = await params;
  const mbp = await db.mbp.findUnique({ where: { id }, include: { client: true, items: true } });
  if (!mbp) notFound();

  const clientName = mbp.client?.name ?? mbp.clientNameManual ?? "-";
  const clientAddress = mbp.client?.address || "";
  // Cost is deliberately never read here — this is the client-facing
  // document, only qty/price/total (the marked-up sell price) are shown.
  // Not printable until Marketing has checked and ACC'd the prices.
  if (!mbp.priceAccAt) {
    return (
      <div style={{ fontFamily: "system-ui, sans-serif", maxWidth: 520, margin: "80px auto", padding: 24, textAlign: "center" }}>
        <h1 style={{ fontSize: 20 }}>Penawaran belum bisa dicetak</h1>
        <p>Harga penawaran untuk dokumen ini belum di-ACC. Buka halaman MBP, tab Penawaran, lalu klik &ldquo;Cek &amp; ACC harga&rdquo;.</p>
      </div>
    );
  }
  const b = penawaranBudgetOf(mbp);
  const total = b.grand;
  const right = { textAlign: "right", fontFamily: "system-ui, sans-serif", borderBottom: "none" } as const;

  return (
    <PrintDocument
      // The client-facing document never says "MBP" (internal term) — not in
      // the heading, the browser/PDF title or the details below.
      title={`Penawaran ${mbp.mbpNo} - ${clientName}`}
      docTitle="Penawaran"
      meta={
        <>
          No. Penawaran: <strong>{mbp.mbpNo}</strong>
          {mbp.trxNo && <><br />Transaction Number: {mbp.trxNo}</>}
          <br />
          Kepada: <strong>{clientName}</strong>
          {clientAddress && <><br />{clientAddress}</>}
          {mbp.jobTitle && <><br />Nama Pekerjaan: <strong>{mbp.jobTitle}</strong></>}
          <br />
          Tanggal: {dateWib(mbp.date)}
        </>
      }
      signLeftLabel="Disetujui oleh"
      signLeftName={clientName}
      signRightName={mbp.signerName || undefined}
      approvedNote={mbp.status === "disetujui_klien" ? "Penawaran telah disetujui klien" : undefined}
      company={mbp.companyKey}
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
          {mbp.items.map((it) => (
            <tr key={it.id}>
              <td>{it.desc}</td>
              <td>{it.qty}</td>
              <td>{formatRp(it.price)}</td>
              <td>{formatRp(it.qty * it.price)}</td>
            </tr>
          ))}
          <tr>
            <td colSpan={3} style={right}>Subtotal</td>
            <td>{formatRp(b.total)}</td>
          </tr>
          {b.lines.map((x, j) => (
            <tr key={j}>
              <td colSpan={3} style={right}>{extraCostLabel(x)}</td>
              <td>{formatRp(x.amount)}</td>
            </tr>
          ))}
          {b.discount > 0 && (
            <>
              <tr>
                <td colSpan={3} style={right}>Harga sebelum diskon</td>
                <td>{formatRp(b.beforeDiscount)}</td>
              </tr>
              <tr>
                <td colSpan={3} style={right}>Diskon{mbp.discountKind === "amount" ? "" : ` ${mbp.discountValue}%`}</td>
                <td>-{formatRp(b.discount)}</td>
              </tr>
              <tr>
                <td colSpan={3} style={{ ...right, fontWeight: 600 }}>Harga setelah diskon</td>
                <td style={{ fontWeight: 600 }}>{formatRp(b.afterDiscountOnly)}</td>
              </tr>
            </>
          )}
          {b.nego > 0 && (
            <>
              <tr>
                <td colSpan={3} style={right}>Potongan harga (nego)</td>
                <td>-{formatRp(b.nego)}</td>
              </tr>
              <tr>
                <td colSpan={3} style={{ ...right, fontWeight: 600 }}>Harga setelah nego</td>
                <td style={{ fontWeight: 600 }}>{formatRp(b.afterDiscount)}</td>
              </tr>
            </>
          )}
          {mbp.withPpn && (
            <tr>
              <td colSpan={3} style={right}>PPN {mbp.ppnPercent}%</td>
              <td>{formatRp(b.tax)}</td>
            </tr>
          )}
          <tr className="total">
            <td colSpan={3} style={{ textAlign: "right", fontFamily: "system-ui, sans-serif" }}>Total Penawaran</td>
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
