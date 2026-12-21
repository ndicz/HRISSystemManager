"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { rejectMbpRequests, deleteMbpRequestDraft } from "@/app/(app)/mbp/actions";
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

// One card per request form (all its items listed together), no prices —
// the real prices are filled in later, in the MBP itself. On the office
// side, waiting requests can be ticked and pulled into one MBP together.
function GroupedRequestList({
  requests, office, onChanged, renderActions, renderDraft, renderBulk,
}: {
  renderDraft?: (rows: RequestRow[]) => React.ReactNode;
  requests: RequestRow[]; office: boolean; onChanged?: () => void;
  renderActions?: (rows: RequestRow[]) => React.ReactNode;
  renderBulk?: (rows: RequestRow[]) => React.ReactNode;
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
    return { key, rows, waiting, status, first: rows[0], inMbp: rows.some((r) => r.mbpId) };
  });
  const openCount = groups.filter((g) => g.waiting.length > 0 || g.status === "draft").length;
  const [filter, setFilter] = useState<"open" | "all">(office && openCount > 0 ? "open" : "all");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const shown = filter === "open" ? groups.filter((g) => g.waiting.length > 0 || g.status === "draft") : groups;
  const selectable = office && !!renderBulk;
  const pickedGroups = groups.filter((g) => picked.has(g.key) && g.waiting.length > 0);
  const pickedRows = pickedGroups.flatMap((g) => g.waiting);
  const toggle = (key: string) => setPicked((p) => { const n = new Set(p); if (n.has(key)) n.delete(key); else n.add(key); return n; });

  return (
    <div>
      {office && (
        <div className="seg" role="radiogroup" aria-label="Tampilkan request" style={{ width: "fit-content", maxWidth: "100%", marginBottom: "var(--space-3)" }}>
          <label className="seg-opt"><input type="radio" checked={filter === "open"} onChange={() => setFilter("open")} /> Belum dipakai ({openCount})</label>
          <label className="seg-opt"><input type="radio" checked={filter === "all"} onChange={() => setFilter("all")} /> Semua ({groups.length})</label>
        </div>
      )}
      {shown.length === 0 && <p style={{ fontSize: 14, color: "var(--color-neutral-700)" }}>Semua request sudah dipakai di MBP atau ditolak. Lihat semuanya lewat pilihan Semua.</p>}
      <ul className="req-list" style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {shown.map(({ key, rows, first, waiting, status, inMbp }) => {
          const canPick = selectable && waiting.length > 0;
          const isPicked = canPick && picked.has(key);
          const done = waiting.length === 0 && status !== "draft";
          const items = rows.map((r) => `${r.itemName} ${r.qty} ${r.unit}`).join(", ");
          const title = first.reqNo ?? (status === "draft" ? "Draft permintaan" : "Request");
          return (
            <li key={key} className="req-card" data-selected={isPicked ? "" : undefined} data-done={done ? "" : undefined}>
              {canPick && <input type="checkbox" checked={isPicked} onChange={() => toggle(key)} aria-label={`Pilih ${title} untuk dibuat MBP`} />}
              <div className="req-card-body">
                <div className="req-card-top">
                  <span className="req-card-no">{title}</span>
                  {/* one status only: once pulled into an MBP that says it all */}
                  {inMbp
                    ? <span className={status === "menunggu" ? "tag tag-outline" : "tag tag-accent"}>{status === "menunggu" ? "Di draft MBP" : "Sudah di MBP"}</span>
                    : <span className={STATUS_TAG[status]}>{STATUS_LABEL[status]}</span>}
                </div>
                <div className="req-card-meta">
                  {first.projectTitle || first.siteName || "Tanpa nama project"}
                  {office ? `, diminta ${first.requesterName}` : ""}
                  <span style={{ color: "var(--color-neutral-700)" }}>, {first.createdAt.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })}</span>
                </div>
                <details className="req-card-items">
                  <summary style={{ cursor: "pointer" }}>{rows.length} barang: {items.length > 80 ? `${items.slice(0, 80)}…` : items}</summary>
                  <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                    {rows.map((r) => <li key={r.id}>{r.itemName}, {r.qty} {r.unit}{r.note ? ` (${r.note})` : ""}</li>)}
                  </ul>
                </details>
                {first.decisionNote && <div style={{ fontSize: 13 }}>Catatan: {first.decisionNote}</div>}
                <div className="req-card-actions">
                  {status === "draft" && first.draftKey ? (
                    <>
                      {renderDraft?.(rows)}
                      <DeleteDraftButton draftKey={first.draftKey} onChanged={onChanged} />
                    </>
                  ) : (
                    <a href={`${BASE_PATH}/print/requisition/${first.id}`} target="_blank" rel="noopener noreferrer" className="btn btn-ghost">Cetak form</a>
                  )}
                  {office && inMbp && (
                    <Link className="btn btn-ghost" href={`/mbp/${rows.find((r) => r.mbpId)?.mbpId}?from=mbp`}>{status === "menunggu" ? "Buka draft MBP" : "Detail MBP"}</Link>
                  )}
                  {office && waiting.length > 0 && !isPicked && renderActions?.(waiting)}
                  {office && waiting.length > 0 && <RejectButton ids={waiting.map((r) => r.id)} onChanged={onChanged} />}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {selectable && pickedRows.length > 0 && (
        <div className="req-bar" role="region" aria-label="Request dipilih">
          <span style={{ fontSize: 15 }}><b>{pickedGroups.length} request</b> dengan {pickedRows.length} barang dipilih</span>
          <span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="btn btn-secondary" onClick={() => setPicked(new Set())}>Batal pilih</button>
            <span key={pickedRows.map((r) => r.id).join(",")}>{renderBulk?.(pickedRows)}</span>
          </span>
        </div>
      )}
    </div>
  );
}

export function MbpRequestTable({
  requests, showDecisions = true, hideCost = false, onChanged, renderActions, renderDraft, renderBulk,
}: {
  requests: RequestRow[]; showDecisions?: boolean; hideCost?: boolean; onChanged?: () => void;
  renderActions?: (rows: RequestRow[]) => React.ReactNode;
  // a draft (only ever its creator's own) — continue it
  renderDraft?: (rows: RequestRow[]) => React.ReactNode;
  // the ticked requests — pull them into one MBP
  renderBulk?: (rows: RequestRow[]) => React.ReactNode;
}) {
  if (requests.length === 0) {
    return <p style={{ fontSize: 14, color: "var(--color-neutral-700)" }}>Belum ada permintaan barang. Permintaan yang diajukan peminta akan muncul di sini.</p>;
  }
  return <GroupedRequestList requests={requests} office={showDecisions && !hideCost} onChanged={onChanged} renderActions={renderActions} renderDraft={renderDraft} renderBulk={renderBulk} />;
}
