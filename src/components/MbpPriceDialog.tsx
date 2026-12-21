"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { accMbpPrices } from "@/app/(app)/mbp/actions";
import { formatRp } from "@/lib/payroll";
import { mbpBudgetOf, parseExtraCosts, discountOf, type MbpDoc, type MbpDiscount } from "@/lib/mbpValue";
import { RupiahInput } from "@/components/RupiahInput";
import { MbpCostSection, keyedExtras, type MbpExtraRow } from "@/components/MbpCostSection";
import { formatActionError } from "@/lib/errors";

type Item = { id?: string; desc: string; unit?: string | null; qty: number; cost: number; price: number; otherCost?: number };

// Penawaran stage — the one place a created MBP is changed: Marketing
// checks the harga MBP Jibal entered. Every harga penawaran starts at the
// harga MBP — if it's fine, just ACC it as is; if not, change the prices
// (and the biaya lain-lain / pajak / diskon) that need changing, then ACC.
export function MbpPriceDialog({ mbp, onSuccess }: {
  mbp: Omit<MbpDoc, "items"> & { id: string; mbpNo: string; items: Item[]; priceAccAt?: Date | null }; onSuccess?: () => void;
}) {
  const { id: mbpId, mbpNo, items } = mbp;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [prices, setPrices] = useState<number[]>([]);
  const [extras, setExtras] = useState<MbpExtraRow[]>([]);
  const [withPpn, setWithPpn] = useState(mbp.withPpn);
  const [ppnPercent, setPpnPercent] = useState(mbp.ppnPercent);
  const [discount, setDiscount] = useState<MbpDiscount>(discountOf(mbp.discountKind, mbp.discountValue));
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const acc = !!mbp.priceAccAt;

  function openDialog() {
    setPrices(items.map((i) => i.price || i.cost));
    // the older fixed Ongkir / DLL % fields show up as ordinary lines
    setExtras(keyedExtras([
      ...((mbp.ongkir ?? 0) > 0 ? [{ label: "Ongkir", kind: "amount" as const, value: mbp.ongkir ?? 0 }] : []),
      ...((mbp.dllPercent ?? 0) > 0 ? [{ label: "DLL", kind: "percent" as const, value: mbp.dllPercent ?? 0 }] : []),
      ...parseExtraCosts(mbp.extraCosts),
    ]));
    setWithPpn(mbp.withPpn);
    setPpnPercent(mbp.ppnPercent);
    setDiscount(discountOf(mbp.discountKind, mbp.discountValue));
    setError("");
    setOpen(true);
  }
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setError("");
    start(async () => {
      try {
        await accMbpPrices(mbpId, fd);
        setOpen(false);
        if (onSuccess) onSuccess(); else router.refresh();
      } catch (err) {
        setError(formatActionError(err));
      }
    });
  }

  // the same lines/pajak/diskon on the harga MBP side, for comparison
  const budget = mbpBudgetOf({ ...mbp, ongkir: 0, dllPercent: 0, extraCosts: extras, withPpn, ppnPercent, discountKind: discount.kind, discountValue: discount.value });
  const offerRows = items.map((i, k) => ({ qty: i.qty, cost: prices[k] ?? 0 }));
  const offerTotal = offerRows.reduce((s, r) => s + r.qty * r.cost, 0);
  const grid: React.CSSProperties = { display: "grid", gridTemplateColumns: "24px minmax(160px,1.6fr) 60px 120px 150px 120px", gap: 6, alignItems: "center" };

  return (
    <>
      <button type="button" className={acc ? "btn btn-ghost" : "btn btn-primary"} onClick={openDialog}>{acc ? "Ubah harga" : "Cek & ACC harga"}</button>
      {open && (
        <div className="dialog-backdrop" onClick={() => setOpen(false)}>
          <div className="dialog" style={{ width: "min(900px, 96vw)", maxHeight: "92vh", overflowY: "auto" }} onClick={(e) => e.stopPropagation()}>
            <div className="dialog-title">Cek harga MBP &mdash; {mbpNo}</div>
            <form onSubmit={submit} style={{ display: "grid", gap: "var(--space-3)" }}>
              <p style={{ fontSize: 13, margin: 0 }} className="text-muted">
                Harga penawaran awalnya sama dengan harga MBP. Kalau sudah OK, langsung ACC. Kalau belum, ubah harganya dulu.
              </p>
              <div className="row-list">
                <div style={{ display: "grid", gap: 6, minWidth: 680 }}>
                  <div className="row-list-head" style={{ ...grid, fontSize: 11 }}>
                    <span>No</span><span>Barang</span><span>Vol</span><span style={{ textAlign: "right" }}>Harga MBP</span><span>Harga penawaran</span><span style={{ textAlign: "right" }}>Jumlah</span>
                  </div>
                  {items.map((it, k) => (
                    <div key={k} style={grid}>
                      <span style={{ fontSize: 13, textAlign: "center" }}>{k + 1}</span>
                      <span style={{ fontSize: 13 }}>{it.desc}{it.unit ? <span className="text-muted"> ({it.unit})</span> : null}</span>
                      <span style={{ fontSize: 13 }}>{it.qty}</span>
                      <span style={{ fontSize: 13, textAlign: "right" }} className="text-muted">{formatRp(it.cost)}</span>
                      <input type="hidden" name={`itemId${k + 1}`} value={it.id ?? ""} />
                      <RupiahInput name={`offer${k + 1}`} defaultValue={prices[k] ?? 0} placeholder="0" onValueChange={(v) => setPrices((p) => p.map((x, j) => (j === k ? v : x)))} />
                      <span style={{ fontSize: 13, textAlign: "right" }}>
                        {formatRp(it.qty * (prices[k] ?? 0))}
                        {(prices[k] ?? 0) !== it.cost && <span style={{ display: "block", fontSize: 11 }} className="text-muted">diubah</span>}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <MbpCostSection
                rows={offerRows}
                extras={extras} setExtras={setExtras}
                withPpn={withPpn} setWithPpn={setWithPpn}
                ppnPercent={ppnPercent} setPpnPercent={setPpnPercent}
                discount={discount} setDiscount={setDiscount}
              />
              <div style={{ fontSize: 13, display: "flex", gap: "var(--space-4)", flexWrap: "wrap" }} className="text-muted">
                <span>Grand Total harga MBP: <strong>{formatRp(budget.grand)}</strong></span>
                <span>Selisih barang (penawaran − MBP): <strong style={{ color: offerTotal - budget.total < 0 ? "var(--color-danger)" : undefined }}>{formatRp(offerTotal - budget.total)}</strong></span>
              </div>

              {error && <p style={{ color: "var(--color-danger)", fontSize: 13, margin: 0 }}>{error}</p>}
              <div className="dialog-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>Batal</button>
                <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Menyimpan…" : "ACC harga"}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
