"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { advanceMbpStatus, rejectMbpByClient, cancelMbp, convertMbpToInvoice } from "@/app/(app)/mbp/actions";
import { formatRp } from "@/lib/payroll";
import { mbpTotal } from "@/lib/finance";
import { mbpValues } from "@/lib/mbpValue";
import { BASE_PATH } from "@/lib/basePath";
import { EditMbpDialog } from "@/components/EditMbpDialog";
import type { ClientOption } from "@/components/ClientCombobox";
import { formatActionError } from "@/lib/errors";

type PendingRequest = { id: string; itemName: string; unit: string; qty: number; cost: number; requesterName: string; reqNo?: string | null; projectTitle?: string | null };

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
  items: { desc: string; spec?: string | null; unit?: string | null; otherCost?: number; qty: number; cost: number; price: number }[];
  ongkir?: number; dllPercent?: number; reqNo?: string | null;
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
  disetujui_klien: "Disetujui Klien",
  ditolak_klien: "Ditolak Klien",
  dibatalkan: "Dibatalkan",
};
const ADVANCE_LABEL: Record<string, string> = { draft: "Kirim ke klien", terkirim: "Tandai disetujui klien" };

function RowActions({ mbp, clients, siteNames, pendingRequests, onChanged }: { mbp: MbpRow; clients: ClientOption[]; siteNames: string[]; pendingRequests: PendingRequest[]; onChanged?: () => void }) {
  const router = useRouter();
  const [advPending, startAdv] = useTransition();
  const [rejPending, startRej] = useTransition();
  const [cancelPending, startCancel] = useTransition();
  const [convPending, startConv] = useTransition();
  const [error, setError] = useState("");

  const canAdvance = mbp.status === "draft" || mbp.status === "terkirim";
  const canReject = mbp.status === "terkirim";
  const canCancel = !mbp.invoiceBjId && (mbp.status === "draft" || mbp.status === "terkirim" || mbp.status === "disetujui_klien");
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
      {canAdvance && (
        <button type="button" className="btn btn-ghost" disabled={advPending} onClick={() => run(() => advanceMbpStatus(mbp.id, mbp.status), startAdv)}>
          {ADVANCE_LABEL[mbp.status]}
        </button>
      )}
      {canReject && (
        <button type="button" className="btn btn-ghost" disabled={rejPending} onClick={() => run(() => rejectMbpByClient(mbp.id), startRej, `Tandai MBP "${mbp.mbpNo}" ditolak klien?`)}>
          Klien menolak
        </button>
      )}
      {canConvert && (
        <button type="button" className="btn btn-primary" disabled={convPending} onClick={() => run(() => convertMbpToInvoice(mbp.id), startConv)}>
          {convPending ? "Memproses…" : "Jadikan Invoice"}
        </button>
      )}
      {mbp.invoiceBjId && <span className="tag tag-accent">Sudah jadi Invoice</span>}
      <a className="btn btn-ghost" href={`${BASE_PATH}/print/mbp-budget/${mbp.id}`} target="_blank" rel="noopener noreferrer">Cetak budget</a>
      <a className="btn btn-ghost" href={`${BASE_PATH}/print/mbp/${mbp.id}`} target="_blank" rel="noopener noreferrer">Cetak penawaran</a>
      {canCancel && (
        <button type="button" className="btn btn-ghost" disabled={cancelPending} onClick={() => run(() => cancelMbp(mbp.id), startCancel, `Batalkan MBP "${mbp.mbpNo}"?`)}>
          Batalkan
        </button>
      )}
      {error && <span style={{ fontSize: 12, color: "var(--color-danger)" }}>{error}</span>}
    </span>
  );
}

export function MbpTable({ mbps, clients, siteNames, pendingRequests, onChanged }: { mbps: MbpRow[]; clients: ClientOption[]; siteNames: string[]; pendingRequests: PendingRequest[]; onChanged?: () => void }) {
  if (mbps.length === 0) {
    return <p style={{ fontSize: 13, opacity: 0.6 }}>Belum ada MBP.</p>;
  }

  return (
    <div style={{ overflowX: "auto" }}>
      <table className="table">
        <thead>
          <tr>
            <th>No. MBP</th>
            <th>Klien</th>
            <th>Tanggal</th>
            <th>Pekerjaan</th>
            <th>Total (+PPN)</th>
            <th>Penawaran</th>
            <th>Nilai MBP</th>
            <th>Laba / Rugi</th>
            <th>Status</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {mbps.map((m) => {
            const v = mbpValues(m.items);
            return (
            <tr key={m.id}>
              <td>{m.mbpNo}</td>
              <td>{m.clientName}</td>
              <td className="text-muted">{m.date.toLocaleDateString("id-ID")}</td>
              <td className="text-muted">{m.jobTitle || "-"}</td>
              <td style={{ fontWeight: 600 }}>{formatRp(mbpTotal(m.items, m.withPpn, m.ppnPercent))}</td>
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
