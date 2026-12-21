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

// A saved, not-yet-submitted requisition being continued.
export type MbpRequestDraft = {
  draftKey: string; projectTitle: string; requesterName: string;
  rows: { itemName: string; unit: string; qty: number; cost: number; note: string | null }[];
};

export const draftOf = (rows: { draftKey?: string | null; projectTitle?: string | null; requesterName: string; itemName: string; unit: string; qty: number; cost: number; note: string | null }[]): MbpRequestDraft => ({
  draftKey: rows[0]?.draftKey ?? "",
  projectTitle: rows[0]?.projectTitle ?? "",
  requesterName: rows[0]?.requesterName ?? "",
  rows: rows.map((r) => ({ itemName: r.itemName, unit: r.unit, qty: r.qty, cost: r.cost, note: r.note })),
});

export function MbpRequestForm({
  employees, lockedRequesterName, onSuccess, draft,
}: {
  draft?: MbpRequestDraft;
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
  type Row = { key: number; itemId: string; name: string; unit: string; qty: number; cost: number; note: string };
  const blankRow = (key: number): Row => ({ key, itemId: "", name: "", unit: "", qty: 1, cost: 0, note: "" });
  const draftRows = (): Row[] => draft?.rows.length
    ? draft.rows.map((r, k) => ({ key: k + 1, itemId: "", name: r.itemName, unit: r.unit, qty: r.qty, cost: r.cost, note: r.note ?? "" }))
    : [blankRow(1)];
  const [rows, setRows] = useState<Row[]>(draftRows);
  const [nextKey, setNextKey] = useState((draft?.rows.length ?? 1) + 1);
  const updateRow = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const listRef = useRef<HTMLDivElement>(null);
  // a newly added row lands at the bottom of the scrolling list — bring it into view
  const addRow = () => {
    setRows((rs) => [...rs, blankRow(nextKey)]); setNextKey((k) => k + 1);
    requestAnimationFrame(() => listRef.current?.scrollTo({ top: listRef.current.scrollHeight }));
  };
  const removeRow = (key: number) => setRows((rs) => (rs.length > 1 ? rs.filter((r) => r.key !== key) : rs));

  const [requesterMode, setRequesterMode] = useState<"pilih" | "manual">(employees.length > 0 && !draft ? "pilih" : "manual");
  const [requesterEmployeeId, setRequesterEmployeeId] = useState("");
  const [requesterManualName, setRequesterManualName] = useState(draft?.requesterName ?? "");
  const requesterName = lockedRequesterName ?? (requesterMode === "pilih" ? (employees.find((e) => e.id === requesterEmployeeId)?.name ?? "") : requesterManualName);

  const [siteName, setSiteName] = useState(draft?.projectTitle ?? "");

  const filledRows = rows.filter((r) => r.name.trim());
  const totalCost = filledRows.reduce((sum, r) => sum + r.qty * r.cost, 0);
  const canSubmit = !!siteName.trim() && filledRows.length > 0;
  const canDraft = filledRows.length > 0;
  // A field requester submits what they need, not what it costs — cost/
  // markup is office business, decided later at ACC/MBP-building time.
  const hidePrice = !!lockedRequesterName;
  const showCost = !hidePrice;
  const rowGrid: React.CSSProperties = {
    display: "grid", gap: 6, alignItems: "center",
    gridTemplateColumns: `28px minmax(240px,3fr) 80px 72px ${showCost ? "120px " : ""}minmax(140px,1.3fr) 32px`,
  };

  function resetFields() {
    setRows([blankRow(1)]); setNextKey(2); 
    setRequesterEmployeeId(""); setRequesterManualName("");
    setSiteName("");
  }

  async function handleSubmit(formData: FormData) {
    setPending(true);
    setError("");
    try {
      await addMbpRequest(formData);
      setOpen(false);
      if (!draft) {
        formRef.current?.reset();
        resetFields();
        setFormKey((k) => k + 1);
      }
      if (onSuccess) onSuccess(); else router.refresh();
    } catch (err) {
      setError(formatActionError(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      {draft
        ? <button type="button" className="btn btn-ghost" onClick={() => setOpen(true)}>Lanjutkan</button>
        : <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>+ Permintaan barang</button>}
      {open && (
        <div className="dialog-backdrop" onClick={() => setOpen(false)}>
          <div className="dialog" style={{ maxWidth: 1040, width: "96vw", maxHeight: "92vh", overflowY: "auto" }} onClick={(e) => e.stopPropagation()}>
            <div className="dialog-title">Form permintaan barang (Requisition){draft ? " — Draft" : ""}</div>
            <form key={formKey} ref={formRef} onSubmit={(e) => submitForm(e, handleSubmit)} style={{ display: "grid", gap: "var(--space-3)" }}>
              {draft && <input type="hidden" name="draftKey" value={draft.draftKey} />}
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="mbp-req-title">Nama project</label>
                <input className="input" id="mbp-req-title" value={siteName} onChange={(e) => setSiteName(e.target.value)} placeholder="mis. RSCK, Panti Rapih, Borromeus" />
                <input type="hidden" name="projectTitle" value={siteName} />
                <input type="hidden" name="siteName" value={siteName} />
              </div>

              <div className="field" style={{ marginBottom: 0 }}>
                <label>Barang yang diminta</label>
                <div className="row-list" ref={listRef}>
                <div style={{ display: "grid", gap: 6, minWidth: showCost ? 760 : 640 }}>
                  <div className="row-list-head" style={{ ...rowGrid, fontSize: 11 }}>
                    <span>No</span><span>Barang</span><span>Satuan</span><span>Jumlah</span>
                    {showCost && <span>Harga</span>}<span>Remarks</span><span />
                  </div>
                  {rows.map((r, idx) => {
                    const i = idx + 1;
                    return (
                      <div key={r.key} style={rowGrid}>
                        <span style={{ fontSize: 13, textAlign: "center" }}>{i}</span>
                        <input className="input" name={`itemName${i}`} aria-label={`Barang ${i}`} value={r.name} autoComplete="off" placeholder="Nama / deskripsi barang" onChange={(e) => { updateRow(r.key, { name: e.target.value }); setError(""); }} />
                        <input className="input" name={`unit${i}`} aria-label={`Satuan ${i}`} value={r.unit} onChange={(e) => updateRow(r.key, { unit: e.target.value })} placeholder="Satuan" />
                        <input className="input" aria-label={`Jumlah ${i}`} name={`qty${i}`} type="number" min={1} value={r.qty} onChange={(e) => updateRow(r.key, { qty: Math.max(1, parseInt(e.target.value, 10) || 1) })} />
                        {showCost && <RupiahInput name={`cost${i}`} defaultValue={r.cost} onValueChange={(v) => updateRow(r.key, { cost: v })} placeholder="0" />}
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
                <button type="submit" name="intent" value="draft" className="btn btn-secondary" disabled={pending || !canDraft || !requesterName}>Simpan draft</button>
                <button type="submit" name="intent" value="submit" className="btn btn-primary" disabled={pending || !canSubmit || !requesterName}>{pending ? "Menyimpan…" : "Ajukan permintaan"}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
