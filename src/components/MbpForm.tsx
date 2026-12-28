"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createMbp } from "@/app/(app)/mbp/actions";
import { MbpCostSection, keyedExtras, type MbpExtraRow } from "@/components/MbpCostSection";
import { parseExtraCosts } from "@/lib/mbpValue";
import { MbpItemRows, type MbpItemRow } from "@/components/MbpItemRows";
import { ClientCombobox, type ClientOption } from "@/components/ClientCombobox";
import { SignerInput } from "@/components/SignerInput";
import type { SignerOption } from "@/lib/signers";
import { formatActionError } from "@/lib/errors";
import { submitForm } from "@/lib/submitForm";

export type MbpFormRequest = {
  id: string; itemName: string; unit: string; qty: number; cost: number; requesterName: string;
  reqNo: string | null; clientId: string | null; clientName: string | null; projectTitle: string | null; note: string | null;
};
export type MbpFormInitial = {
  draftId?: string;
  editId?: string; // a numbered MBP being changed
  clientId: string | null; clientNameManual: string | null; jobTitle: string | null; signerName: string | null;
  ongkir?: number; dllPercent?: number; extraCosts?: unknown;
  items: { desc: string; spec?: string | null; unit?: string | null; note?: string | null; otherCost?: number; qty: number; cost: number; price: number; sourceRequestId?: string | null }[];
};

let nextRowId = 1;
const rowOf = (it: Partial<MbpFormInitial["items"][number]>): MbpItemRow => ({
  rowId: nextRowId++, desc: it.desc ?? "", spec: it.spec ?? "", unit: it.unit ?? "", note: it.note ?? "",
  otherCost: it.otherCost ?? 0, qty: it.qty ?? 1, cost: it.cost ?? 0, price: it.price ?? 0, priceRev: 0, sourceRequestId: it.sourceRequestId ?? null,
});

// Filling in an MBP, on its own page: a new one (/mbp/baru, optionally from
// a request) or a saved draft (its detail page). Saving goes on to the
// detail page of the MBP.
export function MbpForm({ clients, siteNames, signers, initial, reqNos = [], pendingRequests = [], backHref }: {
  backHref?: string; // where to go after changing a numbered MBP
  clients: ClientOption[]; siteNames: string[]; signers: SignerOption[];
  initial: MbpFormInitial;
  // the request(s) the items came from
  reqNos?: string[];
  // requests that can still be pulled in (only when starting without one)
  pendingRequests?: MbpFormRequest[];
}) {
  const router = useRouter();
  const [pending, setPending] = useState<"draft" | "submit" | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  const [client, setClient] = useState(() => ({
    id: initial.clientId ?? "",
    name: clients.find((c) => c.id === initial.clientId)?.name ?? initial.clientNameManual ?? "",
  }));
  const [jobTitle, setJobTitle] = useState(initial.jobTitle ?? "");
  const [rows, setRows] = useState<MbpItemRow[]>(() => (initial.items.length ? initial.items.map(rowOf) : [rowOf({})]));
  const [extras, setExtras] = useState<MbpExtraRow[]>(() => keyedExtras([
    ...((initial.ongkir ?? 0) > 0 ? [{ label: "Ongkir", kind: "amount" as const, value: initial.ongkir ?? 0 }] : []),
    ...((initial.dllPercent ?? 0) > 0 ? [{ label: "DLL", kind: "percent" as const, value: initial.dllPercent ?? 0 }] : []),
    ...parseExtraCosts(initial.extraCosts),
  ]));

  const groups = [...pendingRequests.reduce((m, r) => m.set(r.reqNo ?? r.id, [...(m.get(r.reqNo ?? r.id) ?? []), r]), new Map<string, MbpFormRequest[]>()).entries()];
  const picked = new Set(rows.map((r) => r.sourceRequestId).filter(Boolean));
  const fromRequest = picked.size > 0;
  // one MBP goes to one client
  const pickedClients = new Set(pendingRequests.filter((r) => picked.has(r.id) && r.clientName).map((r) => r.clientName));

  // One MBP can cover several requests — checking one adds all its items
  // on top of what's there, unchecking removes just those.
  function toggleGroup(reqs: MbpFormRequest[], checked: boolean) {
    const ids = new Set(reqs.map((r) => r.id));
    setRows((prev) => {
      const rest = prev.filter((r) => !(r.sourceRequestId && ids.has(r.sourceRequestId)));
      if (!checked) return rest.length ? rest : [rowOf({})];
      // an untouched blank row makes way for the pulled-in items
      return [
        ...rest.filter((r) => r.desc.trim() || r.sourceRequestId || r.cost > 0),
        ...reqs.map((r) => rowOf({ desc: r.itemName, unit: r.unit, note: r.note, qty: r.qty, cost: r.cost, sourceRequestId: r.id })),
      ];
    });
    if (checked) {
      if (!client.name && reqs[0].clientName) setClient({ id: reqs[0].clientId ?? "", name: reqs[0].clientName });
      if (!jobTitle && reqs[0].projectTitle) setJobTitle(reqs[0].projectTitle);
    }
  }

  async function handleSubmit(formData: FormData) {
    const asDraft = formData.get("intent") === "draft";
    setError(""); setSaved(false);
    if (!asDraft && !client.name) { setError("Klien wajib diisi."); document.getElementById("mbp-clientId")?.focus(); return; }
    if (!asDraft && !String(formData.get("signerName") ?? "").trim()) { setError("Penanda tangan wajib diisi."); document.getElementById("mbp-signerName")?.focus(); return; }
    setPending(asDraft ? "draft" : "submit");
    try {
      const id = await createMbp(formData);
      if (backHref) router.replace(backHref);
      else if (asDraft && initial.draftId) setSaved(true);
      else router.replace(`/mbp/${id}?from=mbp`);
      router.refresh();
    } catch (err) {
      setError(formatActionError(err));
    } finally {
      setPending(null);
    }
  }

  return (
    <form onSubmit={(e) => submitForm(e, handleSubmit)} onChange={() => setSaved(false)} style={{ display: "flex", flexDirection: "column", gap: "var(--space-6)" }}>
      {initial.draftId && <input type="hidden" name="draftId" value={initial.draftId} />}
      {initial.editId && <input type="hidden" name="editId" value={initial.editId} />}
      <section className="mbpd-card">
        <h2 className="mbpd-h2">Informasi</h2>
        <div className="mbp-form-info">
          <div className="field">
            <label htmlFor="mbp-clientId">Klien (wajib)</label>
            {/* keyed on the name: pulling in a request can fill it from outside */}
            <ClientCombobox key={client.name} clients={clients} siteNames={siteNames} name="clientId" id="mbp-clientId" value={client.id} initialName={client.name} nameOnly onChange={(id, name) => setClient({ id, name })} />
            <input type="hidden" name="clientNameManual" value={client.name} />
          </div>
          <div className="field">
            <label htmlFor="mbp-jobTitle">Nama pekerjaan (opsional)</label>
            <input className="input" id="mbp-jobTitle" name="jobTitle" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} placeholder="mis. Pengadaan AC ruang rawat inap" />
          </div>
          <div className="field">
            <label htmlFor="mbp-signerName">Penanda tangan (wajib)</label>
            <SignerInput id="mbp-signerName" options={signers} defaultValue={initial.signerName} />
          </div>
        </div>
        {reqNos.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: "var(--space-4)", fontSize: 14 }}>
            Dari request {reqNos.map((n) => <span key={n} className="mbpd-chip">{n}</span>)}
          </div>
        )}
      </section>

      {groups.length > 0 && (
        <section className="mbpd-card">
          <h2 className="mbpd-h2">Tarik dari permintaan barang</h2>
          <div style={{ display: "grid", gap: 10, maxHeight: 260, overflowY: "auto" }}>
            {groups.map(([key, reqs]) => (
              <label key={key} style={{ display: "flex", alignItems: "flex-start", gap: 10, fontSize: 14 }}>
                <input type="checkbox" style={{ width: "auto", marginTop: 4 }} checked={reqs.every((r) => picked.has(r.id))} onChange={(e) => toggleGroup(reqs, e.target.checked)} />
                <span>
                  <strong>{reqs[0].reqNo ?? "Request"}</strong>{[reqs[0].clientName, reqs[0].projectTitle, reqs[0].requesterName].filter(Boolean).map((x) => ` · ${x}`).join("")}
                  <span className="text-muted" style={{ display: "block", fontSize: 13 }}>{reqs.map((r) => `${r.itemName} (${r.qty} ${r.unit})`).join(", ")}</span>
                </span>
              </label>
            ))}
          </div>
          {pickedClients.size > 1 && <p role="alert" style={{ fontSize: 14, color: "var(--color-danger)", margin: "var(--space-3) 0 0" }}>Request yang dicentang untuk klien berbeda ({[...pickedClients].join(", ")}). Satu MBP hanya untuk satu klien.</p>}
        </section>
      )}

      <section className="mbpd-card">
        <h2 className="mbpd-h2">Barang dan harga modal</h2>
        <MbpItemRows
          rows={rows}
          updateRow={(id, patch) => setRows((prev) => prev.map((r) => (r.rowId === id ? { ...r, ...patch } : r)))}
          removeRow={(id) => setRows((prev) => prev.filter((r) => r.rowId !== id))}
          addRow={() => setRows((prev) => [...prev, rowOf({})])}
          locked={fromRequest}
        />
        <div style={{ marginTop: "var(--space-6)" }}>
          <MbpCostSection rows={rows} extras={extras} setExtras={setExtras} />
        </div>
      </section>

      <div className="mbp-form-actions">
        <div role="status" style={{ marginRight: "auto", fontSize: 14 }}>
          {error ? <span style={{ color: "var(--color-danger)" }}>{error}</span> : saved ? "Draft tersimpan." : null}
        </div>
        {!initial.editId && <button type="submit" name="intent" value="draft" className="btn btn-secondary" disabled={!!pending}>{pending === "draft" ? "Menyimpan…" : "Simpan draft"}</button>}
        <button type="submit" name="intent" value="submit" className="btn btn-primary" disabled={!!pending}>{pending === "submit" ? "Menyimpan…" : initial.editId ? "Simpan perubahan" : "Buat MBP"}</button>
      </div>
    </form>
  );
}
