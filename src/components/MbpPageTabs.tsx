"use client";

import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { formatRp } from "@/lib/payroll";
import { BASE_PATH } from "@/lib/basePath";
import { MBP_STATUS_NOT_COUNTED, mbpDocValues, penawaranBudgetOf } from "@/lib/mbpValue";
import { fetchMbpRequests, fetchMbps } from "@/app/(app)/mbp/actions";
import { MbpRequestForm, draftOf } from "@/components/MbpRequestForm";
import { MbpRequestTable } from "@/components/MbpRequestTable";
import { CreateMbpDialog } from "@/components/CreateMbpDialog";
import { MbpTable } from "@/components/MbpTable";
import type { EmployeeOption } from "@/components/EmployeeCombobox";
import type { ClientOption } from "@/components/ClientCombobox";
import type { MbpSide } from "@/lib/rbac";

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
  side, requests: initialRequests, mbps: initialMbps, items, employees, siteNames, clients,
}: {
  side: MbpSide;
  requests: RequestRow[]; mbps: MbpRow[]; items: ItemOption[];
  employees: EmployeeOption[]; siteNames: string[]; clients: ClientOption[];
}) {
  // ?tab=penawaran opens straight on that tab (the detail page's back button)
  const searchParams = useSearchParams();
  // Admin MBP only gets the MBP tab, Marketing only the Penawaran tab.
  const tabs: readonly Tab[] = side === "all" ? TABS : side === "mbp" ? ["permintaan"] : ["mbp"];
  const [pickedTab, setTab] = useState<Tab>(searchParams.get("tab") === "penawaran" ? "mbp" : "permintaan");
  const tab = tabs.includes(pickedTab) ? pickedTab : tabs[0];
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
  const belumAcc = realMbps.filter((m) => !m.priceAccAt && (m.status === "draft" || m.status === "terkirim")).length;

  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "var(--space-4)", marginBottom: "var(--space-4)" }}>
        {side !== "penawaran" && <Kpi label="Permintaan belum dipakai di MBP" value={String(pendingCount)} />}
        {side === "mbp" && <Kpi label="Draft MBP" value={String(draftMbps.length)} />}
        {side === "mbp" && <Kpi label="MBP sudah dibuat" value={String(realMbps.length)} />}
        {side === "penawaran" && <Kpi label="Harga belum di-ACC" value={String(belumAcc)} />}
        {side !== "mbp" && <Kpi label="Nilai jual MBP aktif" value={formatRp(totalPenawaranAktif)} />}
        {/* the overall rugi laba is for ADMIN only */}
        {side === "all" && <Kpi label={`${labaAktif < 0 ? "Rugi" : "Laba"} MBP aktif`} value={formatRp(labaAktif)} danger={labaAktif < 0} />}
        {side !== "mbp" && <Kpi label="Sudah jadi invoice" value={String(totalDikonversi)} />}
      </div>

      {tabs.length > 1 && <div className="seg" role="radiogroup" style={{ width: "fit-content", maxWidth: "100%", marginBottom: "var(--space-4)" }}>
        {tabs.map((t) => (
          <label key={t} className="seg-opt">
            <input type="radio" name="mbptab" checked={tab === t} onChange={() => setTab(t)} />
            {TAB_LABEL[t]}
          </label>
        ))}
        {/* the overall rugi laba is for ADMIN only — its own page */}
        {side === "all" && <Link className="seg-opt" href="/mbp/laporan">Laporan</Link>}
      </div>}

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
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "var(--space-3)", flexWrap: "wrap", marginBottom: "var(--space-3)" }}>
            <div className="card-kicker">Request masuk</div>
            <div style={{ display: "flex", gap: "var(--space-2)", flexWrap: "wrap" }}>
              <MbpRequestForm items={items} employees={employees} siteNames={siteNames} onSuccess={refreshAll} />
              <CreateMbpDialog clients={clients} siteNames={siteNames} pendingRequests={availableForMbp} onSuccess={refreshAll} />
            </div>
          </div>
          <MbpRequestTable
            requests={requests}
            onChanged={refreshAll}
            renderDraft={(rows) => <MbpRequestForm items={items} employees={employees} siteNames={siteNames} onSuccess={refreshAll} draft={draftOf(rows)} />}
            renderActions={(rows) => (
              <CreateMbpDialog clients={clients} siteNames={siteNames} pendingRequests={availableForMbp} onSuccess={refreshAll} initialRequestIds={rows.map((r) => r.id)} triggerLabel="Buat MBP" />
            )}
            renderBulk={(rows) => (
              <CreateMbpDialog clients={clients} siteNames={siteNames} pendingRequests={availableForMbp} onSuccess={refreshAll} initialRequestIds={rows.map((r) => r.id)} triggerLabel="Buat MBP dari yang dipilih" triggerClassName="btn btn-primary" />
            )}
          />
        </div>
      )}

      {tab === "mbp" && (
        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "var(--space-3)", flexWrap: "wrap", marginBottom: "var(--space-3)" }}>
            <div className="card-kicker">Penawaran</div>
          </div>
          <MbpTable mbps={realMbps} />
        </div>
      )}

      {side !== "penawaran" && <ExportCsvCard withRugiLaba={side === "all"} />}
    </div>
  );
}

// Backup / transfer: download the requests or the penawaran + rugi laba for
// a date range as CSV (opens in Excel).
function ExportCsvCard({ withRugiLaba }: { withRugiLaba: boolean }) {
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
        {withRugiLaba && <a className="btn btn-secondary" href={href("penawaran")} download>Download penawaran &amp; rugi laba</a>}
      </div>
    </div>
  );
}

function Kpi({ label, value, danger }: { label: string; value: string; danger?: boolean }) {
  return (
    <div className="card">
      <div className="card-kicker">{label}</div>
      <div className="card-title" style={{ fontSize: 22, color: danger ? "var(--color-danger)" : undefined }}>{value}</div>
    </div>
  );
}
