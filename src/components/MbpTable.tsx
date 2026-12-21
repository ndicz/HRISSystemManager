"use client";

import Link from "next/link";
import { formatRp } from "@/lib/payroll";
import { mbpDocValues, penawaranBudgetOf } from "@/lib/mbpValue";
import { SortableTh, useSortableRows } from "@/components/SortableHeader";


export type MbpRow = {
  id: string;
  mbpNo: string;
  clientId: string | null;
  clientNameManual: string | null;
  clientName: string;
  date: Date;
  jobTitle: string | null;
  signerName: string | null;
  withPpn: boolean;
  ppnPercent: number;
  status: string;
  invoiceBjId: string | null;
  items: { id?: string; sourceRequestId?: string | null; desc: string; spec?: string | null; unit?: string | null; note?: string | null; otherCost?: number; qty: number; cost: number; price: number }[];
  ongkir?: number; dllPercent?: number; extraCosts?: unknown; discountKind?: string; discountValue?: number; priceAccAt?: Date | null; priceDraftAt?: Date | null; companyKey?: string | null; isDraft?: boolean; reqNo?: string | null;
};

const STATUS_TAG: Record<string, string> = {
  draft: "tag tag-outline",
  terkirim: "tag tag-accent",
  disetujui_klien: "tag tag-accent",
  ditolak_klien: "tag tag-danger",
  dibatalkan: "tag tag-danger",
};
const STATUS_LABEL: Record<string, string> = {
  draft: "Belum dikirim",
  terkirim: "Terkirim",
  disetujui_klien: "Berhasil",
  ditolak_klien: "Gagal",
  dibatalkan: "Dibatalkan",
};

// Overview only — every change (cek & ACC harga, berhasil/gagal, invoice)
// happens on the detail page.
export function MbpTable({ mbps }: { mbps: MbpRow[] }) {
  const rows = mbps.map((m) => ({ m, v: mbpDocValues(m), total: penawaranBudgetOf(m).grand }));
  const { sorted, sortKey, sortDir, toggleSort } = useSortableRows(rows, ({ m, v, total }, k) => {
    switch (k) {
      case "no": return m.mbpNo;
      case "client": return m.clientName;
      case "date": return m.date;
      case "job": return m.jobTitle;
      case "total": return total;
      case "penawaran": return v.penawaran;
      case "nilai": return v.nilaiMbp;
      case "laba": return v.laba;
      case "status": return STATUS_LABEL[m.status];
      default: return null;
    }
  });
  const th = (label: string, key: string) => <SortableTh label={label} sortKey={key} activeKey={sortKey} dir={sortDir} onSort={toggleSort} />;
  if (mbps.length === 0) {
    return <p style={{ fontSize: 13, opacity: 0.6 }}>Belum ada MBP.</p>;
  }

  return (
    <div style={{ overflowX: "auto" }}>
      <table className="table">
        <thead>
          <tr>
            {th("No. Penawaran", "no")}
            {th("Klien", "client")}
            {th("Tanggal", "date")}
            {th("Pekerjaan", "job")}
            {th("Total penawaran", "total")}
            {th("Penawaran", "penawaran")}
            {th("Nilai MBP", "nilai")}
            {th("Laba / Rugi", "laba")}
            {th("Status", "status")}
            <th></th>
          </tr>
        </thead>
        <tbody>
          {sorted.map(({ m, v, total }) => {
            return (
            <tr key={m.id}>
              <td><Link href={`/mbp/${m.id}?from=penawaran`} style={{ fontWeight: 600 }}>{m.mbpNo}</Link></td>
              <td>{m.clientName}</td>
              <td className="text-muted">{m.date.toLocaleDateString("id-ID")}</td>
              <td className="text-muted">{m.jobTitle || "-"}</td>
              <td style={{ fontWeight: 600 }}>{formatRp(total)}</td>
              <td>{formatRp(v.penawaran)}</td>
              <td>{formatRp(v.nilaiMbp)}</td>
              <td style={{ fontWeight: 600, color: m.priceAccAt && v.laba < 0 ? "var(--color-danger)" : undefined }}>
                {/* no laba to speak of until the penawaran prices are ACC'd */}
                {m.priceAccAt ? formatRp(v.laba) : <span className="text-muted">&mdash;</span>}
              </td>
              <td>
                <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
                  <span className={STATUS_TAG[m.status]}>{STATUS_LABEL[m.status]}</span>
                  {!m.priceAccAt && m.status !== "dibatalkan" && <span className="tag tag-outline">{m.priceDraftAt ? "Draft penawaran" : "Belum ACC"}</span>}
                </span>
              </td>
              <td><Link className="btn btn-ghost" href={`/mbp/${m.id}?from=penawaran`}>Detail</Link></td>
            </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
