"use client";

import { formatRp } from "@/lib/payroll";
import { RupiahInput } from "@/components/RupiahInput";

// One MBP item per line, like the budgeting plan sheet. priceRev only
// increments when the price is set from the markup % — bumping it remounts
// the price input so it shows the new value; plain typing never touches it.
export type MbpItemRow = {
  rowId: number; desc: string; spec: string; unit: string; otherCost: number;
  qty: number; cost: number; price: number; priceRev: number; sourceRequestId: string | null;
};

function markupPercentOf(cost: number, price: number): number {
  if (cost <= 0) return 0;
  return Math.round(((price - cost) / cost) * 100);
}

const gridOf = (locked: boolean): React.CSSProperties => ({
  display: "grid", gap: 6, alignItems: "center",
  gridTemplateColumns: locked
    ? "24px minmax(150px,2fr) 70px 50px 115px 105px 64px 115px 100px 28px"
    : "24px minmax(150px,2fr) minmax(110px,1.4fr) 70px 60px 115px 105px 64px 115px 100px 28px",
});

export function MbpItemRows({
  rows, updateRow, removeRow, addRow, locked = false,
}: {
  // Items that came from a request follow the request exactly — name,
  // unit and volume are shown, not edited; only the prices are filled in.
  // They can be removed, but nothing can be added.
  locked?: boolean;
  rows: MbpItemRow[];
  updateRow: (rowId: number, patch: Partial<MbpItemRow>) => void;
  removeRow: (rowId: number) => void;
  addRow: () => void;
}) {
  const GRID = gridOf(locked);
  return (
    <div className="field" style={{ marginBottom: 0 }}>
      <label>Item</label>
      <div style={{ overflowX: "auto" }}>
        <div style={{ display: "grid", gap: 6, minWidth: locked ? 860 : 980 }}>
          <div style={{ ...GRID, fontSize: 11, opacity: 0.7 }}>
            <span>No</span><span>Barang</span>{!locked && <span>Spesifikasi</span>}<span>Satuan</span><span>Vol</span>
            <span>Harga asli</span><span>Biaya lain</span><span>Markup %</span><span>Harga jual</span><span style={{ textAlign: "right" }}>Jumlah asli</span><span />
          </div>
          {rows.map((row, idx) => {
            const i = idx + 1;
            return (
              <div key={row.rowId} style={GRID}>
                <span style={{ fontSize: 13, textAlign: "center" }}>{i}</span>
                {locked ? (
                  <>
                    <span style={{ fontSize: 13 }}>{row.desc}</span>
                    <span style={{ fontSize: 13 }}>{row.unit}</span>
                    <span style={{ fontSize: 13 }}>{row.qty}</span>
                    <input type="hidden" name={`desc${i}`} value={row.desc} />
                    <input type="hidden" name={`spec${i}`} value={row.spec} />
                    <input type="hidden" name={`unit${i}`} value={row.unit} />
                    <input type="hidden" name={`qty${i}`} value={row.qty} />
                  </>
                ) : (
                  <>
                    <input className="input" name={`desc${i}`} aria-label={`Barang ${i}`} value={row.desc} onChange={(e) => updateRow(row.rowId, { desc: e.target.value })} placeholder="Nama barang" />
                    <input className="input" name={`spec${i}`} aria-label={`Spesifikasi ${i}`} value={row.spec} onChange={(e) => updateRow(row.rowId, { spec: e.target.value })} placeholder="Spesifikasi" />
                    <input className="input" name={`unit${i}`} aria-label={`Satuan ${i}`} value={row.unit} onChange={(e) => updateRow(row.rowId, { unit: e.target.value })} placeholder="Satuan" />
                    <input className="input" name={`qty${i}`} aria-label={`Volume ${i}`} type="number" min={1} value={row.qty} onChange={(e) => updateRow(row.rowId, { qty: Math.max(1, parseInt(e.target.value, 10) || 1) })} />
                  </>
                )}
                <RupiahInput name={`cost${i}`} defaultValue={row.cost} placeholder="0" onValueChange={(v) => updateRow(row.rowId, { cost: v })} />
                <RupiahInput name={`otherCost${i}`} defaultValue={row.otherCost} placeholder="0" onValueChange={(v) => updateRow(row.rowId, { otherCost: v })} />
                <input
                  className="input"
                  aria-label={`Markup ${i}`}
                  type="number"
                  inputMode="numeric"
                  disabled={row.cost <= 0}
                  title={row.cost <= 0 ? "Isi harga asli dulu" : undefined}
                  value={row.price > 0 ? markupPercentOf(row.cost, row.price) : ""}
                  placeholder="0"
                  onChange={(e) => {
                    const pct = parseInt(e.target.value, 10) || 0;
                    updateRow(row.rowId, { price: Math.round(row.cost * (1 + pct / 100)), priceRev: row.priceRev + 1 });
                  }}
                />
                <RupiahInput key={`price-${row.rowId}-${row.priceRev}`} name={`price${i}`} defaultValue={row.price} placeholder="0" onValueChange={(v) => updateRow(row.rowId, { price: v })} />
                <span style={{ fontSize: 13, textAlign: "right" }}>{formatRp(row.qty * row.cost + row.otherCost)}</span>
                <button type="button" className="btn btn-ghost" onClick={() => removeRow(row.rowId)} disabled={rows.length <= 1} aria-label={`Hapus barang ${i}`}>&times;</button>
                {row.sourceRequestId && <input type="hidden" name={`sourceRequestId${i}`} value={row.sourceRequestId} />}
              </div>
            );
          })}
        </div>
      </div>
      {!locked && <button type="button" className="btn btn-ghost" onClick={addRow} style={{ marginTop: 6 }}>+ Tambah barang</button>}
    </div>
  );
}
