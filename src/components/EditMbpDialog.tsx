"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { updateMbp } from "@/app/(app)/mbp/actions";
import { findOrCreateClientByName } from "@/app/(app)/klien/actions";
import { formatRp } from "@/lib/payroll";
import { mbpPpnValue } from "@/lib/finance";
import { mbpBudget } from "@/lib/mbpValue";
import { RupiahInput } from "@/components/RupiahInput";
import { ClientCombobox, type ClientOption } from "@/components/ClientCombobox";
import { formatActionError } from "@/lib/errors";
import { submitForm } from "@/lib/submitForm";

type PendingRequest = { id: string; itemName: string; unit: string; qty: number; cost: number; requesterName: string; reqNo?: string | null; projectTitle?: string | null };

// priceRev only increments when price is set programmatically (typing a
// markup %) — bumping it forces the RupiahInput below to remount and pick
// up the new defaultValue. See CreateMbpDialog for the same pattern.
type ItemRow = { rowId: number; desc: string; spec: string; unit: string; otherCost: number; qty: number; cost: number; price: number; priceRev: number; sourceRequestId: string | null };

let nextRowId = 1;

function emptyRow(): ItemRow {
  return { rowId: nextRowId++, desc: "", spec: "", unit: "", otherCost: 0, qty: 1, cost: 0, price: 0, priceRev: 0, sourceRequestId: null };
}

function markupPercentOf(cost: number, price: number): number {
  if (cost <= 0) return 0;
  return Math.round(((price - cost) / cost) * 100);
}

export type EditableMbp = {
  id: string;
  mbpNo: string;
  clientId: string | null;
  clientNameManual: string | null;
  jobTitle: string | null;
  signerName: string | null;
  withPpn: boolean;
  ppnPercent: number;
  items: { desc: string; spec?: string | null; unit?: string | null; otherCost?: number; qty: number; cost: number; price: number }[];
  ongkir?: number;
  dllPercent?: number;
};

export function EditMbpDialog({ mbp, clients, siteNames, pendingRequests, onSuccess }: { mbp: EditableMbp; clients: ClientOption[]; siteNames: string[]; pendingRequests: PendingRequest[]; onSuccess?: () => void }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const [clientId, setClientId] = useState(mbp.clientId ?? "");
  const [clientOptions, setClientOptions] = useState(clients);

  // Older MBPs may only have a typed clientNameManual (no real Client row
  // yet, from before the client picker always resolved to one). Resolve it
  // into a real client the first time this MBP is opened for editing, so
  // the combobox has something to preselect instead of showing blank.
  useEffect(() => {
    if (mbp.clientId || !mbp.clientNameManual) return;
    findOrCreateClientByName(mbp.clientNameManual).then((res) => {
      setClientId(res.id);
      setClientOptions((prev) => (prev.some((c) => c.id === res.id) ? prev : [...prev, res]));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [rows, setRows] = useState<ItemRow[]>(
    mbp.items.length > 0
      ? mbp.items.map((it) => ({ rowId: nextRowId++, desc: it.desc, spec: it.spec ?? "", unit: it.unit ?? "", otherCost: it.otherCost ?? 0, qty: it.qty, cost: it.cost, price: it.price, priceRev: 0, sourceRequestId: null }))
      : [emptyRow()],
  );
  const requestGroups = (() => {
    const m = new Map<string, PendingRequest[]>();
    for (const r of pendingRequests) m.set(r.reqNo ?? r.id, [...(m.get(r.reqNo ?? r.id) ?? []), r]);
    return [...m.entries()].map(([key, reqs]) => ({ key, reqs }));
  })();
  const checkedRequestIds = new Set(rows.map((r) => r.sourceRequestId).filter(Boolean));

  const [ongkir, setOngkir] = useState(mbp.ongkir ?? 0);
  const [dllPercent, setDllPercent] = useState(mbp.dllPercent ?? 10);
  const [withPpn, setWithPpn] = useState(mbp.withPpn);
  const [ppnPercent, setPpnPercent] = useState(mbp.ppnPercent);

  function updateRow(rowId: number, patch: Partial<ItemRow>) {
    setRows((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r)));
  }
  function addRow() {
    setRows((prev) => [...prev, emptyRow()]);
  }
  function removeRow(rowId: number) {
    setRows((prev) => prev.filter((r) => r.rowId !== rowId));
  }
  function toggleRequest(req: PendingRequest, checked: boolean) {
    if (checked) {
      setRows((prev) => [
        // an untouched blank row makes way for the pulled-in items
        ...prev.filter((r) => r.desc.trim() || r.sourceRequestId || r.cost > 0),
        { rowId: nextRowId++, desc: req.itemName, spec: "", unit: req.unit, otherCost: 0, qty: req.qty, cost: req.cost, price: req.cost, priceRev: 0, sourceRequestId: req.id },
      ]);
    } else {
      setRows((prev) => prev.filter((r) => r.sourceRequestId !== req.id));
    }
  }

  async function handleSubmit(formData: FormData) {
    setPending(true);
    setError("");
    try {
      await updateMbp(mbp.id, formData);
      setOpen(false);
      if (onSuccess) onSuccess(); else router.refresh();
    } catch (err) {
      setError(formatActionError(err));
    } finally {
      setPending(false);
    }
  }

  const subtotal = rows.reduce((s, r) => s + r.qty * r.price, 0);
  const ppnValue = mbpPpnValue(rows, withPpn, ppnPercent);
  const total = subtotal + ppnValue;
  const budget = mbpBudget(rows, ongkir, dllPercent);

  return (
    <>
      <button type="button" className="btn btn-ghost" onClick={() => setOpen(true)}>Edit</button>
      {open && (
        <div className="dialog-backdrop" onClick={() => setOpen(false)}>
          <div className="dialog" style={{ width: "min(640px, 100%)" }} onClick={(e) => e.stopPropagation()}>
            <div className="dialog-title">Edit MBP &mdash; {mbp.mbpNo}</div>
            <form onSubmit={(e) => submitForm(e, handleSubmit)} style={{ display: "grid", gap: "var(--space-3)" }}>
              <div className="field">
                <label htmlFor={`edit-mbp-clientId-${mbp.id}`}>Klien</label>
                <ClientCombobox clients={clientOptions} siteNames={siteNames} name="clientId" id={`edit-mbp-clientId-${mbp.id}`} value={clientId} onChange={(id) => setClientId(id)} />
              </div>

              <div className="field">
                <label htmlFor={`edit-mbp-jobTitle-${mbp.id}`}>Nama pekerjaan (opsional)</label>
                <input className="input" id={`edit-mbp-jobTitle-${mbp.id}`} name="jobTitle" defaultValue={mbp.jobTitle ?? ""} placeholder="mis. Pengadaan AC ruang rawat inap" />
              </div>

              {pendingRequests.length > 0 && (
                <div className="field" style={{ marginBottom: 0 }}>
                  <label>Tarik dari permintaan barang</label>
                  <div style={{ display: "grid", gap: 4, maxHeight: 160, overflowY: "auto", padding: "var(--space-2)", border: "1px solid var(--color-divider)", borderRadius: "var(--radius-md)" }}>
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
                </div>
              )}

              <div className="field" style={{ marginBottom: 0 }}><label>Item</label></div>
              {rows.map((row, idx) => {
                const i = idx + 1;
                return (
                  <div key={row.rowId} style={{ display: "grid", gap: 4, padding: "var(--space-2)", background: "color-mix(in srgb, var(--color-text) 4%, transparent)", borderRadius: "var(--radius-md)" }}>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-2)" }}>
                      <input
                        className="input" name={`desc${i}`} value={row.desc}
                        onChange={(e) => updateRow(row.rowId, { desc: e.target.value })}
                        placeholder={i === 1 ? "Nama item" : `Item ke-${i} (opsional)`}
                        style={{ flex: "3 1 200px" }}
                      />
                      <input
                        className="input" name={`qty${i}`} type="number" min={1} value={row.qty}
                        onChange={(e) => updateRow(row.rowId, { qty: Math.max(1, parseInt(e.target.value, 10) || 1) })}
                        placeholder="Qty"
                        style={{ flex: "0 1 70px" }}
                      />
                      <button type="button" className="btn btn-ghost" onClick={() => removeRow(row.rowId)} disabled={rows.length <= 1} title="Hapus item" style={{ flexShrink: 0 }}>&times;</button>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr", gap: "var(--space-2)" }}>
                      <input className="input" name={`spec${i}`} value={row.spec} onChange={(e) => updateRow(row.rowId, { spec: e.target.value })} placeholder="Spesifikasi" />
                      <input className="input" name={`unit${i}`} value={row.unit} onChange={(e) => updateRow(row.rowId, { unit: e.target.value })} placeholder="Satuan" />
                      <RupiahInput name={`otherCost${i}`} defaultValue={row.otherCost} placeholder="Biaya lain-lain" onValueChange={(v) => updateRow(row.rowId, { otherCost: v })} />
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "var(--space-2)" }}>
                      <RupiahInput name={`cost${i}`} defaultValue={row.cost} placeholder="Harga asli (satuan)" onValueChange={(v) => updateRow(row.rowId, { cost: v })} />
                      <RupiahInput
                        key={`price-${row.rowId}-${row.priceRev}`}
                        name={`price${i}`}
                        defaultValue={row.price}
                        placeholder="Harga jual"
                        onValueChange={(v) => updateRow(row.rowId, { price: v })}
                      />
                    </div>
                    <div style={{ maxWidth: 140 }}>
                      <label htmlFor={`markup-${row.rowId}`} style={{ display: "block", fontSize: 12, marginBottom: 3, color: "color-mix(in srgb, var(--color-text) 70%, transparent)" }}>Markup %</label>
                      <input
                        className="input"
                        id={`markup-${row.rowId}`}
                        type="number"
                        inputMode="numeric"
                        placeholder="0"
                        disabled={row.cost <= 0}
                        value={markupPercentOf(row.cost, row.price)}
                        onChange={(e) => {
                          const pct = parseInt(e.target.value, 10) || 0;
                          const newPrice = Math.round(row.cost * (1 + pct / 100));
                          updateRow(row.rowId, { price: newPrice, priceRev: row.priceRev + 1 });
                        }}
                      />
                    </div>
                    {row.cost <= 0 && <p style={{ fontSize: 11, opacity: 0.55, margin: 0 }}>Isi cost dulu untuk hitung markup % otomatis.</p>}
                    {row.sourceRequestId && <input type="hidden" name={`sourceRequestId${i}`} value={row.sourceRequestId} />}
                  </div>
                );
              })}
              <button type="button" className="btn btn-secondary" onClick={addRow} style={{ width: "fit-content" }}>+ Tambah item</button>

              <label className="field" style={{ display: "flex", alignItems: "center", gap: 8, flexDirection: "row", marginBottom: 0 }}>
                <input type="checkbox" name="withPpn" checked={withPpn} onChange={(e) => setWithPpn(e.target.checked)} style={{ width: "auto" }} />
                <span>Kena pajak (PPN {ppnPercent}%)</span>
              </label>
              {withPpn && (
                <div className="field" style={{ marginBottom: 0, maxWidth: 140 }}>
                  <label htmlFor={`edit-mbp-ppnPercent-${mbp.id}`} style={{ fontSize: 12 }}>Ubah persen pajak</label>
                  <input
                    className="input"
                    id={`edit-mbp-ppnPercent-${mbp.id}`}
                    name="ppnPercent"
                    type="number"
                    min={0}
                    value={ppnPercent}
                    onChange={(e) => setPpnPercent(Math.max(0, parseInt(e.target.value, 10) || 0))}
                  />
                </div>
              )}

              <div className="field" style={{ marginBottom: 0 }}>
                <label>Biaya anggaran (lembar budgeting plan)</label>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "var(--space-2)" }}>
                  <RupiahInput name="ongkir" defaultValue={ongkir} placeholder="Ongkir" onValueChange={setOngkir} />
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span style={{ fontSize: 13 }}>DLL</span>
                    <input className="input" name="dllPercent" type="number" min={0} value={dllPercent} onChange={(e) => setDllPercent(Math.max(0, parseInt(e.target.value, 10) || 0))} style={{ maxWidth: 90 }} />
                    <span style={{ fontSize: 13 }}>%</span>
                  </div>
                </div>
                <p style={{ fontSize: 12, margin: "var(--space-1) 0 0" }} className="text-muted">
                  Total {formatRp(budget.total)} + Ongkir {formatRp(ongkir)} + DLL {formatRp(budget.dll)} = <strong>{formatRp(budget.grand)}</strong>
                </p>
              </div>

              <div style={{ fontSize: 13, display: "grid", gap: 4, padding: "var(--space-3)", background: "color-mix(in srgb, var(--color-text) 4%, transparent)", borderRadius: "var(--radius-md)" }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}><span className="text-muted">Subtotal</span><span>{formatRp(subtotal)}</span></div>
                {withPpn && <div style={{ display: "flex", justifyContent: "space-between" }}><span className="text-muted">PPN {ppnPercent}%</span><span>{formatRp(ppnValue)}</span></div>}
                <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 600 }}><span>Total</span><span>{formatRp(total)}</span></div>
              </div>

              <div className="field">
                <label htmlFor={`edit-mbp-signerName-${mbp.id}`}>Nama penandatangan (opsional)</label>
                <input className="input" id={`edit-mbp-signerName-${mbp.id}`} name="signerName" defaultValue={mbp.signerName ?? ""} placeholder="mis. Budi Santoso, Direktur" />
              </div>

              {error && <p style={{ color: "var(--color-danger)", fontSize: 13, margin: 0 }}>{error}</p>}
              <div className="dialog-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>Batal</button>
                <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Menyimpan…" : "Simpan"}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
