"use client";

import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { createMbp } from "@/app/(app)/mbp/actions";
import { MbpCostSection, keyedExtras, type MbpExtraRow } from "@/components/MbpCostSection";
import { parseExtraCosts } from "@/lib/mbpValue";
import { MbpItemRows, type MbpItemRow } from "@/components/MbpItemRows";
import { ClientCombobox, type ClientOption } from "@/components/ClientCombobox";
import { formatActionError } from "@/lib/errors";
import { submitForm } from "@/lib/submitForm";

type PendingRequest = { id: string; itemName: string; unit: string; qty: number; cost: number; requesterName: string; reqNo?: string | null; projectTitle?: string | null; note?: string | null };

type ItemRow = MbpItemRow;

let nextRowId = 1;

function emptyRow(): ItemRow {
  return { rowId: nextRowId++, desc: "", spec: "", unit: "", note: "", otherCost: 0, qty: 1, cost: 0, price: 0, priceRev: 0, sourceRequestId: null };
}


export function CreateMbpDialog({
  clients, siteNames, pendingRequests, onSuccess, initialRequestIds, triggerLabel, triggerClassName, draft,
}: {
  // a saved draft MBP being continued
  draft?: {
    id: string; clientId: string | null; jobTitle: string | null; signerName: string | null;
    ongkir?: number; dllPercent?: number; extraCosts?: unknown;
    items: { desc: string; spec?: string | null; unit?: string | null; note?: string | null; otherCost?: number; qty: number; cost: number; price: number; sourceRequestId?: string | null }[];
  };
  clients: ClientOption[]; siteNames: string[]; pendingRequests: PendingRequest[];
  onSuccess?: () => void;
  // Opened from a request row: that request's items come pre-filled.
  initialRequestIds?: string[];
  triggerLabel?: string;
  triggerClassName?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [formKey, setFormKey] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);

  const [clientId, setClientId] = useState("");
  const [presetTitle, setPresetTitle] = useState("");

  const [rows, setRows] = useState<ItemRow[]>([emptyRow()]);
  const requestGroups = (() => {
    const m = new Map<string, PendingRequest[]>();
    for (const r of pendingRequests) m.set(r.reqNo ?? r.id, [...(m.get(r.reqNo ?? r.id) ?? []), r]);
    return [...m.entries()].map(([key, reqs]) => ({ key, reqs }));
  })();
  const fromRequest = !!initialRequestIds || rows.some((r) => r.sourceRequestId);
  const [signer, setSigner] = useState("");
  const checkedRequestIds = new Set(rows.map((r) => r.sourceRequestId).filter(Boolean));

  const [extras, setExtras] = useState<MbpExtraRow[]>([]);

  function updateRow(rowId: number, patch: Partial<ItemRow>) {
    setRows((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r)));
  }
  function addRow() {
    setRows((prev) => [...prev, emptyRow()]);
  }
  function removeRow(rowId: number) {
    setRows((prev) => prev.filter((r) => r.rowId !== rowId));
  }
  // One MBP can cover several requests at once (e.g. one client asked for
  // multiple things) — checking a request adds its own item row, already
  // filled with name/qty/cost, on top of whatever else is there.
  // Unchecking removes just that row again.
  function toggleRequest(req: PendingRequest, checked: boolean) {
    if (checked) {
      setRows((prev) => [
        // an untouched blank row makes way for the pulled-in items
        ...prev.filter((r) => r.desc.trim() || r.sourceRequestId || r.cost > 0),
        { rowId: nextRowId++, desc: req.itemName, spec: "", unit: req.unit, note: req.note ?? "", otherCost: 0, qty: req.qty, cost: req.cost, price: 0, priceRev: 0, sourceRequestId: req.id },
      ]);
    } else {
      setRows((prev) => prev.filter((r) => r.sourceRequestId !== req.id));
    }
  }

  function resetForm() {
    setRows([emptyRow()]);
    setClientId("");
    setExtras([]); setSigner(""); setPresetTitle("");
  }

  async function handleSubmit(formData: FormData) {
    setPending(true);
    setError("");
    try {
      await createMbp(formData);
      setOpen(false);
      formRef.current?.reset();
      resetForm();
      setFormKey((k) => k + 1);
      if (onSuccess) onSuccess(); else router.refresh();
    } catch (err) {
      setError(formatActionError(err));
    } finally {
      setPending(false);
    }
  }


  return (
    <>
      <button
        type="button"
        className={triggerClassName ?? (initialRequestIds || draft ? "btn btn-ghost" : "btn btn-primary")}
        onClick={() => {
          if (draft) {
            setRows(draft.items.length ? draft.items.map((it) => ({
              rowId: nextRowId++, desc: it.desc, spec: it.spec ?? "", unit: it.unit ?? "", note: it.note ?? "",
              otherCost: it.otherCost ?? 0, qty: it.qty, cost: it.cost, price: it.price, priceRev: 0, sourceRequestId: it.sourceRequestId ?? null,
            })) : [emptyRow()]);
            setClientId(draft.clientId ?? "");
            setPresetTitle(draft.jobTitle ?? "");
            setSigner(draft.signerName ?? "");
            setExtras(keyedExtras([
              ...((draft.ongkir ?? 0) > 0 ? [{ label: "Ongkir", kind: "amount" as const, value: draft.ongkir ?? 0 }] : []),
              ...((draft.dllPercent ?? 0) > 0 ? [{ label: "DLL", kind: "percent" as const, value: draft.dllPercent ?? 0 }] : []),
              ...parseExtraCosts(draft.extraCosts),
            ]));
            setFormKey((k) => k + 1);
          }
          if (initialRequestIds) {
            const picked = pendingRequests.filter((r) => initialRequestIds.includes(r.id));
            setRows(picked.map((req) => ({ rowId: nextRowId++, desc: req.itemName, spec: "", unit: req.unit, note: req.note ?? "", otherCost: 0, qty: req.qty, cost: req.cost, price: 0, priceRev: 0, sourceRequestId: req.id })));
            setPresetTitle(picked[0]?.projectTitle ?? "");
            setFormKey((k) => k + 1);
          }
          setOpen(true);
        }}
      >
        {triggerLabel ?? "+ Buat MBP"}
      </button>
      {open && (
        <div className="dialog-backdrop" onClick={() => setOpen(false)}>
          <div className="dialog" style={{ width: "min(1100px, 96vw)", maxHeight: "92vh", overflowY: "auto" }} onClick={(e) => e.stopPropagation()}>
            <div className="dialog-title">Buat MBP (Material Budget Plan){draft ? " — Draft" : ""}</div>
            <form key={formKey} ref={formRef} onSubmit={(e) => submitForm(e, handleSubmit)} style={{ display: "grid", gap: "var(--space-3)" }}>
              {draft && <input type="hidden" name="draftId" value={draft.id} />}
              <div className="field">
                <label htmlFor="mbp-clientId">Klien</label>
                <ClientCombobox clients={clients} siteNames={siteNames} name="clientId" id="mbp-clientId" value={clientId} onChange={(id) => setClientId(id)} />
              </div>

              <div className="field">
                <label htmlFor="mbp-jobTitle">Nama pekerjaan (opsional)</label>
                <input className="input" id="mbp-jobTitle" name="jobTitle" defaultValue={presetTitle} placeholder="mis. Pengadaan AC ruang rawat inap" />
              </div>

              {!initialRequestIds && !draft && pendingRequests.length > 0 && (
                <div className="field" style={{ marginBottom: 0 }}>
                  <label>Tarik dari permintaan barang</label>
                  <div style={{ display: "grid", gap: 4, maxHeight: 200, overflowY: "auto", padding: "var(--space-2)", border: "1px solid var(--color-divider)", borderRadius: "var(--radius-md)" }}>
                    {requestGroups.map((g) => (
                      <label key={g.key} style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 13 }}>
                        <input
                          type="checkbox"
                          style={{ width: "auto", marginTop: 3 }}
                          checked={g.reqs.every((r) => checkedRequestIds.has(r.id))}
                          onChange={(e) => g.reqs.forEach((r) => { if (checkedRequestIds.has(r.id) !== e.target.checked) toggleRequest(r, e.target.checked); })}
                        />
                        <span>
                          <strong>{g.reqs[0].reqNo ?? "Request"}</strong>{g.reqs[0].projectTitle ? ` — ${g.reqs[0].projectTitle}` : ""} &middot; {g.reqs[0].requesterName}
                          <span className="text-muted" style={{ display: "block", fontSize: 12 }}>{g.reqs.map((r) => `${r.itemName} (${r.qty} ${r.unit})`).join(", ")}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                  <p style={{ fontSize: 11, opacity: 0.55, margin: "var(--space-1) 0 0" }}>Centang satu request — semua barangnya otomatis masuk jadi item di bawah dan di-ACC.</p>
                </div>
              )}

              <MbpItemRows rows={rows} updateRow={updateRow} removeRow={removeRow} addRow={addRow} locked={fromRequest} />

              <MbpCostSection rows={rows} extras={extras} setExtras={setExtras} />

              <div className="field">
                <label htmlFor="mbp-signerName">Nama penandatangan (opsional)</label>
                <input className="input" id="mbp-signerName" name="signerName" defaultValue={signer} placeholder="mis. Budi Santoso, Direktur" />
              </div>

              {error && <p style={{ color: "var(--color-danger)", fontSize: 13, margin: 0 }}>{error}</p>}
              <div className="dialog-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>Batal</button>
                <button type="submit" name="intent" value="draft" className="btn btn-secondary" disabled={pending}>Simpan draft</button>
                <button type="submit" name="intent" value="submit" className="btn btn-primary" disabled={pending}>{pending ? "Menyimpan…" : "Buat MBP"}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
