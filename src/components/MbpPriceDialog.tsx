"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setMbpPrices } from "@/app/(app)/mbp/actions";
import { formatRp } from "@/lib/payroll";
import { RupiahInput } from "@/components/RupiahInput";
import { formatActionError } from "@/lib/errors";

type Item = { id?: string; desc: string; unit?: string | null; qty: number; cost: number; price: number };

// Penawaran stage: harga penawaran per item (what the client is quoted),
// next to the harga MBP behind it, with a quick "markup %" fill.
export function MbpPriceDialog({ mbpId, mbpNo, items, withPpn, ppnPercent, onSuccess }: {
  mbpId: string; mbpNo: string; items: Item[]; withPpn: boolean; ppnPercent: number; onSuccess?: () => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [prices, setPrices] = useState<number[]>([]);
  const [markup, setMarkup] = useState(20);
  const [ver, setVer] = useState(0); // re-mounts the Rupiah inputs after a bulk fill
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const empty = items.every((i) => !i.price);

  function openDialog() {
    setPrices(items.map((i) => i.price));
    setError("");
    setOpen(true);
  }
  function fillMarkup() {
    setPrices(items.map((i) => Math.round(i.cost * (1 + markup / 100))));
    setVer((v) => v + 1);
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
      <button type="button" className={empty ? "btn btn-primary" : "btn btn-ghost"} onClick={openDialog}>Isi harga</button>
      {open && (
        <div className="dialog-backdrop" onClick={() => setOpen(false)}>
          <div className="dialog" style={{ width: "min(900px, 96vw)", maxHeight: "92vh", overflowY: "auto" }} onClick={(e) => e.stopPropagation()}>
            <div className="dialog-title">Harga penawaran &mdash; {mbpNo}</div>
            <div style={{ display: "grid", gap: "var(--space-3)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, flexWrap: "wrap" }}>
                <span>Isi semua dari harga MBP + markup</span>
                <input className="input" type="number" min={0} aria-label="Markup persen" value={markup} onChange={(e) => setMarkup(Math.max(0, parseFloat(e.target.value) || 0))} style={{ maxWidth: 90 }} />
                <span>%</span>
                <button type="button" className="btn btn-ghost" onClick={fillMarkup}>Terapkan</button>
              </div>
              <div style={{ overflowX: "auto" }}>
                <div style={{ display: "grid", gap: 6, minWidth: 680 }}>
                  <div style={{ ...grid, fontSize: 11, opacity: 0.7 }}>
                    <span>No</span><span>Barang</span><span>Vol</span><span style={{ textAlign: "right" }}>Harga MBP</span><span>Harga penawaran</span><span style={{ textAlign: "right" }}>Jumlah</span>
                  </div>
                  {items.map((it, k) => (
                    <div key={`${ver}-${k}`} style={grid}>
                      <span style={{ fontSize: 13, textAlign: "center" }}>{k + 1}</span>
                      <span style={{ fontSize: 13 }}>{it.desc}{it.unit ? <span className="text-muted"> ({it.unit})</span> : null}</span>
                      <span style={{ fontSize: 13 }}>{it.qty}</span>
                      <span style={{ fontSize: 13, textAlign: "right" }} className="text-muted">{formatRp(it.cost)}</span>
                      <RupiahInput name={`penawaran${k}`} defaultValue={prices[k] ?? 0} placeholder="0" onValueChange={(v) => setPrices((p) => p.map((x, j) => (j === k ? v : x)))} />
                      <span style={{ fontSize: 13, textAlign: "right" }}>{formatRp(it.qty * (prices[k] ?? 0))}</span>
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
                <button type="button" className="btn btn-primary" disabled={pending} onClick={save}>{pending ? "Menyimpan…" : "Simpan harga"}</button>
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
