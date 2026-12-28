"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatRp } from "@/lib/payroll";
import { formatActionError } from "@/lib/errors";
import { RupiahInput } from "@/components/RupiahInput";
import { submitForm } from "@/lib/submitForm";
import { MBP_STATUS_LABEL } from "@/lib/mbpValue";

// One side of an MBP document's figures (selling price OR cost, never both),
// so whoever fills it can't work out the margin. `value` is that one side.
export type MbpValueDoc = {
  id: string;
  mbpNo: string;
  client: string;
  jobTitle: string;
  status: string;
  locked: boolean;
  items: { id: string; desc: string; qty: number; value: number }[];
};

function totalOf(items: MbpValueDoc["items"]) {
  return items.reduce((s, i) => s + i.qty * i.value, 0);
}

function EditDialog({ doc, label, save }: { doc: MbpValueDoc; label: string; save: (id: string, fd: FormData) => Promise<void> }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [values, setValues] = useState<Record<string, number>>({});
  const live = doc.items.reduce((s, i) => s + i.qty * (values[i.id] ?? i.value), 0);

  async function handleSubmit(formData: FormData) {
    setError("");
    setPending(true);
    try {
      await save(doc.id, formData);
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(formatActionError(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <button type="button" className="btn btn-ghost" onClick={() => { setValues({}); setError(""); setOpen(true); }}>
        {doc.locked ? "Lihat" : "Isi / ubah"}
      </button>
      {open && (
        <div className="dialog-backdrop" onClick={() => setOpen(false)}>
          <div className="dialog" style={{ maxWidth: 640, width: "94vw" }} onClick={(e) => e.stopPropagation()}>
            <div className="dialog-title">{label} &mdash; {doc.mbpNo}</div>
            <p style={{ fontSize: 13, opacity: 0.7, margin: "0 0 var(--space-3)" }}>{doc.client} &middot; {doc.jobTitle}</p>
            <form onSubmit={(e) => submitForm(e, handleSubmit)} style={{ display: "grid", gap: "var(--space-3)" }}>
              <div style={{ maxHeight: "50vh", overflowY: "auto", display: "grid", gap: "var(--space-3)" }}>
                {doc.items.map((it) => (
                  <div key={it.id} className="field" style={{ marginBottom: 0 }}>
                    <label>{it.desc} <span className="text-muted">&times; {it.qty}</span></label>
                    {doc.locked ? (
                      <p style={{ margin: 0 }}>{formatRp(it.value)}</p>
                    ) : (
                      <RupiahInput name={`v-${it.id}`} defaultValue={it.value} placeholder="Harga satuan (Rp)" onValueChange={(v) => setValues((p) => ({ ...p, [it.id]: v }))} />
                    )}
                  </div>
                ))}
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 600, fontSize: 14 }}>
                <span>Total</span><span>{formatRp(live)}</span>
              </div>
              {doc.locked && <p style={{ fontSize: 12, opacity: 0.6, margin: 0 }}>Harganya sudah di-ACC atau dokumennya sudah selesai diproses, jadi hanya bisa dilihat.</p>}
              {error && <p style={{ color: "var(--color-danger)", fontSize: 13, margin: 0 }}>{error}</p>}
              <div className="dialog-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>Tutup</button>
                {!doc.locked && <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Menyimpan…" : "Simpan"}</button>}
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

export function MbpValueTable({ docs, label, save }: { docs: MbpValueDoc[]; label: string; save: (id: string, fd: FormData) => Promise<void> }) {
  if (docs.length === 0) return <p style={{ fontSize: 13, opacity: 0.6, margin: 0 }}>Belum ada dokumen MBP.</p>;
  return (
    <div style={{ overflowX: "auto" }}>
      <table className="table">
        <thead>
          <tr><th>No. Penawaran</th><th>Klien</th><th>Pekerjaan</th><th>Status</th><th>{label}</th><th></th></tr>
        </thead>
        <tbody>
          {docs.map((d) => {
            const total = totalOf(d.items);
            return (
              <tr key={d.id}>
                <td className="text-muted">{d.mbpNo}</td>
                <td>{d.client}</td>
                <td>{d.jobTitle}</td>
                <td><span className="tag tag-neutral">{MBP_STATUS_LABEL[d.status] ?? d.status}</span></td>
                <td>{total > 0 ? formatRp(total) : <span className="text-muted">Belum diisi</span>}</td>
                <td><EditDialog doc={d} label={label} save={save} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
