"use client";

import { dateWib } from "@/lib/dates";
import { useState } from "react";
import Link from "next/link";
import { PageFiller, Pagination, usePagedRows } from "@/components/Pagination";
import { matchesSearch } from "@/lib/search";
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
  invoicePaid?: boolean; invoiceCancelled?: boolean;
  items: { id?: string; sourceRequestId?: string | null; desc: string; spec?: string | null; unit?: string | null; note?: string | null; otherCost?: number; qty: number; cost: number; price: number }[];
  ongkir?: number; dllPercent?: number; extraCosts?: unknown; discountKind?: string; discountValue?: number; negoPrice?: number | null; priceAccAt?: Date | null; priceDraftAt?: Date | null; companyKey?: string | null; isDraft?: boolean; reqNo?: string | null; trxNo?: string | null; requestTrxNos?: (string | null)[];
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

// once the invoice is paid, that is the status that matters
export const mbpStatusOf = (m: Pick<MbpRow, "status" | "invoicePaid" | "invoiceCancelled">) => m.invoicePaid
  ? { label: "Lunas", tag: "tag tag-success" }
  : m.invoiceCancelled ? { label: "Invoice dibatalkan", tag: "tag tag-neutral" }
  : { label: STATUS_LABEL[m.status] ?? m.status, tag: STATUS_TAG[m.status] ?? "tag tag-outline" };

const MBPS_PER_PAGE = 10;

// Overview only — every change (cek & ACC harga, berhasil/gagal, invoice)
// happens on the detail page.
// `costOnly` is the MBP side's list: no selling price, penawaran or laba.
export function MbpTable({ mbps, costOnly = false }: { mbps: MbpRow[]; costOnly?: boolean }) {
  const doc = costOnly ? "MBP" : "penawaran";
  const from = costOnly ? "mbp" : "penawaran";
  const [q, setQ] = useState("");
  const found = mbps.filter((m) => matchesSearch(q, [
    m.mbpNo, m.clientName, m.jobTitle, m.reqNo, m.trxNo, ...(m.requestTrxNos ?? []), dateWib(m.date), mbpStatusOf(m).label, ...m.items.map((i) => i.desc),
  ]));
  const rows = found.map((m) => ({ m, v: mbpDocValues(m), total: penawaranBudgetOf(m).grand }));
  const { sorted, sortKey, sortDir, toggleSort } = useSortableRows(rows, ({ m, v, total }, k) => {
    switch (k) {
      case "trx": return m.trxNo;
      case "no": return m.mbpNo;
      case "client": return m.clientName;
      case "date": return m.date;
      case "job": return m.jobTitle;
      case "total": return total;
      case "penawaran": return v.penawaran;
      case "nilai": return v.nilaiMbp;
      case "laba": return v.laba;
      case "status": return mbpStatusOf(m).label;
      default: return null;
    }
  });
  const { paged, page, setPage, totalItems } = usePagedRows(sorted, MBPS_PER_PAGE);
  const th = (label: string, key: string) => <SortableTh label={label} sortKey={key} activeKey={sortKey} dir={sortDir} onSort={(k) => { toggleSort(k); setPage(1); }} />;
  if (mbps.length === 0) {
    return <p style={{ fontSize: 13, opacity: 0.6 }}>Belum ada MBP.</p>;
  }

  return (
    <>
    <input type="search" className="input" aria-label={`Cari ${doc}`} placeholder={`Cari transaction number, no. ${doc}, klien, barang...`} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} style={{ marginBottom: "var(--space-3)", width: "100%", maxWidth: 380 }} />
    {found.length === 0 ? <p role="status" style={{ fontSize: 14, color: "var(--color-neutral-700)" }}>Tidak ada {doc} yang cocok dengan &ldquo;{q.trim()}&rdquo;.</p> : (
    <div className="table-wrap steady">
      <table className={`table table-full table-steady ${costOnly ? "" : "pen-table"}`}>
        <thead>
          <tr>
            {th("Transaction Number", "trx")}
            {th(costOnly ? "No. MBP" : "No. Penawaran", "no")}
            {th("Klien", "client")}
            {th("Tanggal", "date")}
            {th("Pekerjaan", "job")}
            {!costOnly && th("Total penawaran", "total")}
            {!costOnly && th("Penawaran", "penawaran")}
            {th("Nilai MBP", "nilai")}
            {!costOnly && th("Laba / Rugi", "laba")}
            {th("Status", "status")}
            <th></th>
          </tr>
        </thead>
        <tbody>
          {paged.map(({ m, v, total }) => {
            return (
            <tr key={m.id}>
              <td className="trx-no">{m.trxNo ?? "-"}</td>
              <td><Link href={`/mbp/${m.id}?from=${from}`} style={{ fontWeight: 600 }}>{m.mbpNo}</Link></td>
              <td className="wrap"><div className="clamp" title={m.clientName}>{m.clientName}</div></td>
              <td className="text-muted">{dateWib(m.date)}</td>
              <td className="text-muted wrap"><div className="clamp" title={m.jobTitle ?? undefined}>{m.jobTitle || "-"}</div></td>
              {!costOnly && <td style={{ fontWeight: 600 }}>{formatRp(total)}</td>}
              {!costOnly && <td>{formatRp(v.penawaran)}</td>}
              <td>{formatRp(v.nilaiMbp)}</td>
              {!costOnly && <td style={{ fontWeight: 600, color: m.priceAccAt && v.laba < 0 ? "var(--color-danger)" : undefined }}>
                {/* no laba to speak of until the penawaran prices are ACC'd */}
                {m.priceAccAt ? formatRp(v.laba) : <span className="text-muted">&mdash;</span>}
              </td>}
              <td>
                <span style={{ display: "inline-flex", gap: 4, flexWrap: "wrap" }}>
                  <span className={mbpStatusOf(m).tag}>{mbpStatusOf(m).label}</span>
                  {!m.priceAccAt && m.status !== "dibatalkan" && <span className="tag tag-outline">{m.priceDraftAt ? "Draft penawaran" : "Belum ACC"}</span>}
                </span>
              </td>
              <td><Link className="btn btn-ghost" href={`/mbp/${m.id}?from=${from}`}>Detail</Link></td>
            </tr>
            );
          })}
        </tbody>
      </table>
      <PageFiller shown={paged.length} totalItems={totalItems} pageSize={MBPS_PER_PAGE} />
    </div>
    )}
    <Pagination page={page} totalItems={totalItems} pageSize={MBPS_PER_PAGE} onChange={setPage} />
    </>
  );
}
