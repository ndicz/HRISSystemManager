import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { auth } from "@/auth";
import { requirePageAccess } from "@/lib/authz";
import { PrintDocument } from "@/components/print/PrintDocument";

// Requisition Form (Approval). `id` is any one request row; the form is every
// row sharing its request number. Cost is never read here — it's a request
// form, not a price document.
export default async function RequisitionPrintPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePageAccess("/print/requisition/");
  const session = await auth();
  const { id } = await params;
  const first = await db.mbpRequest.findUnique({ where: { id } });
  if (!first) notFound();
  // A field employee can only print their own requests.
  if (session?.user?.role === "EMPLOYEE" && first.createdById !== session.user.id) notFound();

  const rows = first.reqNo
    ? await db.mbpRequest.findMany({
        where: { reqNo: first.reqNo, ...(session?.user?.role === "EMPLOYEE" ? { createdById: session.user.id } : {}) },
        select: { id: true, itemName: true, unit: true, qty: true, stockQty: true, note: true },
        orderBy: { createdAt: "asc" },
      })
    : [{ id: first.id, itemName: first.itemName, unit: first.unit, qty: first.qty, stockQty: first.stockQty, note: first.note }];

  const cell = { fontFamily: "system-ui, sans-serif" } as const;

  return (
    <PrintDocument
      title={first.reqNo ?? "Requisition"}
      docTitle="Requisition Form (Approval)"
      meta={
        <table style={{ width: "100%", fontSize: 12, marginTop: 0 }}>
          <tbody>
            <tr>
              <td style={{ width: "16%", border: "none", textAlign: "left" }}>Req Number</td>
              <td style={{ width: "34%", border: "none", textAlign: "left" }}>: <strong>{first.reqNo ?? "-"}</strong></td>
              <td style={{ width: "16%", border: "none", textAlign: "left" }}>Tanggal</td>
              <td style={{ border: "none", textAlign: "left" }}>: {first.createdAt.toLocaleDateString("id-ID")}</td>
            </tr>
            <tr>
              <td style={{ border: "none", textAlign: "left" }}>Project</td>
              <td style={{ border: "none", textAlign: "left" }}>: <strong>{first.projectTitle ?? "-"}</strong></td>
              <td style={{ border: "none", textAlign: "left" }}>Site Project</td>
              <td style={{ border: "none", textAlign: "left" }}>: {first.siteName ?? "-"}</td>
            </tr>
            <tr>
              <td style={{ border: "none", textAlign: "left" }}>To</td>
              <td style={{ border: "none", textAlign: "left" }}>: {first.toDept ?? "Purch WSP"}</td>
              <td style={{ border: "none", textAlign: "left" }}>Division</td>
              <td style={{ border: "none", textAlign: "left" }}>: {first.division ?? "-"}</td>
            </tr>
            <tr>
              <td style={{ border: "none", textAlign: "left" }}>Atas Permintaan</td>
              <td style={{ border: "none", textAlign: "left" }}>: {first.requesterName}</td>
              <td style={{ border: "none", textAlign: "left" }}>Building Name</td>
              <td style={{ border: "none", textAlign: "left" }}>: {first.buildingName ?? "-"}</td>
            </tr>
          </tbody>
        </table>
      }
      signLeftLabel="Requested by"
      signLeftName={first.requesterName}
      signRightLabel="Approved by"
    >
      <table>
        <thead>
          <tr>
            <th style={{ width: 36 }}>No</th>
            <th>Description</th>
            <th>Unit</th>
            <th>Stock</th>
            <th>Request</th>
            <th style={{ textAlign: "left" }}>Remarks</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id}>
              <td style={cell}>{i + 1}</td>
              <td>{r.itemName}</td>
              <td style={cell}>{r.unit}</td>
              <td style={cell}>{r.stockQty || "-"}</td>
              <td style={cell}>{r.qty}</td>
              <td style={{ ...cell, textAlign: "left" }}>{r.note ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </PrintDocument>
  );
}
