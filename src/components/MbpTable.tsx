"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { markMbpWon, rejectMbpByClient, convertMbpToInvoice } from "@/app/(app)/mbp/actions";
import { formatRp } from "@/lib/payroll";
import { mbpTotal } from "@/lib/finance";
import { mbpValues } from "@/lib/mbpValue";
import { BASE_PATH } from "@/lib/basePath";
import { EditMbpDialog } from "@/components/EditMbpDialog";
import { MbpPriceDialog } from "@/components/MbpPriceDialog";
import type { ClientOption } from "@/components/ClientCombobox";
import { formatActionError } from "@/lib/errors";
import { SortableTh, useSortableRows } from "@/components/SortableHeader";

type PendingRequest = { id: string; itemName: string; unit: string; qty: number; cost: number; requesterName: string; reqNo?: string | null; projectTitle?: string | null; note?: string | null };

type MbpRow = {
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
  items: { id?: string; desc: string; spec?: string | null; unit?: string | null; note?: string | null; otherCost?: number; qty: number; cost: number; price: number }[];
  ongkir?: number; dllPercent?: number; extraCosts?: unknown; discountKind?: string; discountValue?: number; reqNo?: string | null;
};

const STATUS_TAG: Record<string, string> = {
  draft: "tag tag-outline",
  terkirim: "tag tag-accent",
  disetujui_klien: "tag tag-accent",
  ditolak_klien: "tag tag-danger",
  dibatalkan: "tag tag-danger",
};
const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  terkirim: "Terkirim",
  disetujui_klien: "Berhasil",
  ditolak_klien: "Gagal",
  dibatalkan: "Dibatalkan",
};

function RowActions({ mbp, clients, siteNames, pendingRequests, onChanged }: { mbp: MbpRow; clients: ClientOption[]; siteNames: string[]; pendingRequests: PendingRequest[]; onChanged?: () => void }) {
  const router = useRouter();
  const [advPending, startAdv] = useTransition();
  const [rejPending, startRej] = useTransition();
  const [convPending, startConv] = useTransition();
  const [error, setError] = useState("");

  // Penawaran steps kept short: print it, then mark it berhasil or gagal;
  // a successful one can then (optionally) become an invoice.
  const open = mbp.status === "draft" || mbp.status === "terkirim";
  const canConvert = mbp.status === "disetujui_klien" && !mbp.invoiceBjId;
  // Matches updateMbp's own guard server-side — once cancelled or already
  // converted to an invoice, the figures are locked.
  const canEdit = mbp.status !== "dibatalkan" && !mbp.invoiceBjId;

  function run(action: () => Promise<void>, start: typeof startAdv, confirmMsg?: string) {
    if (confirmMsg && !window.confirm(confirmMsg)) return;
    setError("");
    start(async () => {
      try {
        await action();
        if (onChanged) onChanged(); else router.refresh();
      } catch (err) {
        setError(formatActionError(err));
      }
    });
  }

  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: "var(--space-2)", flexWrap: "wrap" }}>
      {canEdit ? (
        <EditMbpDialog mbp={mbp} clients={clients} siteNames={siteNames} pendingRequests={pendingRequests} onSuccess={onChanged} />
      ) : (
        <button type="button" className="btn btn-ghost" disabled title={mbp.invoiceBjId ? "Sudah dikonversi jadi invoice, tidak bisa diubah lagi." : "MBP yang dibatalkan tidak bisa diubah."}>
          Edit
        </button>
      )}
      {canEdit && <MbpPriceDialog mbpId={mbp.id} mbpNo={mbp.mbpNo} items={mbp.items} withPpn={mbp.withPpn} ppnPercent={mbp.ppnPercent} onSuccess={onChanged} />}
      <a
        className="btn btn-ghost"
        href={`${BASE_PATH}/print/mbp/${mbp.id}`}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => { if (mbp.items.every((i) => !i.price) && !window.confirm("Harga MBP belum di-ACC — penawaran masih Rp0. Klik \"Cek & ACC harga\" dulu. Tetap cetak?")) e.preventDefault(); }}
      >
        Cetak penawaran
      </a>
      {open && (
        <button type="button" className="btn btn-ghost" disabled={advPending} onClick={() => run(() => markMbpWon(mbp.id), startAdv, `Tandai penawaran "${mbp.mbpNo}" berhasil?`)}>
          Berhasil
        </button>
      )}
      {open && (
        <button type="button" className="btn btn-ghost" disabled={rejPending} onClick={() => run(() => rejectMbpByClient(mbp.id), startRej, `Tandai penawaran "${mbp.mbpNo}" gagal? Request-nya kembali ke daftar MBP.`)}>
          Gagal
        </button>
      )}
      {canConvert && (
        <button type="button" className="btn btn-primary" disabled={convPending} onClick={() => run(() => convertMbpToInvoice(mbp.id), startConv, "Jadikan invoice?")}>
          {convPending ? "Memproses…" : "Jadikan invoice"}
        </button>
      )}
      {mbp.invoiceBjId && <span className="tag tag-accent">Sudah jadi invoice</span>}
      {error && <span style={{ fontSize: 12, color: "var(--color-danger)" }}>{error}</span>}
    </span>
  );
}

export function MbpTable({ mbps, clients, siteNames, pendingRequests, onChanged }: { mbps: MbpRow[]; clients: ClientOption[]; siteNames: string[]; pendingRequests: PendingRequest[]; onChanged?: () => void }) {
  const rows = mbps.map((m) => ({ m, v: mbpValues(m.items), total: mbpTotal(m.items, m.withPpn, m.ppnPercent) }));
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
            {th("No. MBP", "no")}
            {th("Klien", "client")}
            {th("Tanggal", "date")}
            {th("Pekerjaan", "job")}
            {th("Total (+PPN)", "total")}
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
              <td>{m.mbpNo}</td>
              <td>{m.clientName}</td>
              <td className="text-muted">{m.date.toLocaleDateString("id-ID")}</td>
              <td className="text-muted">{m.jobTitle || "-"}</td>
              <td style={{ fontWeight: 600 }}>{formatRp(total)}</td>
              <td>{formatRp(v.penawaran)}</td>
              <td>{formatRp(v.nilaiMbp)}</td>
              <td style={{ color: v.laba < 0 ? "var(--color-danger)" : undefined }}>
                <div style={{ fontWeight: 600 }}>{formatRp(v.laba)}</div>
                <div style={{ fontSize: 11, opacity: 0.7 }}>{v.marginPct.toFixed(1)}%</div>
              </td>
              <td><span className={STATUS_TAG[m.status]}>{STATUS_LABEL[m.status]}</span></td>
              <td><RowActions mbp={m} clients={clients} siteNames={siteNames} pendingRequests={pendingRequests} onChanged={onChanged} /></td>
            </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
