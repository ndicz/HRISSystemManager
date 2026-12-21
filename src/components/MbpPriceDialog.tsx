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
  const missing = items.filter((_, k) => !(prices[k] ?? 0)).length;

  return (
    <>
      <button type="button" className={acc ? "btn btn-ghost" : "btn btn-primary"} onClick={openDialog}>{acc ? "Ubah harga" : mbp.priceDraftAt ? "Lanjutkan cek harga" : "Cek & ACC harga"}</button>
      {open && (
        <div className="dialog-backdrop" onClick={() => setOpen(false)}>
          <div className="dialog flow-dialog" role="dialog" aria-modal="true" aria-labelledby={`price-title-${mbpId}`} style={{ width: "min(980px, 100%)" }} onClick={(e) => e.stopPropagation()}>
            <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 20 }}>
              <div className="flow-dialog-head">
                <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0, flex: "1 1 320px" }}>
                  <span className="role-pill" data-role="marketing">Langkah 4, oleh Marketing</span>
                  <h2 className="flow-dialog-title" id={`price-title-${mbpId}`}>Cek &amp; ACC harga untuk {mbpNo}</h2>
                  <p className="flow-dialog-sub">Harga jual awalnya sama dengan harga modal. Ubah yang perlu, lalu ACC.</p>
                </div>
                <div className="field" style={{ marginBottom: 0, flex: "0 1 280px" }}>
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
                  {!companyLocked && <p style={{ fontSize: 12, margin: "var(--space-1) 0 0" }} className="text-muted">Dipilih sekali saat ACC pertama, setelah itu tetap.</p>}
                </div>
              </div>

              <div className="item-rows">
                <div className="item-head price-head" aria-hidden="true">
                  <span>Barang</span><span className="num">Vol</span><span className="num">Harga modal</span><span className="c-pen">Harga jual per satuan</span><span className="num">Jumlah</span><span className="num">Margin</span>
                </div>
                {items.map((it, k) => {
                  const price = prices[k] ?? 0;
                  const margin = price > 0 ? ((price - it.cost) / price) * 100 : null;
                  return (
                    <div key={k} className="item-row price-row">
                      <span className="c-name" style={{ fontSize: 14 }}>{it.desc}{it.unit ? <span className="text-muted" style={{ fontWeight: 400 }}> ({it.unit})</span> : null}</span>
                      <span className="c-vol num" data-label="Vol" style={{ fontSize: 14 }}>{it.qty}</span>
                      <span className="c-mbp num" data-label="Harga modal" style={{ fontSize: 14 }}>{formatRp(it.cost)}</span>
                      <input type="hidden" name={`itemId${k + 1}`} value={it.id ?? ""} />
                      <span className="c-pen">
                        <select className="input" aria-label={`Isi harga jual ${it.desc} sebagai`} style={{ width: 64, flex: "none" }} value={modes[k] ?? "amount"} onChange={(e) => {
                          const m = e.target.value === "percent" ? "percent" : "amount";
                          setModes((ms) => ms.map((x, j) => (j === k ? m : x)));
                          setRemount((r) => r + 1);
                          if (m === "percent") setPrice(k, Math.round(it.cost * (1 + (pcts[k] ?? 0) / 100)));
                        }}>
                          <option value="amount">Rp</option>
                          <option value="percent">%</option>
                        </select>
                        {modes[k] === "percent" ? (
                          <span style={{ display: "flex", alignItems: "center", gap: 4, flex: 1, minWidth: 0 }}>
                            <input className="input" aria-label={`Markup ${it.desc} dalam persen`} type="number" inputMode="decimal" step="0.1" value={pcts[k] ?? 0} onChange={(e) => {
                              const pct = parseFloat(e.target.value) || 0;
                              setPcts((ps) => ps.map((x, j) => (j === k ? pct : x)));
                              setPrice(k, Math.max(0, Math.round(it.cost * (1 + pct / 100))));
                            }} />
                            <span style={{ fontSize: 13 }}>%</span>
                            <input type="hidden" name={`offer${k + 1}`} value={price} />
                          </span>
                        ) : (
                          <span style={{ flex: 1, minWidth: 0 }}>
                            <RupiahInput key={`amt-${k}-${remount}`} name={`offer${k + 1}`} defaultValue={price} placeholder="Isi harga jual" onValueChange={(v) => setPrice(k, v)} />
                          </span>
                        )}
                      </span>
                      <span className="c-sum num" data-label="Jumlah" style={{ fontSize: 14 }}>
                        {formatRp(it.qty * price)}
                        {modes[k] === "percent" && <span style={{ display: "block", fontSize: 12 }} className="text-muted">@ {formatRp(price)}</span>}
                      </span>
                      <span className={`c-margin num ${margin === null ? "text-muted" : margin < 0 ? "margin-bad" : "margin-ok"}`} data-label="Margin" style={{ fontSize: 14 }}>
                        {margin === null ? "—" : `${margin.toLocaleString("id-ID", { maximumFractionDigits: 1 })}%`}
                      </span>
                    </div>
                  );
                })}
              </div>

              <MbpCostSection
                rows={offerRows}
                extras={extras} setExtras={setExtras}
                pricing={{ withPpn, setWithPpn, ppnPercent, setPpnPercent, discount, setDiscount }}
              />

              <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "stretch" }}>
                <div style={{ flex: "1 1 280px", display: "flex", flexDirection: "column", gap: 10 }}>
                  {missing > 0 && (
                    <div className="flow-note" data-tone="warn">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" style={{ flex: "none" }}><path d="M12 9v4M12 17h.01" /><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></svg>
                      <span>{missing} barang belum diberi harga jual.{!acc ? " Simpan draft dulu kalau belum siap ACC." : ""}</span>
                    </div>
                  )}
                  {laba < 0 && (
                    <div className="flow-note" data-tone="warn"><span>Harga jual setelah diskon masih di bawah modal, penawaran ini rugi.</span></div>
                  )}
                </div>
                <div className="sum-dark" style={{ flex: "1 1 300px" }} aria-live="polite">
                  <div><span>Modal (grand total MBP)</span><span>{formatRp(budget.grand)}</span></div>
                  <div><span>Setelah diskon</span><span>{formatRp(offer.afterDiscount)}</span></div>
                  <div><span>Total penawaran</span><span>{formatRp(offer.grand)}</span></div>
                  <div className="total"><span>{laba < 0 ? "Rugi" : "Laba"}</span><span style={{ color: laba < 0 ? "oklch(80% 0.12 25)" : undefined }}>{formatRp(laba)}</span></div>
                </div>
              </div>

              {error && <p role="alert" style={{ color: "var(--color-danger)", fontSize: 13, margin: 0 }}>{error}</p>}
              <div className="flow-actions">
                <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>Batal</button>
                {!acc && (
                  // a draft needs nothing filled in yet, so skip the required checks
                  <button type="submit" name="intent" value="draft" formNoValidate className="btn btn-secondary" disabled={pending}>Simpan draft</button>
                )}
                <button type="submit" name="intent" value="acc" className="btn btn-role-marketing" disabled={pending}>{pending ? "Menyimpan…" : "ACC harga"}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
