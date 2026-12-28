"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { accMbpPrices, setMbpPriceOpen } from "@/app/(app)/mbp/actions";
import { formatRp } from "@/lib/payroll";
import { PRICE_OPEN_PING_MS, mbpBudget, mbpBudgetOf, parseExtraCosts, discountOf, type MbpDoc, type MbpDiscount } from "@/lib/mbpValue";
import { COMPANIES, COMPANY_KEYS } from "@/lib/companies";
import { MbpCostSection, keyedExtras, type MbpExtraRow } from "@/components/MbpCostSection";
import { SignerInput } from "@/components/SignerInput";
import type { SignerOption } from "@/lib/signers";
import { formatActionError } from "@/lib/errors";

type PriceField = "pct" | "rp" | "price";
type Item = { id?: string; desc: string; unit?: string | null; qty: number; cost: number; price: number; otherCost?: number };

// Penawaran stage — the one place a created MBP is changed: Marketing
// checks the harga MBP Jibal entered. Every harga penawaran starts at the
// harga MBP — if it's fine, just ACC it as is; if not, change the prices
// (and the biaya lain-lain / pajak / diskon) that need changing, then ACC.
export function MbpPriceDialog({ mbp, signers, onSuccess, buttonClassName = "btn btn-primary" }: {
  signers: SignerOption[];
  buttonClassName?: string;
  mbp: Omit<MbpDoc, "items"> & { id: string; mbpNo: string; items: Item[]; priceDraftAt?: Date | null; priceAccAt?: Date | null; companyKey?: string | null; signerName?: string | null }; onSuccess?: () => void;
}) {
  const { id: mbpId, mbpNo, items } = mbp;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [prices, setPrices] = useState<number[]>([]);
  // Mark up % / mark up Rp / harga jual are three ways to type the same price.
  // The one last typed keeps its own text; the others are worked out from it.
  const [typed, setTyped] = useState<({ field: PriceField; text: string } | null)[]>([]);
  const [company, setCompany] = useState<string>(mbp.companyKey ?? "");
  const [extras, setExtras] = useState<MbpExtraRow[]>([]);
  const [withPpn, setWithPpn] = useState(mbp.withPpn);
  const [ppnPercent, setPpnPercent] = useState(mbp.ppnPercent);
  const [discount, setDiscount] = useState<MbpDiscount>(discountOf(mbp.discountKind, mbp.discountValue));
  // total penawaran setelah nego, PPN included; "" = no nego
  const [nego, setNego] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const accd = !!mbp.priceAccAt;
  // changing an ACC'd penawaran: just the new total the client gets, or
  // every price again
  const [mode, setMode] = useState<"total" | "detail">("total");

  // While this is open the MBP side can't change the MBP. A missed ping is no
  // problem: ACC still refuses a list of items that has changed.
  useEffect(() => {
    if (!open) return;
    const ping = () => { setMbpPriceOpen(mbpId, true).catch(() => {}); };
    ping();
    const timer = setInterval(ping, PRICE_OPEN_PING_MS);
    return () => { clearInterval(timer); setMbpPriceOpen(mbpId, false).catch(() => {}); };
  }, [open, mbpId]);

  function openDialog() {
    setPrices(items.map((i) => i.price || i.cost));
    setTyped(items.map(() => null));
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
    setNego(mbp.negoPrice != null ? mbp.negoPrice.toLocaleString("id-ID") : "");
    setMode("total");
    setError("");
    setOpen(true);
  }
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    if (submitter?.name) fd.set(submitter.name, submitter.value);
    if (submitter?.value === "acc" && negoTooHigh) { setError(`Total penawaran setelah nego tidak boleh lebih dari ${formatRp(offerNoNego.grand)}.`); return; }
    const sure = accd
      ? `Simpan perubahan penawaran ${mbpNo}? Total penawaran jadi ${formatRp(offer.grand)}. Cetak ulang penawarannya kalau sudah dikirim ke klien.`
      : `${missing ? `${missing} barang belum diberi harga jual. ` : ""}ACC harga ${mbpNo}? Setelah di-ACC, penawaran masih bisa diubah sampai dijadikan invoice.`;
    if (submitter?.value === "acc" && !window.confirm(sure)) return;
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
  const negoValue = nego.replace(/\D/g, "") === "" ? null : Number(nego.replace(/\D/g, ""));
  const offerNoNego = mbpBudget(offerRows, 0, 0, extras, withPpn ? ppnPercent : 0, discount);
  const negoTooHigh = negoValue !== null && negoValue > offerNoNego.grand;
  const offer = mbpBudget(offerRows, 0, 0, extras, withPpn ? ppnPercent : 0, discount, negoValue);
  const laba = offer.afterDiscount - budget.grand;
  function typePrice(k: number, field: PriceField, raw: string) {
    const cost = items[k].cost;
    let text: string;
    let price: number;
    if (field === "pct") {
      text = raw.replace(/[^\d.,-]/g, "");
      price = cost * (1 + (parseFloat(text.replace(",", ".")) || 0) / 100);
    } else {
      const negative = field === "rp" && raw.trim().startsWith("-");
      const digits = raw.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
      text = (negative ? "-" : "") + (digits ? Number(digits).toLocaleString("id-ID") : "");
      price = (field === "rp" ? cost : 0) + (negative ? -1 : 1) * (Number(digits) || 0);
    }
    setTyped((t) => t.map((x, j) => (j === k ? { field, text } : x)));
    setPrices((p) => p.map((x, j) => (j === k ? Math.max(0, Math.round(price)) : x)));
  }
  function shown(k: number, field: PriceField): string {
    const t = typed[k];
    if (t?.field === field) return t.text;
    const cost = items[k].cost;
    const price = prices[k] ?? 0;
    if (!price) return "";
    if (field === "price") return price.toLocaleString("id-ID");
    if (field === "rp") return (price - cost).toLocaleString("id-ID");
    return cost > 0 ? (((price - cost) / cost) * 100).toLocaleString("id-ID", { maximumFractionDigits: 2, useGrouping: false }) : "";
  }
  const missing = items.filter((_, k) => !(prices[k] ?? 0)).length;

  return (
    <>
      <button type="button" className={buttonClassName} onClick={openDialog}>{accd ? "Ubah penawaran" : mbp.priceDraftAt ? "Lanjutkan cek harga" : "Cek & ACC harga"}</button>
      {open && (
        <div className="dialog-backdrop" onClick={() => setOpen(false)}>
          <div className="dialog flow-dialog" role="dialog" aria-modal="true" aria-labelledby={`price-title-${mbpId}`} style={{ width: "min(980px, 100%)" }} onClick={(e) => e.stopPropagation()}>
            <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 20 }}>
              <input type="hidden" name="accVersion" value={mbp.priceAccAt ? new Date(mbp.priceAccAt).toISOString() : ""} />
              <div className="flow-dialog-head">
                <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0, flex: "1 1 320px" }}>
                  <span className="role-pill" data-role="marketing">Langkah 4, oleh Marketing</span>
                  <h2 className="flow-dialog-title" id={`price-title-${mbpId}`}>{accd ? <>Ubah penawaran {mbpNo}</> : <>Cek &amp; ACC harga untuk {mbpNo}</>}</h2>
                  <p className="flow-dialog-sub">Isi salah satu: mark up %, mark up Rp, atau harga jual. Yang lain terhitung sendiri.</p>
                </div>
                <div className="field" style={{ marginBottom: 0, flex: "0 1 280px" }}>
                  <label htmlFor={`co-${mbpId}`}>Penawaran atas nama perusahaan</label>
                  <select className="input" id={`co-${mbpId}`} name="companyKey" required value={company} onChange={(e) => setCompany(e.target.value)}>
                    <option value="" disabled>Pilih perusahaan (kop surat)…</option>
                    {COMPANY_KEYS.map((k) => <option key={k} value={k}>{COMPANIES[k].name}</option>)}
                  </select>
                  <label htmlFor={`sign-${mbpId}`} style={{ marginTop: "var(--space-3)" }}>Penanda tangan (wajib)</label>
                  <SignerInput id={`sign-${mbpId}`} options={signers} defaultValue={mbp.signerName} required />
                </div>
              </div>

              {accd && (
                <div className="seg" role="radiogroup" aria-label="Cara mengubah penawaran" style={{ width: "fit-content" }}>
                  <label className="seg-opt"><input type="radio" name="_mode" checked={mode === "total"} onChange={() => setMode("total")} />Isi total harga baru</label>
                  <label className="seg-opt"><input type="radio" name="_mode" checked={mode === "detail"} onChange={() => setMode("detail")} />Ubah harga per barang</label>
                </div>
              )}
              <div style={{ display: accd && mode === "total" ? "none" : "contents" }}>
              <div className="item-rows item-rows-capped">
                <div className="item-head price-head" aria-hidden="true">
                  <span>Barang</span><span className="num">Vol</span><span className="num">Harga modal</span><span className="c-pen">Mark up per satuan</span><span className="c-pen">Harga jual</span><span className="num">Jumlah</span>
                </div>
                {items.map((it, k) => {
                  const price = prices[k] ?? 0;
                  const bad = price > 0 && price < it.cost ? { color: "var(--color-danger-800)" } : undefined;
                  const input = (field: PriceField, label: string, extra?: { placeholder?: string; disabled?: boolean }) => (
                    <input className="input" type="text" inputMode={field === "price" ? "numeric" : "text"} autoComplete="off" aria-label={`${label} ${it.desc}`}
                      style={field === "price" ? undefined : bad} value={shown(k, field)} onFocus={(e) => e.target.select()} onChange={(e) => typePrice(k, field, e.target.value)} {...extra} />
                  );
                  return (
                    <div key={k} className="item-row price-row">
                      <span className="c-name" style={{ fontSize: 14 }}>{it.desc}{it.unit ? <span className="text-muted" style={{ fontWeight: 400 }}> ({it.unit})</span> : null}</span>
                      <span className="c-vol num" data-label="Vol" style={{ fontSize: 14 }}>{it.qty}</span>
                      <span className="c-mbp num" data-label="Harga modal" style={{ fontSize: 14 }}>{formatRp(it.cost)}</span>
                      <input type="hidden" name={`itemId${k + 1}`} value={it.id ?? ""} />
                      <input type="hidden" name={`offer${k + 1}`} value={price} />
                      <span className="c-pen c-mark" data-label="Mark up per satuan">
                        {/* no harga modal, nothing to take a % of */}
                        <span className="affix">{input("pct", "Mark up persen", { disabled: it.cost <= 0, placeholder: "0" })}<span aria-hidden="true">%</span></span>
                        <span className="affix affix-rp"><span aria-hidden="true">Rp</span>{input("rp", "Mark up rupiah", { placeholder: "0" })}</span>
                      </span>
                      <span className="c-pen c-price" data-label="Harga jual per satuan">
                        <span className="affix affix-rp"><span aria-hidden="true">Rp</span>{input("price", "Harga jual", { placeholder: "Isi harga" })}</span>
                      </span>
                      <span className="c-sum num" data-label="Jumlah" style={{ fontSize: 14 }}>{formatRp(it.qty * price)}</span>
                    </div>
                  );
                })}
              </div>

              <MbpCostSection
                rows={offerRows}
                extras={extras} setExtras={setExtras}
                pricing={{ withPpn, setWithPpn, ppnPercent, setPpnPercent, discount, setDiscount }}
              />

              </div>

              <div className="field" style={{ marginBottom: 0, maxWidth: 420 }}>
                <label htmlFor={`nego-${mbpId}`}>{accd && mode === "total" ? "Total penawaran baru" : "Total penawaran setelah nego, opsional"}</label>
                <span className="affix affix-rp"><span aria-hidden="true">Rp</span>
                  <input className="input" id={`nego-${mbpId}`} name="negoPrice" type="text" inputMode="numeric" autoComplete="off" placeholder="Kosongkan kalau tidak ada nego"
                    value={nego} onChange={(e) => { const d = e.target.value.replace(/\D/g, "").replace(/^0+(?=\d)/, ""); setNego(d ? Number(d).toLocaleString("id-ID") : ""); }} />
                </span>
                <p className="text-muted" style={{ fontSize: 13, margin: "var(--space-1) 0 0" }}>
                  {negoTooHigh
                    ? <span style={{ color: "var(--color-danger-800)" }}>Lebih tinggi dari total penawaran sekarang ({formatRp(offerNoNego.grand)}). Nego hanya bisa menurunkan harga.</span>
                    : offer.nego > 0 ? <>Turun {formatRp(offerNoNego.grand - offer.grand)} dari {formatRp(offerNoNego.grand)}. Harga sebelum PPN jadi {formatRp(offer.afterDiscount)}{offer.tax > 0 ? <>, PPN {formatRp(offer.tax)}</> : null}.</> : <>Isi total yang disepakati klien{withPpn ? ", sudah termasuk PPN" : ""}. Invoice mengikuti total ini.</>}
                </p>
              </div>

              <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "stretch" }}>
                <div style={{ flex: "1 1 280px", display: "flex", flexDirection: "column", gap: 10 }}>
                  {missing > 0 && (
                    <div className="flow-note" data-tone="warn">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" style={{ flex: "none" }}><path d="M12 9v4M12 17h.01" /><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></svg>
                      <span>{missing} barang belum diberi harga jual. Simpan draft dulu kalau belum siap ACC.</span>
                    </div>
                  )}
                  {laba < 0 && (
                    <div className="flow-note" data-tone="warn"><span>Harga jual setelah diskon{offer.nego > 0 ? " dan nego" : ""} masih di bawah modal, penawaran ini rugi.</span></div>
                  )}
                </div>
                <div className="sum-laba" data-loss={laba < 0 ? "" : undefined} style={{ flex: "1 1 300px" }} aria-live="polite">
                  <div><span>Modal (grand total MBP)</span><span>{formatRp(budget.grand)}</span></div>
                  <div><span>Setelah diskon</span><span>{formatRp(offer.afterDiscountOnly)}</span></div>
                  {offer.nego > 0 && <div><span>Setelah nego</span><span>{formatRp(offer.afterDiscount)}</span></div>}
                  <div><span>Total penawaran</span><span>{formatRp(offer.grand)}</span></div>
                  <div className="total"><span>{laba < 0 ? "Rugi" : "Laba"}</span><span>{formatRp(laba)}</span></div>
                </div>
              </div>

              {error && <p role="alert" style={{ color: "var(--color-danger)", fontSize: 13, margin: 0 }}>{error}</p>}
              <div className="flow-actions">
                <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>Batal</button>
                {/* a draft needs nothing filled in yet, so skip the required checks */}
                {!accd && <button type="submit" name="intent" value="draft" formNoValidate className="btn btn-secondary" disabled={pending}>Simpan draft</button>}
                <button type="submit" name="intent" value="acc" className="btn btn-role-marketing" disabled={pending}>{pending ? "Menyimpan…" : accd ? "Simpan & ACC lagi" : "ACC harga"}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
