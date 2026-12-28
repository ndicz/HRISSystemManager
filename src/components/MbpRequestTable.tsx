"use client";

import { dateWib } from "@/lib/dates";
import Link from "next/link";
import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { rejectMbpRequests, deleteMbpRequestDraft } from "@/app/(app)/mbp/actions";
import { formatActionError } from "@/lib/errors";
import { SortableTh, useSortableRows } from "@/components/SortableHeader";
import { matchesSearch } from "@/lib/search";
import { BASE_PATH } from "@/lib/basePath";
import { Linkify } from "@/components/Linkify";
import { PageFiller, Pagination, usePagedRows } from "@/components/Pagination";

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
  trxNo?: string | null;
  clientId?: string | null;
  clientName?: string | null;
  projectTitle?: string | null;
  draftKey?: string | null;
  lastModifiedAt?: Date;
  lastModifiedBy?: string;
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
// MbpForm) is what approves it now. This table only offers Tolak,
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

const REQUESTS_PER_PAGE = 10;

const longDate = (d: Date) => dateWib(d, { day: "numeric", month: "long", year: "numeric" });
const longDateTime = (d: Date) => `${longDate(d)}, ${d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" })}`;

// Read-only look at a request that has already been submitted: everything the
// requester filled in, plus where it is now. No prices, same as the list.
function RequestDetailDialog({ title, rows, statusTag, onClose }: {
  title: string; rows: RequestRow[]; statusTag: React.ReactNode; onClose: () => void;
}) {
  const first = rows[0];
  // items of one request can be decided separately
  const mixed = new Set(rows.map((r) => r.status)).size > 1;
  const notes = [...new Set(rows.map((r) => r.decisionNote).filter(Boolean))];
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog flow-dialog flow-fit" role="dialog" aria-modal="true" aria-labelledby="mbp-req-view-title" style={{ width: "min(760px, 100%)" }} onClick={(e) => e.stopPropagation()}>
        <div className="flow-dialog-head">
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8, minWidth: 0 }}>
            <h2 className="flow-dialog-title" id="mbp-req-view-title">{title}</h2>
            {statusTag}
          </div>
          <button type="button" className="icon-x" aria-label="Tutup" onClick={onClose} autoFocus>&times;</button>
        </div>
        <dl className="req-facts">
          {first.trxNo && <div><dt>Transaction Number</dt><dd>{first.trxNo}</dd></div>}
          <div><dt>Klien</dt><dd>{first.clientName || "-"}</dd></div>
          <div><dt>Project</dt><dd>{first.projectTitle || first.siteName || "Tanpa nama project"}</dd></div>
          <div><dt>Peminta</dt><dd>{first.requesterName}</dd></div>
          <div><dt>Tanggal</dt><dd>{longDate(first.createdAt)}</dd></div>
          {first.lastModifiedAt && (
            <div><dt>Diubah terakhir</dt><dd>{longDateTime(first.lastModifiedAt)}{first.lastModifiedBy ? ` oleh ${first.lastModifiedBy}` : ""}</dd></div>
          )}
        </dl>
        {notes.length > 0 && <p style={{ margin: 0, fontSize: 14 }}><b>Catatan:</b> {notes.join("; ")}</p>}
        <div className="req-view-list" tabIndex={0} role="group" aria-label="Barang yang diminta">
          <table className="table">
            <thead><tr><th>No</th><th>Barang</th><th>Jumlah</th><th>Remarks</th>{mixed && <th>Status</th>}</tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id}>
                  <td>{i + 1}</td><td>{r.itemName}</td><td style={{ whiteSpace: "nowrap" }}>{r.qty} {r.unit}</td><td>{r.note ? <Linkify text={r.note} /> : "-"}</td>
                  {mixed && <td><span className={STATUS_TAG[r.status]}>{STATUS_LABEL[r.status]}</span></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flow-actions">
          <a href={`${BASE_PATH}/print/requisition/${first.id}`} target="_blank" rel="noopener noreferrer" className="btn btn-secondary">Cetak form</a>
          <button type="button" className="btn btn-primary" onClick={onClose}>Tutup</button>
        </div>
      </div>
    </div>
  );
}

// One row per request form (all its items listed together), no prices —
// the real prices are filled in later, in the MBP itself. On the office
// side, each waiting request can be made into an MBP from its own row.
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
  const allGroups = [...byKey.entries()].map(([key, rows]) => {
    // reserved by a draft MBP: still "menunggu" but not free for another MBP
    const waiting = rows.filter((r) => r.status === "menunggu" && !r.mbpId);
    const status = rows.every((r) => r.status === "draft") ? "draft" : rows.some((r) => r.status === "menunggu") ? "menunggu" : rows.every((r) => r.status === "ditolak") ? "ditolak" : "disetujui";
    const inMbp = rows.some((r) => r.mbpId);
    const title = rows[0].reqNo ?? (status === "draft" ? "Draft permintaan" : "Request");
    // one status only: once pulled into an MBP that says it all
    const statusTag = inMbp
      ? <span className={status === "menunggu" ? "tag tag-outline" : "tag tag-accent"}>{status === "menunggu" ? "Di draft MBP" : "Sudah di MBP"}</span>
      : <span className={STATUS_TAG[status]}>{STATUS_LABEL[status]}</span>;
    const statusText = inMbp ? (status === "menunggu" ? "Di draft MBP" : "Sudah di MBP") : STATUS_LABEL[status];
    return { key, rows, waiting, status, first: rows[0], inMbp, title, statusTag, statusText };
  });
  const [q, setQ] = useState("");
  const groups = allGroups.filter((g) => matchesSearch(q, [
    g.title, g.first.trxNo, g.first.clientName, g.first.projectTitle, g.first.siteName, g.first.requesterName, g.statusText, longDate(g.first.createdAt),
    ...g.rows.flatMap((r) => [r.itemName, r.note]),
  ]));
  const openCount = groups.filter((g) => g.waiting.length > 0 || g.status === "draft").length;
  const [filter, setFilter] = useState<"open" | "all">(office && openCount > 0 ? "open" : "all");
  const shown = filter === "open" ? groups.filter((g) => g.waiting.length > 0 || g.status === "draft") : groups;
  const { sorted, sortKey, sortDir, toggleSort } = useSortableRows(shown, (g, k) => {
    switch (k) {
      case "trx": return g.first.trxNo;
      case "no": return g.title;
      case "date": return g.first.createdAt;
      case "client": return g.first.clientName;
      case "project": return g.first.projectTitle || g.first.siteName;
      case "who": return g.first.requesterName;
      case "items": return g.rows.length;
      case "status": return g.statusText;
      default: return null;
    }
  });
  const { paged, page, setPage, totalItems } = usePagedRows(sorted, REQUESTS_PER_PAGE);
  const th = (label: string, key: string, className?: string) => (
    <SortableTh label={label} sortKey={key} activeKey={sortKey} dir={sortDir} className={className} onSort={(k) => { toggleSort(k); setPage(1); }} />
  );
  const pickFilter = (f: "open" | "all") => { setFilter(f); setPage(1); };
  const [viewKey, setViewKey] = useState<string | null>(null);
  const viewed = allGroups.find((g) => g.key === viewKey);
  const closeView = useCallback(() => setViewKey(null), []);

  return (
    <div>
      <input type="search" className="input" aria-label="Cari request" placeholder={office ? "Cari transaction number, no. request, klien, barang..." : "Cari transaction number, no. request, barang..."} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} style={{ display: "block", marginBottom: "var(--space-3)", width: "100%", maxWidth: 380 }} />
      {office && (
        <div className="seg" role="radiogroup" aria-label="Tampilkan request" style={{ width: "fit-content", maxWidth: "100%", marginBottom: "var(--space-3)" }}>
          <label className="seg-opt"><input type="radio" checked={filter === "open"} onChange={() => pickFilter("open")} /> Belum dipakai ({openCount})</label>
          <label className="seg-opt"><input type="radio" checked={filter === "all"} onChange={() => pickFilter("all")} /> Semua ({groups.length})</label>
        </div>
      )}
      {shown.length === 0 && q.trim() && (
        <p role="status" style={{ fontSize: 14, color: "var(--color-neutral-700)" }}>
          {groups.length > 0
            ? <>Tidak ada di &ldquo;Belum dipakai&rdquo;, tapi ada {groups.length} request yang cocok di Semua. <button type="button" className="btn btn-ghost" onClick={() => pickFilter("all")}>Lihat semua</button></>
            : <>Tidak ada request yang cocok dengan &ldquo;{q.trim()}&rdquo;.</>}
        </p>
      )}
      {shown.length === 0 && !q.trim() && <p style={{ fontSize: 14, color: "var(--color-neutral-700)" }}>Semua request sudah dipakai di MBP atau ditolak. Lihat semuanya lewat pilihan Semua.</p>}
      {shown.length > 0 && (
        <div className="table-wrap steady steady-req">
        <table className="table table-full table-steady req-table">
          <thead>
            <tr>
              {th("Transaction Number", "trx", "r-trx")}{th("No. request", "no")}{th("Tanggal", "date", "r-date")}{th("Klien", "client", "r-client")}{th("Project", "project")}
              {office && th("Peminta", "who", "r-who")}
              {th("Barang", "items")}{th("Status", "status", "r-status")}<th className="col-actions" aria-label="Aksi" />
            </tr>
          </thead>
          <tbody>
            {paged.map(({ key, rows, first, waiting, status, inMbp, title, statusTag }) => {
              const items = rows.map((r) => `${r.itemName} (${r.qty} ${r.unit})`).join(", ");
              return (
                <tr key={key}>
                  <td className="trx-no r-trx">{first.trxNo ?? "-"}</td>
                  <td className="r-no">{first.trxNo && <div className="trx-no r-trx-inline">{first.trxNo}</div>}{status === "draft" ? title : <button type="button" className="r-open" onClick={() => setViewKey(key)}>{title}</button>}<div className="r-status-inline">{statusTag}</div></td>
                  <td className="r-date">{dateWib(first.createdAt, { day: "numeric", month: "short", year: "numeric" })}</td>
                  <td className="r-client"><div className="clamp" title={first.clientName ?? undefined}>{first.clientName || "-"}</div></td>
                  <td className="r-project"><div className="clamp" title={first.projectTitle ?? undefined}>{first.clientName && <div className="r-client-inline">{first.clientName}</div>}{first.projectTitle || first.siteName || "Tanpa nama project"}</div></td>
                  {office && <td className="r-who"><div className="clamp" title={first.requesterName}>{first.requesterName}</div></td>}
                  <td className="r-items">
                    {/* the full list and notes are in Lihat */}
                    <div className="clamp" title={items}>{first.decisionNote ? `Catatan: ${first.decisionNote}. ` : ""}{rows.length} barang: {items}</div>
                  </td>
                  <td className="r-status">
                    {statusTag}
                  </td>
                  <td className="col-actions r-actions">
                    <div className="req-actions">
                      {status === "draft" && first.draftKey ? (
                        <>
                          {renderDraft?.(rows)}
                          <DeleteDraftButton draftKey={first.draftKey} onChanged={onChanged} />
                        </>
                      ) : (
                        <button type="button" className="btn btn-ghost" onClick={() => setViewKey(key)}>Lihat</button>
                      )}
                      {office && inMbp && (
                        <Link className="btn btn-ghost" href={`/mbp/${rows.find((r) => r.mbpId)?.mbpId}?from=mbp`}>{status === "menunggu" ? "Buka draft MBP" : "Detail MBP"}</Link>
                      )}
                      {office && waiting.length > 0 && renderActions?.(waiting)}
                      {office && waiting.length > 0 && <RejectButton ids={waiting.map((r) => r.id)} onChanged={onChanged} />}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <PageFiller shown={paged.length} totalItems={totalItems} pageSize={REQUESTS_PER_PAGE} />
        </div>
      )}
      {viewed && <RequestDetailDialog title={viewed.title} rows={viewed.rows} statusTag={viewed.statusTag} onClose={closeView} />}
      <Pagination page={page} totalItems={totalItems} pageSize={REQUESTS_PER_PAGE} onChange={setPage} />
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
    return <p style={{ fontSize: 14, color: "var(--color-neutral-700)" }}>Belum ada permintaan barang. Permintaan yang diajukan peminta akan muncul di sini.</p>;
  }
  return <GroupedRequestList requests={requests} office={showDecisions && !hideCost} onChanged={onChanged} renderActions={renderActions} renderDraft={renderDraft} />;
}
