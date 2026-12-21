"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setMbpPrices } from "@/app/(app)/mbp/actions";
import { formatRp } from "@/lib/payroll";
import { RupiahInput } from "@/components/RupiahInput";
import { formatActionError } from "@/lib/errors";

type Item = { id?: string; desc: string; unit?: string | null; qty: number; cost: number; price: number };

// Penawaran stage: Marketing checks the harga MBP Jibal entered. Every
// harga penawaran starts at the harga MBP — if it's fine, just ACC it as
// is; if not, change the prices that need changing, then ACC.
export function MbpPriceDialog({ mbpId, mbpNo, items, withPpn, ppnPercent, onSuccess }: {
  mbpId: string; mbpNo: string; items: Item[]; withPpn: boolean; ppnPercent: number; onSuccess?: () => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [prices, setPrices] = useState<number[]>([]);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const empty = items.every((i) => !i.price);

  function openDialog() {
    setPrices(items.map((i) => i.price || i.cost));
    setError("");
    setOpen(true);
  }
  function save() {
    setError("");
    start(async () => {
      try {
        await setMbpPrices(mbpId, items.map((i, k) => ({ itemId: i.id ?? "", price: prices[k] ?? 0 })));
        setOpen(false);
        if (onSuccess) onSuccess(); else router.refresh();
      } catch (err) {
        setError(formatActionError(err));
      }
    });
  }

  const subtotal = items.reduce((s, i, k) => s + i.qty * (prices[k] ?? 0), 0);
  const modal = items.reduce((s, i) => s + i.qty * i.cost, 0);
  const ppn = withPpn ? Math.round((subtotal * ppnPercent) / 100) : 0;
  const grid: React.CSSProperties = { display: "grid", gridTemplateColumns: "24px minmax(160px,1.6fr) 60px 120px 150px 120px", gap: 6, alignItems: "center" };

  return (
    <>
      <button type="button" className={empty ? "btn btn-primary" : "btn btn-ghost"} onClick={openDialog}>{empty ? "Cek & ACC harga" : "Ubah harga"}</button>
      {open && (
        <div className="dialog-backdrop" onClick={() => setOpen(false)}>
          <div className="dialog" style={{ width: "min(900px, 96vw)", maxHeight: "92vh", overflowY: "auto" }} onClick={(e) => e.stopPropagation()}>
            <div className="dialog-title">Cek harga MBP &mdash; {mbpNo}</div>
            <div style={{ display: "grid", gap: "var(--space-3)" }}>
              <p style={{ fontSize: 13, margin: 0 }} className="text-muted">
                Harga penawaran awalnya sama dengan harga MBP. Kalau sudah OK, langsung ACC. Kalau belum, ubah harganya dulu.
              </p>
              <div style={{ overflowX: "auto" }}>
                <div style={{ display: "grid", gap: 6, minWidth: 680 }}>
                  <div style={{ ...grid, fontSize: 11, opacity: 0.7 }}>
                    <span>No</span><span>Barang</span><span>Vol</span><span style={{ textAlign: "right" }}>Harga MBP</span><span>Harga penawaran</span><span style={{ textAlign: "right" }}>Jumlah</span>
                  </div>
                  {items.map((it, k) => (
                    <div key={k} style={grid}>
                      <span style={{ fontSize: 13, textAlign: "center" }}>{k + 1}</span>
                      <span style={{ fontSize: 13 }}>{it.desc}{it.unit ? <span className="text-muted"> ({it.unit})</span> : null}</span>
                      <span style={{ fontSize: 13 }}>{it.qty}</span>
                      <span style={{ fontSize: 13, textAlign: "right" }} className="text-muted">{formatRp(it.cost)}</span>
                      <RupiahInput name={`penawaran${k}`} defaultValue={prices[k] ?? 0} placeholder="0" onValueChange={(v) => setPrices((p) => p.map((x, j) => (j === k ? v : x)))} />
                      <span style={{ fontSize: 13, textAlign: "right" }}>
                        {formatRp(it.qty * (prices[k] ?? 0))}
                        {(prices[k] ?? 0) !== it.cost && <span style={{ display: "block", fontSize: 11 }} className="text-muted">diubah</span>}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              <div style={{ fontSize: 13, display: "grid", gap: 3, padding: "var(--space-3)", background: "color-mix(in srgb, var(--color-text) 4%, transparent)", borderRadius: "var(--radius-md)", maxWidth: 420, justifySelf: "end", width: "100%" }}>
                <Row label="Subtotal penawaran" v={subtotal} />
                {withPpn && <Row label={`PPN ${ppnPercent}%`} v={ppn} />}
                <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700 }}><span>Total penawaran</span><span>{formatRp(subtotal + ppn)}</span></div>
                <Row label="Harga MBP (barang)" v={modal} />
                <div style={{ display: "flex", justifyContent: "space-between", color: subtotal - modal < 0 ? "var(--color-danger)" : undefined }}><span>Selisih</span><span>{formatRp(subtotal - modal)}</span></div>
              </div>
              {error && <p style={{ color: "var(--color-danger)", fontSize: 13, margin: 0 }}>{error}</p>}
              <div className="dialog-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>Batal</button>
                <button type="button" className="btn btn-primary" disabled={pending} onClick={save}>{pending ? "Menyimpan…" : "ACC harga"}</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function Row({ label, v }: { label: string; v: number }) {
  return <div style={{ display: "flex", justifyContent: "space-between" }}><span className="text-muted">{label}</span><span>{formatRp(v)}</span></div>;
}
