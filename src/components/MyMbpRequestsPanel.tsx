"use client";

import { useState } from "react";
import { fetchMbpRequests } from "@/app/(app)/mbp/actions";
import { MbpRequestForm, draftOf } from "@/components/MbpRequestForm";
import type { ClientOption } from "@/components/ClientCombobox";
import { MbpRequestTable } from "@/components/MbpRequestTable";

type RequestRow = {
  id: string; itemName: string; unit: string; qty: number; cost: number;
  requesterName: string; siteName: string | null; note: string | null;
  status: string; decisionNote: string | null; mbpId: string | null; createdAt: Date;
  reqNo?: string | null; trxNo?: string | null; clientId?: string | null; clientName?: string | null; projectTitle?: string | null; draftKey?: string | null;
  lastModifiedAt?: Date; lastModifiedBy?: string;
};
type ItemOption = { id: string; name: string; unit: string; price: number };

// Restricted self-service view for a logged-in field employee (role
// EMPLOYEE): only their own request history, no ACC/Tolak (that's an office
// decision), no access to the MBP/Penawaran document tab at all.
export function MyMbpRequestsPanel({
  requests: initialRequests, items, clients, siteNames, myName,
}: {
  requests: RequestRow[]; items: ItemOption[]; clients: ClientOption[]; siteNames: string[]; myName: string;
}) {
  const [requests, setRequests] = useState(initialRequests);

  // fetchMbpRequests() is scoped to the caller's own requests server-side
  // for an EMPLOYEE session, so this refetch never leaks anyone else's data.
  async function refresh() {
    try { setRequests(await fetchMbpRequests()); } catch (err) { console.error(err); }
  }

  return (
    <div className="card">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "var(--space-3)" }}>
        <div className="card-kicker">Permintaan Saya</div>
        <MbpRequestForm items={items} employees={[]} clients={clients} siteNames={siteNames} lockedRequesterName={myName} onSuccess={refresh} />
      </div>
      <MbpRequestTable
        requests={requests}
        showDecisions={false}
        hideCost
        onChanged={refresh}
        renderDraft={(rows) => <MbpRequestForm items={items} employees={[]} clients={clients} siteNames={siteNames} lockedRequesterName={myName} onSuccess={refresh} draft={draftOf(rows)} />}
      />
    </div>
  );
}
