"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { accMbpPrices } from "@/app/(app)/mbp/actions";
import { formatRp } from "@/lib/payroll";
import { mbpBudget, mbpBudgetOf, parseExtraCosts, discountOf, type MbpDoc, type MbpDiscount } from "@/lib/mbpValue";
import { COMPANIES, COMPANY_KEYS, companyOf } from "@/lib/companies";
import { RupiahInput } from "@/components/RupiahInput";
import { MbpCostSection, keyedExtras, type MbpExtraRow } from "@/components/MbpCostSection";
import { formatActionError } from "@/lib/errors";

type Item = { id?: string; desc: string; unit?: string | null; qty: number; cost: number; price: number; otherCost?: number };

// Penawaran stage — the one place a created MBP is changed: Marketing
// checks the harga MBP Jibal entered. Every harga penawaran starts at the
// harga MBP — if it's fine, just ACC it as is; if not, change the prices
// (and the biaya lain-lain / pajak / diskon) that need changing, then ACC.
export function MbpPriceDialog({ mbp, onSuccess }: {
  mbp: Omit<MbpDoc, "items"> & { id: string; mbpNo: string; items: Item[]; priceAccAt?: Date | null; priceDraftAt?: Date | null; companyKey?: string | null }; onSuccess?: () => void;
}) {
  const { id: mbpId, mbpNo, items } = mbp;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [prices, setPrices] = useState<number[]>([]);
  // per item: harga penawaran typed as Rp, or as a markup % on the harga MBP
  const [modes, setModes] = useState<("amount" | "percent")[]>([]);
  const [pcts, setPcts] = useState<number[]>([]);
  const [remount, setRemount] = useState(0); // fresh Rp inputs after switching % → Rp
  const [company, setCompany] = useState<string>(mbp.companyKey ?? "");
  const [extras, setExtras] = useState<MbpExtraRow[]>([]);
  const [withPpn, setWithPpn] = useState(mbp.withPpn);
  const [ppnPercent, setPpnPercent] = useState(mbp.ppnPercent);
  const [discount, setDiscount] = useState<MbpDiscount>(discountOf(mbp.discountKind, mbp.discountValue));
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const acc = !!mbp.priceAccAt;
  // the company is fixed once ACC'd; a draft's choice can still change
  const companyLocked = acc && !!mbp.companyKey;

  function openDialog() {
    setPrices(items.map((i) => i.price || i.cost));
    setModes(items.map(() => "amount"));
    setPcts(items.map((i) => (i.cost > 0 && i.price ? Math.round(((i.price - i.cost) / i.cost) * 1000) / 10 : 0)));
    setCompany(mbp.companyKey ?? "");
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
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    if (submitter?.name) fd.set(submitter.name, submitter.value);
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

  // the MBP side (items + the same biaya lain-lain, no diskon/PPN) and the
  // laba: penawaran after diskon, before PPN, minus that
  const budget = mbpBudgetOf({ ...mbp, ongkir: 0, dllPercent: 0, extraCosts: extras });
  const offerRows = items.map((i, k) => ({ qty: i.qty, cost: prices[k] ?? 0 }));
  const offer = mbpBudget(offerRows, 0, 0, extras, withPpn ? ppnPercent : 0, discount);
  const laba = offer.afterDiscount - budget.grand;
  const setPrice = (k: number, v: number) => setPrices((p) => p.map((x, j) => (j === k ? v : x)));
  const grid: React.CSSProperties = { display: "grid", gridTemplateColumns: "24px minmax(160px,1.6fr) 50px 110px 64px 150px 120px", gap: 6, alignItems: "center" };

  return (
    <>
      <button type="button" className={acc ? "btn btn-ghost" : "btn btn-primary"} onClick={openDialog}>{acc ? "Ubah harga" : mbp.priceDraftAt ? "Lanjutkan cek harga" : "Cek & ACC harga"}</button>
      {open && (
        <div className="dialog-backdrop" onClick={() => setOpen(false)}>
          <div className="dialog" style={{ width: "min(900px, 96vw)", maxHeight: "92vh", overflowY: "auto" }} onClick={(e) => e.stopPropagation()}>
            <div className="dialog-title">Cek harga MBP &mdash; {mbpNo}</div>
            <form onSubmit={submit} style={{ display: "grid", gap: "var(--space-3)" }}>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor={`co-${mbpId}`}>Penawaran atas nama perusahaan</label>
                {companyLocked ? (
                  // chosen at the first ACC; fixed afterwards
                  <div className="input" style={{ display: "flex", alignItems: "center", opacity: 0.75 }}>{companyOf(mbp.companyKey).name}</div>
                ) : (
                  <select className="input" id={`co-${mbpId}`} name="companyKey" required value={company} onChange={(e) => setCompany(e.target.value)}>
                    <option value="" disabled>Pilih perusahaan (kop surat)…</option>
                    {COMPANY_KEYS.map((k) => <option key={k} value={k}>{COMPANIES[k].name}</option>)}
                  </select>
                )}
                {!companyLocked && <p style={{ fontSize: 11, margin: "var(--space-1) 0 0" }} className="text-muted">Dipilih sekali saat ACC pertama — setelah itu tidak bisa diganti.</p>}
              </div>
              <p style={{ fontSize: 13, margin: 0 }} className="text-muted">
                Harga penawaran awalnya sama dengan harga MBP. Kalau sudah OK, langsung ACC. Kalau belum, ubah harganya dulu.
              </p>
              <div className="row-list">
                <div style={{ display: "grid", gap: 6, minWidth: 680 }}>
                  <div className="row-list-head" style={{ ...grid, fontSize: 11 }}>
                    <span>No</span><span>Barang</span><span>Vol</span><span style={{ textAlign: "right" }}>Harga MBP</span><span /><span>Harga penawaran</span><span style={{ textAlign: "right" }}>Jumlah</span>
                  </div>
                  {items.map((it, k) => (
                    <div key={k} style={grid}>
                      <span style={{ fontSize: 13, textAlign: "center" }}>{k + 1}</span>
                      <span style={{ fontSize: 13 }}>{it.desc}{it.unit ? <span className="text-muted"> ({it.unit})</span> : null}</span>
                      <span style={{ fontSize: 13 }}>{it.qty}</span>
                      <span style={{ fontSize: 13, textAlign: "right" }} className="text-muted">{formatRp(it.cost)}</span>
                      <input type="hidden" name={`itemId${k + 1}`} value={it.id ?? ""} />
                      <select className="input" aria-label={`Jenis harga ${k + 1}`} value={modes[k] ?? "amount"} onChange={(e) => {
                        const m = e.target.value === "percent" ? "percent" : "amount";
                        setModes((ms) => ms.map((x, j) => (j === k ? m : x)));
                        setRemount((r) => r + 1);
                        if (m === "percent") setPrice(k, Math.round(it.cost * (1 + (pcts[k] ?? 0) / 100)));
                      }}>
                        <option value="amount">Rp</option>
                        <option value="percent">%</option>
                      </select>
                      {modes[k] === "percent" ? (
                        <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
                          <input className="input" aria-label={`Markup ${k + 1}`} type="number" step="0.1" value={pcts[k] ?? 0} onChange={(e) => {
                            const pct = parseFloat(e.target.value) || 0;
                            setPcts((ps) => ps.map((x, j) => (j === k ? pct : x)));
                            setPrice(k, Math.max(0, Math.round(it.cost * (1 + pct / 100))));
                          }} />
                          <span style={{ fontSize: 13 }}>%</span>
                          <input type="hidden" name={`offer${k + 1}`} value={prices[k] ?? 0} />
                        </span>
                      ) : (
                        <RupiahInput key={`amt-${k}-${remount}`} name={`offer${k + 1}`} defaultValue={prices[k] ?? 0} placeholder="0" onValueChange={(v) => setPrice(k, v)} />
                      )}
                      <span style={{ fontSize: 13, textAlign: "right" }}>
                        {formatRp(it.qty * (prices[k] ?? 0))}
                        {modes[k] === "percent"
                          ? <span style={{ display: "block", fontSize: 11 }} className="text-muted">@ {formatRp(prices[k] ?? 0)}</span>
                          : (prices[k] ?? 0) !== it.cost && <span style={{ display: "block", fontSize: 11 }} className="text-muted">diubah</span>}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <MbpCostSection
                rows={offerRows}
                extras={extras} setExtras={setExtras}
                pricing={{ withPpn, setWithPpn, ppnPercent, setPpnPercent, discount, setDiscount }}
              />
              <div style={{ fontSize: 13, display: "flex", gap: "var(--space-4)", flexWrap: "wrap" }} className="text-muted">
                <span>Grand Total harga MBP: <strong>{formatRp(budget.grand)}</strong></span>
                <span>Laba (setelah diskon, sebelum PPN): <strong style={{ color: laba < 0 ? "var(--color-danger)" : undefined }}>{formatRp(laba)}</strong></span>
              </div>

              {error && <p style={{ color: "var(--color-danger)", fontSize: 13, margin: 0 }}>{error}</p>}
              <div className="dialog-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>Batal</button>
                {!acc && (
                  // a draft needs nothing filled in yet, so skip the required checks
                  <button type="submit" name="intent" value="draft" formNoValidate className="btn btn-secondary" disabled={pending}>Simpan draft</button>
                )}
                <button type="submit" name="intent" value="acc" className="btn btn-primary" disabled={pending}>{pending ? "Menyimpan…" : "ACC harga"}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
