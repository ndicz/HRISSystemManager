"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { rejectMbpRequests } from "@/app/(app)/mbp/actions";
import { formatActionError } from "@/lib/errors";
import { BASE_PATH } from "@/lib/basePath";

type RequestRow = {
  id: string;
  itemName: string;
  unit: string;
  qty: number;
  cost: number;
  requesterName: string;
  siteName: string | null;
  note: string | null;
  status: string;
  decisionNote: string | null;
  mbpId: string | null;
  createdAt: Date;
  reqNo?: string | null;
  projectTitle?: string | null;
};

const STATUS_TAG: Record<string, string> = { menunggu: "tag tag-outline", disetujui: "tag tag-accent", ditolak: "tag tag-danger" };
const STATUS_LABEL: Record<string, string> = { menunggu: "Menunggu", disetujui: "Disetujui", ditolak: "Ditolak" };

// ACC no longer happens here — pulling a request into an MBP (see
// CreateMbpDialog) is what approves it now. This table only offers Tolak,
// for requests that should never become an MBP at all (duplicate, wrong
// item, etc.).
function RejectButton({ ids, onChanged }: { ids: string[]; onChanged?: () => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [drafting, setDrafting] = useState(false);
  const [reason, setReason] = useState("");

  function confirm() {
    setError("");
    startTransition(async () => {
      try {
        await rejectMbpRequests(ids, reason);
        setDrafting(false);
        setReason("");
        if (onChanged) onChanged(); else router.refresh();
      } catch (err) {
        setError(formatActionError(err));
      }
    });
  }

  if (drafting) {
    return (
      <div style={{ display: "grid", gap: 4, minWidth: 200 }}>
        <textarea
          className="input"
          rows={2}
          style={{ fontSize: 12, minHeight: "auto" }}
          placeholder="Alasan penolakan (opsional)"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          autoFocus
        />
        <span style={{ display: "flex", gap: 6 }}>
          <button type="button" className="btn btn-primary" disabled={pending} onClick={confirm} style={{ padding: "4px 10px", fontSize: 12 }}>
            {pending ? "…" : "Konfirmasi Tolak"}
          </button>
          <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => { setDrafting(false); setReason(""); }} style={{ padding: "4px 10px", fontSize: 12 }}>
            Batal
          </button>
        </span>
        {error && <span style={{ fontSize: 12, color: "var(--color-danger)" }}>{error}</span>}
      </div>
    );
  }

  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: "var(--space-2)" }}>
      <button type="button" className="btn btn-ghost" onClick={() => setDrafting(true)}>Tolak</button>
      {error && <span style={{ fontSize: 12, color: "var(--color-danger)" }}>{error}</span>}
    </span>
  );
}

// One line per request form (all its items listed together), no prices —
// the real prices are filled in later, in the MBP itself.
function GroupedRequestList({
  requests, office, onChanged, renderActions,
}: {
  requests: RequestRow[]; office: boolean; onChanged?: () => void;
  renderActions?: (rows: RequestRow[]) => React.ReactNode;
}) {
  const groups = new Map<string, RequestRow[]>();
  for (const r of requests) {
    const key = r.reqNo ?? r.id;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return (
    <div style={{ overflowX: "auto" }}>
      <table className="table">
        <thead>
          <tr>
            <th>Tanggal</th>
            <th>No. Request / Project</th>
            <th>Barang</th>
            {office && <th>Peminta</th>}
            <th>Status</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {[...groups.entries()].map(([key, rows]) => {
            const first = rows[0];
            const waiting = rows.filter((r) => r.status === "menunggu");
            const status = waiting.length > 0 ? "menunggu" : rows.every((r) => r.status === "ditolak") ? "ditolak" : "disetujui";
            const inMbp = rows.some((r) => r.mbpId);
            return (
              <tr key={key}>
                <td className="text-muted">{first.createdAt.toLocaleDateString("id-ID")}</td>
                <td>
                  <div style={{ fontWeight: 600, fontSize: 12 }}>{first.reqNo ?? "-"}</div>
                  {(first.projectTitle || first.siteName) && <div style={{ fontSize: 12 }}>{first.projectTitle || first.siteName}</div>}
                </td>
                <td>
                  <details>
                    <summary style={{ cursor: "pointer", fontSize: 13 }}>{rows.length} barang</summary>
                    {rows.map((r) => (
                      <div key={r.id} style={{ fontSize: 12 }}>{r.itemName} &mdash; {r.qty} {r.unit}{r.note ? <span className="text-muted"> ({r.note})</span> : null}</div>
                    ))}
                  </details>
                </td>
                {office && <td>{first.requesterName}</td>}
                <td>
                  <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
                    <span className={STATUS_TAG[status]}>{STATUS_LABEL[status]}</span>
                    {office && inMbp && <span className="tag tag-outline">Sudah di MBP</span>}
                  </span>
                  {first.decisionNote && <div style={{ fontSize: 11, opacity: 0.6 }}>&ldquo;{first.decisionNote}&rdquo;</div>}
                </td>
                <td>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "var(--space-2)", whiteSpace: "nowrap" }}>
                    <a href={`${BASE_PATH}/print/requisition/${first.id}`} target="_blank" rel="noopener noreferrer" className="btn btn-ghost">Cetak form</a>
                    {office && waiting.length > 0 && renderActions?.(waiting)}
                    {office && waiting.length > 0 && <RejectButton ids={waiting.map((r) => r.id)} onChanged={onChanged} />}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function MbpRequestTable({
  requests, showDecisions = true, hideCost = false, onChanged, renderActions,
}: {
  requests: RequestRow[]; showDecisions?: boolean; hideCost?: boolean; onChanged?: () => void;
  renderActions?: (rows: RequestRow[]) => React.ReactNode;
}) {
  if (requests.length === 0) {
    return <p style={{ fontSize: 13, opacity: 0.6 }}>Belum ada permintaan barang.</p>;
  }
  return <GroupedRequestList requests={requests} office={showDecisions && !hideCost} onChanged={onChanged} renderActions={renderActions} />;
}
