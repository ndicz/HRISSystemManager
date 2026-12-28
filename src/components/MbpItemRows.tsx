"use client";

import { useRef } from "react";

import { formatRp } from "@/lib/payroll";
import { RupiahInput } from "@/components/RupiahInput";

// One MBP item per line, like the budgeting plan sheet: only the price and
// other costs are filled in here. The selling price (price) belongs to the
// Penawaran stage and is only carried through unchanged.
export type MbpItemRow = {
  rowId: number; desc: string; spec: string; unit: string; note: string; otherCost: number;
  qty: number; cost: number; price: number; priceRev: number; sourceRequestId: string | null;
};


const gridOf = (locked: boolean): React.CSSProperties => ({
  display: "grid", gap: 6, alignItems: "center",
  gridTemplateColumns: locked
    ? "28px minmax(180px,1.8fr) 90px 70px minmax(220px,2fr) 150px 130px 32px"
    : "28px minmax(180px,2fr) 90px 70px minmax(200px,2fr) 150px 130px 32px",
});

export function MbpItemRows({
  rows, updateRow, removeRow, addRow, locked = false,
}: {
  // Items that came from a request follow the request exactly — name,
  // unit and volume are shown, not edited; the prices and keterangan are.
  // They can be removed, but nothing can be added.
  locked?: boolean;
  rows: MbpItemRow[];
  updateRow: (rowId: number, patch: Partial<MbpItemRow>) => void;
  removeRow: (rowId: number) => void;
  addRow: () => void;
}) {
  const GRID = gridOf(locked);
  const listRef = useRef<HTMLDivElement>(null);
  return (
    <div className="field" style={{ marginBottom: 0 }}>
      <label>Item</label>
      <div className="row-list" ref={listRef}>
        <div style={{ display: "grid", gap: 6, minWidth: locked ? 860 : 900 }}>
          <div className="row-list-head" style={{ ...GRID, fontSize: 15, fontWeight: 600 }}>
            <span>No</span><span>Barang</span><span>Satuan</span><span>Vol</span><span>Keterangan</span>
            <span>Harga</span><span style={{ textAlign: "right" }}>Jumlah</span><span />
          </div>
          {rows.map((row, idx) => {
            const i = idx + 1;
            return (
              <div key={row.rowId} style={GRID}>
                <span style={{ fontSize: 15, textAlign: "center" }}>{i}</span>
                {locked ? (
                  <>
                    <span style={{ fontSize: 15 }}>{row.desc}</span>
                    <span style={{ fontSize: 15 }}>{row.unit}</span>
                    <span style={{ fontSize: 15 }}>{row.qty}</span>
                    <input className="input" name={`note${i}`} aria-label={`Keterangan ${i}`} value={row.note} onChange={(e) => updateRow(row.rowId, { note: e.target.value })} placeholder="Catatan / link Tokopedia" />
                    <input type="hidden" name={`desc${i}`} value={row.desc} />
                    <input type="hidden" name={`spec${i}`} value={row.spec} />
                    <input type="hidden" name={`unit${i}`} value={row.unit} />
                    <input type="hidden" name={`qty${i}`} value={row.qty} />
                  </>
                ) : (
                  <>
                    <input className="input" name={`desc${i}`} aria-label={`Barang ${i}`} value={row.desc} onChange={(e) => updateRow(row.rowId, { desc: e.target.value })} placeholder="Nama barang" />
                    <input type="hidden" name={`spec${i}`} value={row.spec} />
                    <input className="input" name={`unit${i}`} aria-label={`Satuan ${i}`} value={row.unit} onChange={(e) => updateRow(row.rowId, { unit: e.target.value })} placeholder="Satuan" />
                    <input className="input" name={`qty${i}`} aria-label={`Volume ${i}`} type="number" min={1} value={row.qty} onChange={(e) => updateRow(row.rowId, { qty: Math.max(1, parseInt(e.target.value, 10) || 1) })} />
                    <input className="input" name={`note${i}`} aria-label={`Keterangan ${i}`} value={row.note} onChange={(e) => updateRow(row.rowId, { note: e.target.value })} placeholder="Catatan / link Tokopedia" />
                  </>
                )}
                <RupiahInput name={`cost${i}`} defaultValue={row.cost} placeholder="0" onValueChange={(v) => updateRow(row.rowId, { cost: v })} />
                {/* biaya lain-lain now lives under the items as % lines; an
                    older per-item amount is carried along untouched */}
                <input type="hidden" name={`otherCost${i}`} value={row.otherCost} />
                {/* harga jual is set later, at the Penawaran stage — carried along untouched */}
                <input type="hidden" name={`price${i}`} value={row.price} />
                <span style={{ fontSize: 15, textAlign: "right" }}>{formatRp(row.qty * row.cost + row.otherCost)}</span>
                <button type="button" className="btn btn-ghost" onClick={() => removeRow(row.rowId)} disabled={rows.length <= 1} aria-label={`Hapus barang ${i}`}>&times;</button>
                {row.sourceRequestId && <input type="hidden" name={`sourceRequestId${i}`} value={row.sourceRequestId} />}
              </div>
            );
          })}
        </div>
      </div>
      {!locked && <button type="button" className="btn btn-ghost" onClick={() => { addRow(); requestAnimationFrame(() => listRef.current?.scrollTo({ top: listRef.current.scrollHeight })); }} style={{ marginTop: 6 }}>+ Tambah barang</button>}
    </div>
  );
}
