"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { rejectMbpRequests, deleteMbpRequestDraft } from "@/app/(app)/mbp/actions";
import { formatActionError } from "@/lib/errors";
import { BASE_PATH } from "@/lib/basePath";
import { SortableTh, useSortableRows } from "@/components/SortableHeader";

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
  draftKey?: string | null;
};

const STATUS_TAG: Record<string, string> = { draft: "tag tag-outline", menunggu: "tag tag-outline", disetujui: "tag tag-accent", ditolak: "tag tag-danger" };
const STATUS_LABEL: Record<string, string> = { draft: "Draft", menunggu: "Menunggu", disetujui: "Disetujui", ditolak: "Ditolak" };

function DeleteDraftButton({ draftKey, onChanged }: { draftKey: string; onChanged?: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className="btn btn-ghost"
      disabled={pending}
      onClick={() => {
        if (!window.confirm("Hapus draft ini?")) return;
        start(async () => {
          try { await deleteMbpRequestDraft(draftKey); } catch (err) { window.alert(formatActionError(err)); return; }
          if (onChanged) onChanged(); else router.refresh();
        });
      }}
    >
      Hapus
    </button>
  );
}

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
  requests, office, onChanged, renderActions, renderDraft,
}: {
  renderDraft?: (rows: RequestRow[]) => React.ReactNode;
  requests: RequestRow[]; office: boolean; onChanged?: () => void;
  renderActions?: (rows: RequestRow[]) => React.ReactNode;
}) {
  const byKey = new Map<string, RequestRow[]>();
  for (const r of requests) {
    const key = r.reqNo ?? r.draftKey ?? r.id;
    byKey.set(key, [...(byKey.get(key) ?? []), r]);
  }
  const groups = [...byKey.entries()].map(([key, rows]) => {
    // reserved by a draft MBP: still "menunggu" but not free for another MBP
    const waiting = rows.filter((r) => r.status === "menunggu" && !r.mbpId);
    const status = rows.every((r) => r.status === "draft") ? "draft" : rows.some((r) => r.status === "menunggu") ? "menunggu" : rows.every((r) => r.status === "ditolak") ? "ditolak" : "disetujui";
    return { key, rows, waiting, status, first: rows[0] };
  });
  const { sorted, sortKey, sortDir, toggleSort } = useSortableRows(groups, (g, k) => {
    switch (k) {
      case "date": return g.first.createdAt;
      case "reqNo": return g.first.reqNo;
      case "project": return g.first.projectTitle || g.first.siteName;
      case "items": return g.rows.length;
      case "requester": return g.first.requesterName;
      case "status": return STATUS_LABEL[g.status];
      case "note": return g.first.decisionNote;
      default: return null;
    }
  });
  const th = (label: string, key: string) => <SortableTh label={label} sortKey={key} activeKey={sortKey} dir={sortDir} onSort={toggleSort} />;
  return (
    <div style={{ overflowX: "auto" }}>
      <table className="table">
        <thead>
          <tr>
            {th("Tanggal", "date")}
            {th("No. Request", "reqNo")}
            {th("Project", "project")}
            {th("Barang", "items")}
            {office && th("Peminta", "requester")}
            {th("Status", "status")}
            {th("Catatan keputusan", "note")}
            <th></th>
          </tr>
        </thead>
        <tbody>
          {sorted.map(({ key, rows, first, waiting, status }) => {
            const inMbp = rows.some((r) => r.mbpId);
            return (
              <tr key={key}>
                <td className="text-muted">{first.createdAt.toLocaleDateString("id-ID")}</td>
                <td style={{ fontWeight: 600, whiteSpace: "nowrap" }}>{first.reqNo ?? "-"}</td>
                <td>{first.projectTitle || first.siteName || "-"}</td>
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
                  {/* one status only: once pulled into an MBP that says it all */}
                  {office && inMbp
                    ? <span className={status === "menunggu" ? "tag tag-outline" : "tag tag-accent"}>{status === "menunggu" ? "Di draft MBP" : "Sudah di MBP"}</span>
                    : <span className={STATUS_TAG[status]}>{STATUS_LABEL[status]}</span>}
                </td>
                <td>{first.decisionNote || <span className="text-muted">-</span>}</td>
                <td>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "var(--space-2)", whiteSpace: "nowrap" }}>
                    {status === "draft" && first.draftKey ? (
                      <>
                        {renderDraft?.(rows)}
                        <DeleteDraftButton draftKey={first.draftKey} onChanged={onChanged} />
                      </>
                    ) : (
                      <a href={`${BASE_PATH}/print/requisition/${first.id}`} target="_blank" rel="noopener noreferrer" className="btn btn-ghost">Cetak form</a>
                    )}
                    {office && inMbp && (
                      <Link className="btn btn-ghost" href={`/mbp/${rows.find((r) => r.mbpId)?.mbpId}?from=mbp`}>Detail MBP</Link>
                    )}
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
  requests, showDecisions = true, hideCost = false, onChanged, renderActions, renderDraft,
}: {
  requests: RequestRow[]; showDecisions?: boolean; hideCost?: boolean; onChanged?: () => void;
  renderActions?: (rows: RequestRow[]) => React.ReactNode;
  // a draft (only ever its creator's own) — continue it
  renderDraft?: (rows: RequestRow[]) => React.ReactNode;
}) {
  if (requests.length === 0) {
    return <p style={{ fontSize: 13, opacity: 0.6 }}>Belum ada permintaan barang.</p>;
  }
  return <GroupedRequestList requests={requests} office={showDecisions && !hideCost} onChanged={onChanged} renderActions={renderActions} renderDraft={renderDraft} />;
}
