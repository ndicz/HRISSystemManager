"use client";

import { formatRp } from "@/lib/payroll";
import { mbpBudget, type MbpExtraCost } from "@/lib/mbpValue";
import { RupiahInput } from "@/components/RupiahInput";

// The cost lines under the items: ongkir, any number of biaya lain-lain as
// a percentage of the item total (none by default — "DLL 10%" is one of
// them), and an optional tax percentage.
export function MbpCostSection({
  rows, ongkir, setOngkir, extras, setExtras, withPpn, setWithPpn, ppnPercent, setPpnPercent,
}: {
  rows: { qty: number; cost: number; otherCost?: number }[];
  ongkir: number; setOngkir: (v: number) => void;
  extras: (MbpExtraCost & { key: number })[]; setExtras: (v: (MbpExtraCost & { key: number })[]) => void;
  withPpn: boolean; setWithPpn: (v: boolean) => void;
  ppnPercent: number; setPpnPercent: (v: number) => void;
}) {
  const b = mbpBudget(rows, ongkir, 0, extras, withPpn ? ppnPercent : 0);
  const line: React.CSSProperties = { display: "grid", gridTemplateColumns: "minmax(160px,1fr) 120px 32px", gap: 6, alignItems: "center" };
  return (
    <div className="field" style={{ marginBottom: 0 }}>
      <label>Biaya lain-lain</label>
      <div style={{ display: "grid", gap: 6, maxWidth: 560 }}>
        <div style={line}>
          <span style={{ fontSize: 13 }}>Ongkir</span>
          <RupiahInput name="ongkir" defaultValue={ongkir} placeholder="0" onValueChange={setOngkir} />
          <span />
        </div>
        <input type="hidden" name="dllPercent" value={0} />
        {extras.map((x, j) => (
          <div key={x.key} style={line}>
            <input className="input" name={`extraLabel${j + 1}`} aria-label={`Nama biaya ${j + 1}`} value={x.label} placeholder="Nama biaya, mis. DLL" onChange={(e) => setExtras(extras.map((y) => (y.key === x.key ? { ...y, label: e.target.value } : y)))} />
            <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <input className="input" name={`extraPercent${j + 1}`} aria-label={`Persen biaya ${j + 1}`} type="number" min={0} step="0.1" value={x.percent} onChange={(e) => setExtras(extras.map((y) => (y.key === x.key ? { ...y, percent: Math.max(0, parseFloat(e.target.value) || 0) } : y)))} />
              <span style={{ fontSize: 13 }}>%</span>
            </span>
            <button type="button" className="btn btn-ghost" aria-label={`Hapus biaya ${j + 1}`} onClick={() => setExtras(extras.filter((y) => y.key !== x.key))}>&times;</button>
          </div>
        ))}
        <button type="button" className="btn btn-ghost" style={{ justifySelf: "start" }} onClick={() => setExtras([...extras, { key: Date.now(), label: "", percent: 0 }])}>+ Tambah biaya</button>
        <div style={line}>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, margin: 0 }}>
            <input type="checkbox" checked={withPpn} onChange={(e) => setWithPpn(e.target.checked)} style={{ width: "auto" }} />
            Pajak
          </label>
          <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <input className="input" type="number" min={0} value={ppnPercent} disabled={!withPpn} onChange={(e) => setPpnPercent(Math.max(0, parseInt(e.target.value, 10) || 0))} />
            <span style={{ fontSize: 13 }}>%</span>
          </span>
          <span />
        </div>
        {withPpn && <input type="hidden" name="withPpn" value="on" />}
        <input type="hidden" name="ppnPercent" value={ppnPercent} />
      </div>
      <div style={{ fontSize: 13, display: "grid", gap: 3, marginTop: "var(--space-2)", padding: "var(--space-3)", background: "color-mix(in srgb, var(--color-text) 4%, transparent)", borderRadius: "var(--radius-md)", maxWidth: 560 }}>
        <Row label="Total barang" v={b.total} />
        {ongkir > 0 && <Row label="Ongkir" v={ongkir} />}
        {b.lines.map((x, j) => <Row key={j} label={`${x.label || "Biaya lain"} ${x.percent}%`} v={x.amount} />)}
        {withPpn && <Row label={`Pajak ${ppnPercent}%`} v={b.tax} />}
        <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700 }}><span>Grand Total</span><span>{formatRp(b.grand)}</span></div>
      </div>
    </div>
  );
}

function Row({ label, v }: { label: string; v: number }) {
  return <div style={{ display: "flex", justifyContent: "space-between" }}><span className="text-muted">{label}</span><span>{formatRp(v)}</span></div>;
}
