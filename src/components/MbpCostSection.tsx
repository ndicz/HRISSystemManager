"use client";

import { formatRp } from "@/lib/payroll";
import { mbpBudget, extraCostLabel, type MbpExtraCost, type MbpDiscount } from "@/lib/mbpValue";
import { RupiahInput } from "@/components/RupiahInput";

export type MbpExtraRow = MbpExtraCost & { key: number };
let nextKey = 1000;
export const keyedExtras = (xs: MbpExtraCost[]): MbpExtraRow[] => xs.map((x) => ({ ...x, key: nextKey++ }));

// The cost lines under the items: as many biaya lain-lain as needed, each
// named by the user and either a % of the item total (DLL 10%) or a fixed
// amount (Ongkir) — none by default — and an optional tax percentage.
export function MbpCostSection({
  rows, extras, setExtras, pricing,
}: {
  rows: { qty: number; cost: number; otherCost?: number }[];
  extras: MbpExtraRow[]; setExtras: (v: MbpExtraRow[]) => void;
  // Diskon and pajak belong to the penawaran only — passed by the Cek & ACC
  // dialog, left out on the MBP form.
  pricing?: {
    withPpn: boolean; setWithPpn: (v: boolean) => void;
    ppnPercent: number; setPpnPercent: (v: number) => void;
    discount: MbpDiscount; setDiscount: (v: MbpDiscount) => void;
  };
}) {
  const withPpn = !!pricing?.withPpn;
  const ppnPercent = pricing?.ppnPercent ?? 0;
  const discount = pricing?.discount ?? { kind: "percent" as const, value: 0 };
  const b = mbpBudget(rows, 0, 0, extras, withPpn ? ppnPercent : 0, discount);
  const line: React.CSSProperties = { display: "grid", gridTemplateColumns: "minmax(160px,1fr) 80px 150px 32px", gap: 6, alignItems: "center" };
  const patch = (key: number, p: Partial<MbpExtraRow>) => setExtras(extras.map((y) => (y.key === key ? { ...y, ...p } : y)));
  return (
    <div className="field" style={{ marginBottom: 0 }}>
      <label>Biaya lain-lain</label>
      {/* the older fixed fields are folded into the lines below */}
      <input type="hidden" name="ongkir" value={0} />
      <input type="hidden" name="dllPercent" value={0} />
      <div style={{ display: "grid", gap: 6, maxWidth: 600 }}>
        {extras.length === 0 && <span className="text-muted" style={{ fontSize: 13 }}>Belum ada biaya lain-lain.</span>}
        {extras.map((x, j) => (
          <div key={x.key} style={line}>
            <input className="input" name={`extraLabel${j + 1}`} aria-label={`Nama biaya ${j + 1}`} value={x.label} placeholder="Nama biaya, mis. Ongkir / DLL" onChange={(e) => patch(x.key, { label: e.target.value })} />
            <select className="input" name={`extraKind${j + 1}`} aria-label={`Jenis biaya ${j + 1}`} value={x.kind} onChange={(e) => patch(x.key, { kind: e.target.value === "amount" ? "amount" : "percent", value: 0 })}>
              <option value="percent">%</option>
              <option value="amount">Rp</option>
            </select>
            {x.kind === "amount" ? (
              <RupiahInput key={`a${x.key}`} name={`extraValue${j + 1}`} defaultValue={x.value} placeholder="0" onValueChange={(v) => patch(x.key, { value: v })} />
            ) : (
              <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <input className="input" name={`extraValue${j + 1}`} aria-label={`Persen biaya ${j + 1}`} type="number" min={0} step="0.1" value={x.value} onChange={(e) => patch(x.key, { value: Math.max(0, parseFloat(e.target.value) || 0) })} />
                <span style={{ fontSize: 13 }}>%</span>
              </span>
            )}
            <button type="button" className="btn btn-ghost" aria-label={`Hapus biaya ${j + 1}`} onClick={() => setExtras(extras.filter((y) => y.key !== x.key))}>&times;</button>
          </div>
        ))}
        <button type="button" className="btn btn-ghost" style={{ justifySelf: "start" }} onClick={() => setExtras([...extras, { key: nextKey++, label: "", kind: "percent", value: 0 }])}>+ Tambah biaya</button>
        {pricing && (
          <>
            <div style={line}>
              <span style={{ fontSize: 13 }}>Diskon</span>
              <select className="input" name="discountKind" aria-label="Jenis diskon" value={discount.kind} onChange={(e) => pricing.setDiscount({ kind: e.target.value === "amount" ? "amount" : "percent", value: 0 })}>
                <option value="percent">%</option>
                <option value="amount">Rp</option>
              </select>
              {discount.kind === "amount" ? (
                <RupiahInput key="disc-amount" name="discountValue" defaultValue={discount.value} placeholder="0" onValueChange={(v) => pricing.setDiscount({ kind: "amount", value: v })} />
              ) : (
                <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <input className="input" name="discountValue" aria-label="Persen diskon" type="number" min={0} max={100} step="0.1" value={discount.value} onChange={(e) => pricing.setDiscount({ kind: "percent", value: Math.min(100, Math.max(0, parseFloat(e.target.value) || 0)) })} />
                  <span style={{ fontSize: 13 }}>%</span>
                </span>
              )}
              <span />
            </div>
            <div style={line}>
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, margin: 0 }}>
                <input type="checkbox" checked={withPpn} onChange={(e) => pricing.setWithPpn(e.target.checked)} style={{ width: "auto" }} />
                PPN
              </label>
              <span />
              <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <input className="input" type="number" min={0} value={ppnPercent} disabled={!withPpn} onChange={(e) => pricing.setPpnPercent(Math.max(0, parseInt(e.target.value, 10) || 0))} />
                <span style={{ fontSize: 13 }}>%</span>
              </span>
              <span />
            </div>
            {withPpn && <input type="hidden" name="withPpn" value="on" />}
            <input type="hidden" name="ppnPercent" value={ppnPercent} />
          </>
        )}
      </div>
      <div style={{ fontSize: 13, display: "grid", gap: 3, marginTop: "var(--space-2)", padding: "var(--space-3)", background: "color-mix(in srgb, var(--color-text) 4%, transparent)", borderRadius: "var(--radius-md)", maxWidth: 600 }}>
        <Row label="Total barang" v={b.total} />
        {b.lines.map((x, j) => <Row key={j} label={extraCostLabel(x)} v={x.amount} />)}
        {b.discount > 0 && (
          <>
            <Row label="Harga sebelum diskon" v={b.beforeDiscount} />
            <Row label={discount.kind === "percent" ? `Diskon ${discount.value}%` : "Diskon"} v={-b.discount} />
            <Row label="Harga setelah diskon" v={b.afterDiscount} />
          </>
        )}
        {withPpn && <Row label={`PPN ${ppnPercent}%`} v={b.tax} />}
        <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700 }}><span>Grand Total</span><span>{formatRp(b.grand)}</span></div>
      </div>
    </div>
  );
}

function Row({ label, v }: { label: string; v: number }) {
  return <div style={{ display: "flex", justifyContent: "space-between" }}><span className="text-muted">{label}</span><span>{formatRp(v)}</span></div>;
}
