"use client";

import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { addMbpRequest } from "@/app/(app)/mbp/actions";
import { formatRp } from "@/lib/payroll";
import { RupiahInput } from "@/components/RupiahInput";
import { EmployeeCombobox, type EmployeeOption } from "@/components/EmployeeCombobox";
import { formatActionError } from "@/lib/errors";
import { submitForm } from "@/lib/submitForm";

type ItemOption = { id: string; name: string; unit: string; price: number };

export function MbpRequestForm({
  items, employees, siteNames, lockedRequesterName, onSuccess,
}: {
  items: ItemOption[]; employees: EmployeeOption[]; siteNames: string[];
  // Set when the submitting user is a logged-in field employee (role
  // EMPLOYEE) — the requester picker is hidden entirely and every request
  // they submit is attributed to their own name, not something they type.
  lockedRequesterName?: string;
  // Called after a successful submit so the parent can refetch its list —
  // more reliable here than the implicit page refresh a Server Action
  // normally triggers, which doesn't reach this already-mounted tree.
  onSuccess?: () => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [formKey, setFormKey] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);

  // Each row is an item from the Gudang catalog (cost filled in
  // automatically) or one bought from outside (typed by hand). Neither
  // touches Gudang stock — purely for the quotation to the client.
  type Row = { key: number; itemId: string; name: string; unit: string; stock: number; qty: number; cost: number; note: string };
  const blankRow = (key: number): Row => ({ key, itemId: "", name: "", unit: "", stock: 0, qty: 1, cost: 0, note: "" });
  const [rows, setRows] = useState<Row[]>([blankRow(1)]);
  const [nextKey, setNextKey] = useState(2);
  const updateRow = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const addRow = () => { setRows((rs) => [...rs, blankRow(nextKey)]); setNextKey((k) => k + 1); };
  const removeRow = (key: number) => setRows((rs) => (rs.length > 1 ? rs.filter((r) => r.key !== key) : rs));
  const gudangItem = (id: string) => items.find((i) => i.id === id) ?? null;

  const [requesterMode, setRequesterMode] = useState<"pilih" | "manual">(employees.length > 0 ? "pilih" : "manual");
  const [requesterEmployeeId, setRequesterEmployeeId] = useState("");
  const [requesterManualName, setRequesterManualName] = useState("");
  const requesterName = lockedRequesterName ?? (requesterMode === "pilih" ? (employees.find((e) => e.id === requesterEmployeeId)?.name ?? "") : requesterManualName);

  const [siteMode, setSiteMode] = useState<"pilih" | "manual">(siteNames.length > 0 ? "pilih" : "manual");
  const [sitePicked, setSitePicked] = useState("");
  const [siteManual, setSiteManual] = useState("");
  const siteName = siteMode === "pilih" ? sitePicked : siteManual;

  const filledRows = rows.filter((r) => r.itemId || r.name.trim());
  const totalCost = filledRows.reduce((sum, r) => sum + r.qty * (r.itemId ? (gudangItem(r.itemId)?.price ?? 0) : r.cost), 0);
  const canSubmit = !!siteName.trim() && filledRows.length > 0;
  // A field requester submits what they need, not what it costs — cost/
  // markup is office business, decided later at ACC/MBP-building time.
  const hidePrice = !!lockedRequesterName;
  const showCost = !hidePrice;
  const rowGrid: React.CSSProperties = {
    display: "grid", gap: 6, alignItems: "center",
    gridTemplateColumns: `28px minmax(240px,3fr) 80px 64px 72px ${showCost ? "120px " : ""}minmax(140px,1.3fr) 32px`,
  };

  function resetFields() {
    setRows([blankRow(1)]); setNextKey(2); 
    setRequesterEmployeeId(""); setRequesterManualName("");
    setSitePicked(""); setSiteManual("");
  }

  async function handleSubmit(formData: FormData) {
    setPending(true);
    setError("");
    try {
      await addMbpRequest(formData);
      setOpen(false);
      formRef.current?.reset();
      resetFields();
      setFormKey((k) => k + 1);
      router.refresh();
      onSuccess?.();
    } catch (err) {
      setError(formatActionError(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>+ Permintaan barang</button>
      {open && (
        <div className="dialog-backdrop" onClick={() => setOpen(false)}>
          <div className="dialog" style={{ maxWidth: 1040, width: "96vw", maxHeight: "92vh", overflowY: "auto" }} onClick={(e) => e.stopPropagation()}>
            <div className="dialog-title">Form permintaan barang (Requisition)</div>
            <form key={formKey} ref={formRef} onSubmit={(e) => submitForm(e, handleSubmit)} style={{ display: "grid", gap: "var(--space-3)" }}>
              <div className="field" style={{ marginBottom: 0 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                  <label htmlFor="mbp-req-title" style={{ marginBottom: 0 }}>Nama project</label>
                  {siteNames.length > 0 && (
                    <div className="seg" role="radiogroup">
                      <label className="seg-opt"><input type="radio" checked={siteMode === "pilih"} onChange={() => setSiteMode("pilih")} /> Pilih</label>
                      <label className="seg-opt"><input type="radio" checked={siteMode === "manual"} onChange={() => setSiteMode("manual")} /> Isi manual</label>
                    </div>
                  )}
                </div>
                {siteMode === "pilih" ? (
                  <select className="input" id="mbp-req-title" value={sitePicked} onChange={(e) => setSitePicked(e.target.value)}>
                    <option value="">Pilih project…</option>
                    {siteNames.map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                ) : (
                  <input className="input" id="mbp-req-title" value={siteManual} onChange={(e) => setSiteManual(e.target.value)} placeholder="mis. Pengadaan dinamo gardener" />
                )}
                <input type="hidden" name="projectTitle" value={siteName} />
                <input type="hidden" name="siteName" value={siteName} />
              </div>

              <div className="field" style={{ marginBottom: 0 }}>
                <label>Barang yang diminta</label>
                <datalist id="mbp-req-items">{items.map((it) => <option key={it.id} value={it.name}>{hidePrice ? it.unit : `${formatRp(it.price)}/${it.unit}`}</option>)}</datalist>
                <div style={{ overflowX: "auto" }}>
                <div style={{ display: "grid", gap: 6, minWidth: showCost ? 760 : 640 }}>
                  <div style={{ ...rowGrid, fontSize: 11, opacity: 0.7 }}>
                    <span>No</span><span>Barang</span><span>Satuan</span><span>Stok</span><span>Jumlah</span>
                    {showCost && <span>Harga asli</span>}<span>Remarks</span><span />
                  </div>
                  {rows.map((r, idx) => {
                    const i = idx + 1;
                    const g = gudangItem(r.itemId);
                    return (
                      <div key={r.key} style={rowGrid}>
                        <input type="hidden" name={`itemId${i}`} value={r.itemId} />
                        <span style={{ fontSize: 13, textAlign: "center" }}>{i}</span>
                        <input
                          className="input"
                          name={`itemName${i}`}
                          list="mbp-req-items"
                          aria-label={`Barang ${i}`}
                          value={r.name}
                          autoComplete="off"
                          placeholder="Pilih dari gudang atau ketik nama barang"
                          onChange={(e) => {
                            const v = e.target.value;
                            const it = items.find((x) => x.name.toLowerCase() === v.trim().toLowerCase());
                            if (it) updateRow(r.key, { itemId: it.id, name: it.name, unit: it.unit });
                            else updateRow(r.key, { itemId: "", name: v });
                            setError("");
                          }}
                        />
                        <input className="input" name={`unit${i}`} aria-label={`Satuan ${i}`} value={r.unit} readOnly={!!g} onChange={(e) => updateRow(r.key, { unit: e.target.value })} placeholder="Satuan" />
                        <input className="input" aria-label={`Stok ${i}`} name={`stock${i}`} type="number" min={0} value={r.stock} onChange={(e) => updateRow(r.key, { stock: Math.max(0, parseInt(e.target.value, 10) || 0) })} />
                        <input className="input" aria-label={`Jumlah ${i}`} name={`qty${i}`} type="number" min={1} value={r.qty} onChange={(e) => updateRow(r.key, { qty: Math.max(1, parseInt(e.target.value, 10) || 1) })} />
                        {showCost && (g ? <span /> : <RupiahInput name={`cost${i}`} defaultValue={0} onValueChange={(v) => updateRow(r.key, { cost: v })} placeholder="0" />)}
                        <input className="input" aria-label={`Remarks ${i}`} name={`note${i}`} value={r.note} onChange={(e) => updateRow(r.key, { note: e.target.value })} placeholder="Kondisi / alasan" />
                        {rows.length > 1 ? <button type="button" className="btn btn-ghost" onClick={() => removeRow(r.key)} aria-label={`Hapus barang ${i}`}>&times;</button> : <span />}
                      </div>
                    );
                  })}
                </div>
                </div>
                  <button type="button" className="btn btn-ghost" style={{ marginTop: 6 }} onClick={addRow}>+ Tambah barang</button>
                {!hidePrice && filledRows.length > 0 && (
                  <p style={{ fontSize: 13, margin: "var(--space-2) 0 0" }}>Total nilai (cost): <strong>{formatRp(totalCost)}</strong> — harga jual ke klien ditentukan nanti saat dibuat MBP.</p>
                )}
              </div>

              {lockedRequesterName ? (
                <div className="field" style={{ marginBottom: 0 }}>
                  <label>Nama peminta</label>
                  <div className="input" style={{ display: "flex", alignItems: "center", opacity: 0.7 }}>{lockedRequesterName}</div>
                  <input type="hidden" name="requesterName" value={requesterName} />
                </div>
              ) : (
                <div className="field" style={{ marginBottom: 0 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                    <label htmlFor="mbp-req-requester" style={{ marginBottom: 0 }}>Atas permintaan</label>
                    {employees.length > 0 && (
                      <div className="seg" role="radiogroup">
                        <label className="seg-opt"><input type="radio" checked={requesterMode === "pilih"} onChange={() => setRequesterMode("pilih")} /> Pilih karyawan</label>
                        <label className="seg-opt"><input type="radio" checked={requesterMode === "manual"} onChange={() => setRequesterMode("manual")} /> Isi manual</label>
                      </div>
                    )}
                  </div>
                  {requesterMode === "pilih" ? (
                    <EmployeeCombobox employees={employees} name="_requesterEmployee" id="mbp-req-requester" value={requesterEmployeeId} onChange={setRequesterEmployeeId} />
                  ) : (
                    <input className="input" id="mbp-req-requester" value={requesterManualName} onChange={(e) => setRequesterManualName(e.target.value)} placeholder="Nama pemohon" />
                  )}
                  <input type="hidden" name="requesterName" value={requesterName} />
                </div>
              )}

              {error && <p style={{ color: "var(--color-danger)", fontSize: 13, margin: 0 }}>{error}</p>}
              <div className="dialog-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>Batal</button>
                <button type="submit" className="btn btn-primary" disabled={pending || !canSubmit || !requesterName}>{pending ? "Menyimpan…" : "Ajukan permintaan"}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
