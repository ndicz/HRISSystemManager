"use client";

import { useState } from "react";
import { formatRp } from "@/lib/payroll";
import { MBP_STATUS_NOT_COUNTED, mbpValues, penawaranBudgetOf } from "@/lib/mbpValue";
import { fetchMbpRequests, fetchMbps } from "@/app/(app)/mbp/actions";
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
  status: string; invoiceBjId: string | null; items: { id?: string; desc: string; spec?: string | null; unit?: string | null; note?: string | null; otherCost?: number; qty: number; cost: number; price: number }[];
  ongkir?: number; dllPercent?: number; extraCosts?: unknown; discountKind?: string; discountValue?: number; priceAccAt?: Date | null; reqNo?: string | null;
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
  const [tab, setTab] = useState<Tab>("permintaan");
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

  const pendingCount = requests.filter((r) => r.status === "menunggu").length;
  // Only "menunggu" is pickable — the moment a request is checked in
  // Create/EditMbpDialog it becomes "disetujui" (ACC'd + consumed) in one
  // step, so it must disappear from the picker right away: one request is
  // exactly one transaction, never reusable once decided either way.
  const availableForMbp = requests.filter((r) => r.status === "menunggu");
  const totalPenawaranAktif = mbps
    .filter((m) => m.status === "draft" || m.status === "terkirim" || m.status === "disetujui_klien")
    .reduce((s, m) => s + penawaranBudgetOf(m).grand, 0);
  // Profit before PPN across the documents that still count (not cancelled
  // or rejected by the client) — same rule as each row's Laba / Rugi.
  const labaAktif = mbps
    .filter((m) => !MBP_STATUS_NOT_COUNTED.includes(m.status))
    .reduce((s, m) => s + mbpValues(m.items).laba, 0);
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
          <MbpTable mbps={mbps} onChanged={refreshAll} />
        </div>
      )}
    </div>
  );
}
