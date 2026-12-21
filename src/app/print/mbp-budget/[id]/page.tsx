import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requirePageAccess } from "@/lib/authz";
import { formatRp } from "@/lib/payroll";
import { mbpBudget, parseExtraCosts, extraCostLabel, discountOf } from "@/lib/mbpValue";
import { PrintDocument } from "@/components/print/PrintDocument";

// Material / Spare Part Budgeting Plan (FFM-32-22) — the internal budget
// sheet with the real (harga asli) prices. Internal only; never goes to the
// client, so it carries no harga jual either.
export default async function MbpBudgetPrintPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePageAccess("/print/mbp-budget/");
  const { id } = await params;
  const mbp = await db.mbp.findUnique({ where: { id }, include: { client: true, items: { orderBy: { id: "asc" } } } });
  if (!mbp) notFound();

  const clientName = mbp.client?.name ?? mbp.clientNameManual ?? "-";
  const b = mbpBudget(mbp.items, mbp.ongkir, mbp.dllPercent, parseExtraCosts(mbp.extraCosts), mbp.withPpn ? mbp.ppnPercent : 0, discountOf(mbp.discountKind, mbp.discountValue));
  const num = { textAlign: "right" } as const;
  const hasOther = mbp.items.some((i) => i.otherCost > 0);

  return (
    <PrintDocument
      title={`Budgeting Plan - ${mbp.mbpNo}`}
      docTitle="Material / Spare Part Budgeting Plan"
      meta={
        <table style={{ width: "100%", fontSize: 12, marginTop: 0 }}>
          <tbody>
            <tr>
              <td style={{ width: "16%", border: "none", textAlign: "left" }}>ID</td>
              <td style={{ width: "34%", border: "none", textAlign: "left" }}>: <strong>{mbp.mbpNo}</strong></td>
              <td style={{ width: "16%", border: "none", textAlign: "left" }}>Tanggal</td>
              <td style={{ border: "none", textAlign: "left" }}>: {mbp.date.toLocaleDateString("id-ID")}</td>
            </tr>
            <tr>
              <td style={{ border: "none", textAlign: "left" }}>Req</td>
              <td style={{ border: "none", textAlign: "left" }}>: {mbp.reqNo ?? "-"}</td>
              <td style={{ border: "none", textAlign: "left" }}>Klien</td>
              <td style={{ border: "none", textAlign: "left" }}>: {clientName}</td>
            </tr>
            <tr>
              <td style={{ border: "none", textAlign: "left" }}>Project Name</td>
              <td colSpan={3} style={{ border: "none", textAlign: "left" }}>: <strong>{mbp.jobTitle ?? "-"}</strong></td>
            </tr>
          </tbody>
        </table>
      }
      signLeftLabel="Admin Purchasing & Payment"
      signLeftName=""
      signMidLabel="Knowledge by Operational Staff"
      signRightLabel="Approval"
      signRightName={`Tanggal: ${mbp.date.toLocaleDateString("id-ID")}`}
    >
      <table>
        <thead>
          <tr>
            <th style={{ width: 30 }}>No</th>
            <th style={{ textAlign: "left" }}>Item</th>
            <th style={{ textAlign: "left" }}>Spesifikasi</th>
            <th>Satuan</th>
            <th>Volume</th>
            <th>Harga Satuan</th>
            {hasOther && <th>Biaya Lain-lain</th>}
            <th>Jumlah</th>
            <th style={{ textAlign: "left" }}>Remarks</th>
          </tr>
        </thead>
        <tbody>
          {mbp.items.map((it, i) => (
            <tr key={it.id}>
              <td style={{ textAlign: "center" }}>{i + 1}</td>
              <td>{it.desc}</td>
              <td>{it.spec ?? ""}</td>
              <td style={{ textAlign: "center" }}>{it.unit ?? ""}</td>
              <td style={{ textAlign: "center" }}>{it.qty}</td>
              <td style={num}>{formatRp(it.cost)}</td>
              {hasOther && <td style={num}>{it.otherCost > 0 ? formatRp(it.otherCost) : "-"}</td>}
              <td style={num}>{formatRp(it.qty * it.cost + it.otherCost)}</td>
              <td>{it.note ?? ""}</td>
            </tr>
          ))}
          <tr>
            <td colSpan={hasOther ? 7 : 6} style={{ ...num, fontWeight: 600 }}>Total</td>
            <td style={{ ...num, fontWeight: 600 }}>{formatRp(b.total)}</td><td />
          </tr>
          {b.lines.map((x, j) => (
            <tr key={j}>
              <td colSpan={hasOther ? 7 : 6} style={num}>{extraCostLabel(x).toUpperCase()}</td>
              <td style={num}>{formatRp(x.amount)}</td><td />
            </tr>
          ))}
          {mbp.withPpn && (
            <tr>
              <td colSpan={hasOther ? 7 : 6} style={num}>PAJAK {mbp.ppnPercent}%</td>
              <td style={num}>{formatRp(b.tax)}</td><td />
            </tr>
          )}
          {b.discount > 0 && (
            <tr>
              <td colSpan={hasOther ? 7 : 6} style={num}>DISKON{mbp.discountKind === "amount" ? "" : ` ${mbp.discountValue}%`}</td>
              <td style={num}>-{formatRp(b.discount)}</td><td />
            </tr>
          )}
          <tr>
            <td colSpan={hasOther ? 7 : 6} style={{ ...num, fontWeight: 700 }}>Grand Total</td>
            <td style={{ ...num, fontWeight: 700 }}>{formatRp(b.grand)}</td><td />
          </tr>
        </tbody>
      </table>
    </PrintDocument>
  );
}
