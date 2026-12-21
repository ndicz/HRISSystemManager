"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { formatRp } from "@/lib/payroll";
import { BASE_PATH } from "@/lib/basePath";
import { MBP_STATUS_NOT_COUNTED, mbpDocValues, penawaranBudgetOf } from "@/lib/mbpValue";
import { fetchMbpRequests, fetchMbps, deleteMbpDraft } from "@/app/(app)/mbp/actions";
import { formatActionError } from "@/lib/errors";
import { MbpRequestForm, draftOf } from "@/components/MbpRequestForm";
import { MbpRequestTable } from "@/components/MbpRequestTable";
import { CreateMbpDialog } from "@/components/CreateMbpDialog";
import { MbpTable } from "@/components/MbpTable";
import type { EmployeeOption } from "@/components/EmployeeCombobox";
import type { ClientOption } from "@/components/ClientCombobox";

type RequestRow = {
  id: string; itemName: string; unit: string; qty: number; cost: number;
  requesterName: string; siteName: string | null; note: string | null;
  status: string; decisionNote: string | null; mbpId: string | null; createdAt: Date;
  reqNo?: string | null; projectTitle?: string | null;
};
type MbpRow = {
  id: string; mbpNo: string; clientId: string | null; clientNameManual: string | null; clientName: string;
  date: Date; jobTitle: string | null; signerName: string | null; withPpn: boolean; ppnPercent: number;
  status: string; invoiceBjId: string | null; items: { id?: string; sourceRequestId?: string | null; desc: string; spec?: string | null; unit?: string | null; note?: string | null; otherCost?: number; qty: number; cost: number; price: number }[];
  ongkir?: number; dllPercent?: number; extraCosts?: unknown; discountKind?: string; discountValue?: number; priceAccAt?: Date | null; priceDraftAt?: Date | null; companyKey?: string | null; isDraft?: boolean; reqNo?: string | null;
};
type ItemOption = { id: string; name: string; unit: string; price: number };

const TABS = ["permintaan", "mbp"] as const;
type Tab = (typeof TABS)[number];
const TAB_LABEL: Record<Tab, string> = { permintaan: "MBP", mbp: "Penawaran" };

export function MbpPageTabs({
  requests: initialRequests, mbps: initialMbps, items, employees, siteNames, clients,
}: {
  requests: RequestRow[]; mbps: MbpRow[]; items: ItemOption[];
  employees: EmployeeOption[]; siteNames: string[]; clients: ClientOption[];
}) {
  // ?tab=penawaran opens straight on that tab (the detail page's back button)
  const searchParams = useSearchParams();
  const [tab, setTab] = useState<Tab>(searchParams.get("tab") === "penawaran" ? "mbp" : "permintaan");
  // Held in local state and refetched directly after each mutation — more
  // reliable than depending on the page-level refresh a Server Action
  // normally triggers, which doesn't reach this already-mounted tree (same
  // fetch-and-setState pattern as fetchSalaryComponents elsewhere in the app).
  const [requests, setRequests] = useState(initialRequests);
  const [mbps, setMbps] = useState(initialMbps);

  // Creating an Mbp can also consume approved MbpRequest rows (sets their
  // mbpId), so a change on either side refreshes both lists together —
  // simpler and always-correct versus tracking which mutation touched what.
  async function refreshAll() {
    try {
      const [freshRequests, freshMbps] = await Promise.all([fetchMbpRequests(), fetchMbps()]);
      setRequests(freshRequests);
      setMbps(freshMbps);
    } catch (err) {
      // A failed refetch keeps the lists as they were; the mutation that
      // triggered it already reported its own result.
      console.error(err);
    }
  }

  // a request reserved by a draft MBP (mbpId set, still "menunggu") isn't free
  const pendingCount = requests.filter((r) => r.status === "menunggu" && !r.mbpId).length;
  const draftMbps = mbps.filter((m) => m.isDraft);
  const realMbps = mbps.filter((m) => !m.isDraft);
  // Only "menunggu" is pickable — the moment a request is checked in
  // Create/EditMbpDialog it becomes "disetujui" (ACC'd + consumed) in one
  // step, so it must disappear from the picker right away: one request is
  // exactly one transaction, never reusable once decided either way.
  const availableForMbp = requests.filter((r) => r.status === "menunggu" && !r.mbpId);
  const totalPenawaranAktif = realMbps
    .filter((m) => m.priceAccAt && (m.status === "draft" || m.status === "terkirim" || m.status === "disetujui_klien"))
    .reduce((s, m) => s + penawaranBudgetOf(m).grand, 0);
  // Profit before PPN across the documents that still count (not cancelled
  // or rejected by the client) — same rule as each row's Laba / Rugi.
  const labaAktif = realMbps
    .filter((m) => !MBP_STATUS_NOT_COUNTED.includes(m.status))
    .reduce((s, m) => s + (m.priceAccAt ? mbpDocValues(m).laba : 0), 0);
  const totalDikonversi = mbps.filter((m) => m.invoiceBjId).length;

  return (
    <div>
      <div className="grid-cols" style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: "var(--space-4)", marginBottom: "var(--space-4)" }}>
        <div className="card"><div className="card-kicker">Permintaan belum dipakai di MBP</div><div className="card-title" style={{ fontSize: 22 }}>{pendingCount}</div></div>
        <div className="card"><div className="card-kicker">Nilai jual MBP aktif</div><div className="card-title" style={{ fontSize: 22 }}>{formatRp(totalPenawaranAktif)}</div></div>
        <div className="card"><div className="card-kicker">{labaAktif < 0 ? "Rugi" : "Laba"} MBP aktif</div><div className="card-title" style={{ fontSize: 22, color: labaAktif < 0 ? "var(--color-danger)" : undefined }}>{formatRp(labaAktif)}</div></div>
        <div className="card"><div className="card-kicker">Sudah jadi invoice</div><div className="card-title" style={{ fontSize: 22 }}>{totalDikonversi}</div></div>
      </div>

      <div className="seg" role="radiogroup" style={{ width: "fit-content", marginBottom: "var(--space-4)" }}>
        {TABS.map((t) => (
          <label key={t} className="seg-opt">
            <input type="radio" name="mbptab" checked={tab === t} onChange={() => setTab(t)} />
            {TAB_LABEL[t]}
          </label>
        ))}
      </div>

      {tab === "permintaan" && draftMbps.length > 0 && (
        <div className="card" style={{ marginBottom: "var(--space-4)" }}>
          <div className="card-kicker" style={{ marginBottom: "var(--space-3)" }}>Draft MBP</div>
          <div style={{ overflowX: "auto" }}>
            <table className="table">
              <thead><tr><th>Klien</th><th>Pekerjaan</th><th>Request</th><th>Barang</th><th></th></tr></thead>
              <tbody>
                {draftMbps.map((m) => (
                  <tr key={m.id}>
                    <td>{m.clientName || "-"}</td>
                    <td className="text-muted">{m.jobTitle || "-"}</td>
                    <td>{m.reqNo || "-"}</td>
                    <td>{m.items.length} barang</td>
                    <td>
                      <span style={{ display: "inline-flex", gap: "var(--space-2)" }}>
                        <Link className="btn btn-ghost" href={`/mbp/${m.id}?from=mbp`}>Detail</Link>
                        <CreateMbpDialog clients={clients} siteNames={siteNames} pendingRequests={availableForMbp} onSuccess={refreshAll} draft={m} triggerLabel="Lanjutkan" />
                        <DeleteMbpDraftButton id={m.id} onDone={refreshAll} />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "permintaan" && (
        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "var(--space-3)" }}>
            <div className="card-kicker">Request masuk</div>
            <MbpRequestForm items={items} employees={employees} siteNames={siteNames} onSuccess={refreshAll} />
          </div>
          <MbpRequestTable
            requests={requests}
            onChanged={refreshAll}
            renderDraft={(rows) => <MbpRequestForm items={items} employees={employees} siteNames={siteNames} onSuccess={refreshAll} draft={draftOf(rows)} />}
            renderActions={(rows) => (
              <CreateMbpDialog clients={clients} siteNames={siteNames} pendingRequests={availableForMbp} onSuccess={refreshAll} initialRequestIds={rows.map((r) => r.id)} triggerLabel="Buat MBP" />
            )}
          />
        </div>
      )}

      {tab === "mbp" && (
        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "var(--space-3)" }}>
            <div className="card-kicker">Penawaran</div>
            <CreateMbpDialog clients={clients} siteNames={siteNames} pendingRequests={availableForMbp} onSuccess={refreshAll} />
          </div>
          <MbpTable mbps={realMbps} onChanged={refreshAll} />
        </div>
      )}

      <ExportCsvCard />
    </div>
  );
}

function DeleteMbpDraftButton({ id, onDone }: { id: string; onDone: () => void }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className="btn btn-ghost"
      disabled={pending}
      onClick={() => {
        if (!window.confirm("Hapus draft MBP ini? Request-nya kembali ke daftar.")) return;
        start(async () => {
          try { await deleteMbpDraft(id); } catch (err) { window.alert(formatActionError(err)); return; }
          onDone();
        });
      }}
    >
      Hapus
    </button>
  );
}

// Backup / transfer: download the requests or the penawaran + rugi laba for
// a date range as CSV (opens in Excel).
function ExportCsvCard() {
  const today = new Date().toISOString().slice(0, 10);
  const [from, setFrom] = useState(today.slice(0, 8) + "01");
  const [to, setTo] = useState(today);
  const href = (type: string) => `${BASE_PATH}/mbp/export?type=${type}&from=${from}&to=${to}`;
  return (
    <div className="card" style={{ marginTop: "var(--space-4)" }}>
      <div className="card-kicker" style={{ marginBottom: "var(--space-3)" }}>Download data (CSV / Excel)</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-3)", alignItems: "flex-end" }}>
        <div className="field" style={{ margin: 0 }}>
          <label htmlFor="exp-from">Dari tanggal</label>
          <input className="input" type="date" id="exp-from" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className="field" style={{ margin: 0 }}>
          <label htmlFor="exp-to">Sampai tanggal</label>
          <input className="input" type="date" id="exp-to" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <a className="btn btn-secondary" href={href("request")} download>Download request barang</a>
        <a className="btn btn-secondary" href={href("penawaran")} download>Download penawaran &amp; rugi laba</a>
      </div>
    </div>
  );
}
