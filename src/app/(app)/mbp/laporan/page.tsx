import Link from "next/link";
import { redirect } from "next/navigation";
import { requirePageAccess } from "@/lib/authz";
import { canAccess } from "@/lib/rbac";
import { formatRp } from "@/lib/payroll";
import { BASE_PATH } from "@/lib/basePath";
import {
  HASIL_LABEL, INVOICE_LABEL, loadReportRows, margin, monthLabel, periodOf, summarize,
  type Hasil, type InvoiceState, type ReportRow,
} from "@/lib/mbpReport";
import { PrintButton } from "@/components/PrintButton";

type SP = { periode?: string; from?: string; to?: string; klien?: string; hasil?: string; semua?: string };

// "Rp 1,64 M" / "Rp 295,7 jt" for the big figures; the tables use formatRp
function rpShort(n: number) {
  const a = Math.abs(n);
  const s =
    a >= 1e9 ? `${(a / 1e9).toLocaleString("id-ID", { maximumFractionDigits: 2 })} M`
    : a >= 1e6 ? `${(a / 1e6).toLocaleString("id-ID", { maximumFractionDigits: 1 })} jt`
    : a.toLocaleString("id-ID");
  return `${n < 0 ? "−" : ""}Rp ${s}`;
}
const pct = (x: number) => `${x.toLocaleString("id-ID", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
const fmtDate = (d: Date) => d.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" });
const fmtLong = (s: string) => new Date(`${s}T12:00:00+07:00`).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta" });

// a round axis maximum a bit above the largest value
function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const k of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (k * p >= v * 1.08) return k * p;
  return 10 * p;
}

const ICON = {
  ok: <path d="M20 6 9 17l-5-5" />,
  wait: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  x: <path d="M18 6 6 18M6 6l12 12" />,
  warn: <><path d="M12 3 2 20h20L12 3z" /><path d="M12 10v4M12 17h.01" /></>,
  lock: <><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
  dl: <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />,
};
function Icon({ name, size = 13 }: { name: keyof typeof ICON; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICON[name]}
    </svg>
  );
}

const HASIL_ICON: Record<Hasil, keyof typeof ICON> = { berhasil: "ok", menunggu: "wait", gagal: "x", dibatalkan: "x" };
const HASIL_NOTE: Record<Hasil, string> = { berhasil: "laba yang sudah jadi", menunggu: "laba kalau klien ACC", gagal: "laba yang lepas", dibatalkan: "tidak dihitung" };

function HasilTag({ h }: { h: Hasil }) {
  return <span className={`lap-tag lap-${h}`}><Icon name={HASIL_ICON[h]} />{HASIL_LABEL[h]}</span>;
}
function InvoiceTag({ s }: { s: InvoiceState }) {
  if (s === "belum_ada") return <span className="text-muted">Belum ada</span>;
  return <span className={`lap-tag ${s === "lunas" ? "lap-berhasil" : s === "dibatalkan" ? "lap-dibatalkan" : "lap-menunggu"}`}><Icon name={s === "lunas" ? "ok" : s === "dibatalkan" ? "x" : "wait"} />{INVOICE_LABEL[s]}</span>;
}

export default async function MbpLaporanPage({ searchParams }: { searchParams: Promise<SP> }) {
  const session = await requirePageAccess("/mbp");
  // the overall rugi laba is for ADMIN only
  if (session.user.role !== "ADMIN") redirect("/akses-ditolak");
  const sp = await searchParams;
  const { preset, fromS, toS, filter } = periodOf(sp);
  const { rows, clients } = await loadReportRows(filter);
  const r = summarize(rows, filter);
  const canSeeInvoices = canAccess(session.user.role, "/klien", session.user.pageAccess);

  // links keep the other filters
  const base: Record<string, string> = { periode: preset, ...(preset === "custom" ? { from: fromS, to: toS } : {}), ...(filter.klien ? { klien: filter.klien } : {}) };
  const href = (o: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...base, ...(sp.hasil ? { hasil: sp.hasil } : {}), ...o })) if (v) q.set(k, v);
    return `/mbp/laporan?${q}`;
  };
  const downloadQ = new URLSearchParams({ from: fromS, to: toS, ...(filter.klien ? { klien: filter.klien } : {}) });

  const hasilFilter = (["berhasil", "menunggu", "gagal", "rugi"] as const).find((h) => h === sp.hasil) ?? null;
  const listed = rows.filter((x) => !hasilFilter || (hasilFilter === "rugi" ? x.priced && x.laba < 0 : x.hasil === hasilFilter));
  const showAll = sp.semua === "1";
  const LIMIT = 20;
  const shown = showAll ? listed : listed.slice(0, LIMIT);
  const counts = {
    berhasil: rows.filter((x) => x.hasil === "berhasil").length,
    menunggu: rows.filter((x) => x.hasil === "menunggu").length,
    gagal: rows.filter((x) => x.hasil === "gagal").length,
    rugi: rows.filter((x) => x.priced && x.laba < 0).length,
  };

  const b = r.bridge;
  const loss = b.laba < 0;
  const steps = [
    { label: "Nilai penawaran", sub: "sebelum diskon", lo: 0, hi: b.beforeDiscount, value: b.beforeDiscount, kind: "base" },
    { label: "Diskon & nego", sub: "dikurangi", lo: b.penawaran, hi: b.beforeDiscount, value: -b.discount, kind: "disc" },
    { label: "Setelah diskon", sub: "sebelum PPN", lo: 0, hi: b.penawaran, value: b.penawaran, kind: "base" },
    { label: "Modal barang", sub: "nilai MBP, dikurangi", lo: Math.max(b.laba, 0), hi: Math.max(b.penawaran, b.modal), value: -b.modal, kind: "cost" },
    { label: loss ? "Rugi" : "Laba", sub: `margin ${pct(margin(b.laba, b.penawaran))}`, lo: 0, hi: Math.abs(b.laba), value: b.laba, kind: loss ? "loss" : "gain" },
  ];
  const axisMax = niceMax(Math.max(b.beforeDiscount, b.modal));
  const grid = [0.25, 0.5, 0.75].map((k) => axisMax * k);
  const lvl = (v: number) => `${(v / axisMax) * 100}%`;

  const outTotal = r.outcome.reduce((s, o) => s + Math.max(o.laba, 0), 0);
  const invTotal = r.invoices.lunas.amount + r.invoices.belum.amount;
  // a loss is drawn as tall as a profit (in red), so it counts for the scale too
  const monthMax = niceMax(Math.max(...r.months.map((m) => Math.abs(m.laba)), 1));
  const worst = Math.min(...r.months.map((m) => m.laba), 0);
  const monthAvg = r.months.length ? r.months.reduce((s, m) => s + m.laba, 0) / r.months.length : 0;
  const best = r.months.reduce((a, m) => (m.laba > a.laba ? m : a), r.months[0] ?? { key: "", laba: 0, count: 0 });
  const clientShareMax = Math.max(...r.clients.map((c) => (b.laba > 0 ? c.laba / b.laba : 0)), 0.01);

  const PRESETS: [typeof preset, string][] = [["bulan", "Bulan ini"], ["3bulan", "3 bulan"], ["tahun", "Tahun ini"]];

  return (
    <div className="lap">
      <h1 className="lap-print-title">Laporan laba rugi penawaran</h1>
      <div className="page-header lap-noprint" style={{ marginBottom: "var(--space-4)" }}>
        <h1 style={{ margin: 0 }}>MBP</h1>
        <p style={{ margin: "var(--space-1) 0 0", opacity: 0.6 }}>Material Budget Plan — permintaan barang lapangan, persetujuan, dan penawaran ke klien</p>
      </div>

      <div className="lap-tabs lap-noprint">
        <div className="seg" role="tablist">
          <Link className="seg-opt" href="/mbp" role="tab">MBP</Link>
          <Link className="seg-opt" href="/mbp?tab=penawaran" role="tab">Penawaran</Link>
          <span className="seg-opt is-on" role="tab" aria-selected="true">Laporan</span>
        </div>
        <span className="lap-lock"><Icon name="lock" size={14} />Tab ini hanya terlihat oleh Admin</span>
      </div>

      <div className="card lap-toolbar lap-noprint">
        <div className="lap-filters">
          <div className="seg">
            {PRESETS.map(([k, l]) => (
              <Link key={k} className={`seg-opt${preset === k ? " is-on" : ""}`} href={href({ periode: k, from: undefined, to: undefined, semua: undefined })}>{l}</Link>
            ))}
          </div>
          <form className="lap-custom" action={`${BASE_PATH}/mbp/laporan`} method="get">
            <input type="hidden" name="periode" value="custom" />
            {filter.klien && <input type="hidden" name="klien" value={filter.klien} />}
            <label className="sr-only" htmlFor="lap-from">Dari tanggal</label>
            <input className="input" type="date" id="lap-from" name="from" defaultValue={fromS} required />
            <span className="text-muted lap-to-word">sampai</span>
            <label className="sr-only" htmlFor="lap-to">Sampai tanggal</label>
            <input className="input" type="date" id="lap-to" name="to" defaultValue={toS} required />
            <button className={`btn ${preset === "custom" ? "btn-primary" : "btn-secondary"}`} type="submit">Pakai tanggal</button>
          </form>
          <form className="lap-custom" action={`${BASE_PATH}/mbp/laporan`} method="get">
            {Object.entries(base).filter(([k]) => k !== "klien").map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
            <label className="sr-only" htmlFor="lap-klien">Klien</label>
            <select className="input" id="lap-klien" name="klien" defaultValue={filter.klien ?? ""}>
              <option value="">Semua klien</option>
              {clients.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <button className="btn btn-secondary" type="submit">Tampilkan</button>
          </form>
        </div>
        <div className="lap-downloads">
          <a className="btn btn-secondary" href={`${BASE_PATH}/mbp/laporan/download?${downloadQ}`} download><Icon name="dl" size={18} />Download Excel</a>
          <PrintButton className="btn btn-primary"><Icon name="dl" size={18} />Download PDF</PrintButton>
        </div>
      </div>

      <p className="lap-period">
        {fmtLong(fromS)} sampai {fmtLong(toS)}{filter.klien ? `, klien ${filter.klien}` : ", semua klien"}.
        {r.unpriced > 0 && ` ${r.unpriced} penawaran belum di-ACC harganya, jadi belum dihitung.`}
        {r.cancelled > 0 && ` ${r.cancelled} penawaran invoicenya dibatalkan, jadi labanya tidak dihitung.`}
      </p>

      {/* hero: from the penawaran value to the laba */}
      <section className="card lap-card">
        <div className="lap-head">
          <div>
            <h2 className="lap-h2 lap-h2-lg">Dari nilai penawaran sampai laba</h2>
            <p className="lap-sub">{b.count} penawaran berhasil. Diskon dan modal barang dikurangi dari nilai penawaran, sisanya laba.</p>
          </div>
          <div className="lap-hero-figs">
            <div><div className="lap-sub">{loss ? "Rugi" : "Laba"}</div><div className={`lap-fig ${loss ? "lap-neg" : "lap-pos"}`}>{formatRp(b.laba)}</div></div>
            <div><div className="lap-sub">Margin</div><div className="lap-fig">{pct(margin(b.laba, b.penawaran))}</div></div>
          </div>
        </div>
        {b.count === 0 ? (
          <div className="lap-empty">Belum ada penawaran berhasil di periode ini. Coba pilih periode yang lebih panjang.</div>
        ) : (
          <>
            <div className="lap-bridge" role="img" aria-label={`Nilai penawaran ${formatRp(b.beforeDiscount)}, diskon ${formatRp(b.discount)}, setelah diskon ${formatRp(b.penawaran)}, modal ${formatRp(b.modal)}, ${loss ? "rugi" : "laba"} ${formatRp(b.laba)}`}>
              <div className="lap-plot">
                {grid.map((g) => (
                  <div key={g} className="lap-grid" style={{ bottom: lvl(g) }}><span>{rpShort(g)}</span></div>
                ))}
                {steps.map((s, i) => (
                  <div key={s.label} className="lap-col">
                    {i < steps.length - 1 && <div className="lap-conn" style={{ bottom: lvl(i === 0 ? b.beforeDiscount : i === 3 ? Math.max(b.laba, 0) : b.penawaran) }} />}
                    <div className={`lap-bar lap-bar-${s.kind}`} style={{ bottom: lvl(s.lo), height: `max(3px, ${lvl(s.hi - s.lo)})` }} title={`${s.label}: ${formatRp(s.value)}`} />
                    <div className={`lap-val${s.kind === "gain" ? " lap-pos" : s.kind === "loss" ? " lap-neg" : ""}`} style={{ bottom: `calc(${lvl(s.hi)} + 8px)` }}>{rpShort(s.value)}</div>
                  </div>
                ))}
              </div>
              <div className="lap-cats">
                {steps.map((s) => <div key={s.label}><strong>{s.label}</strong><span>{s.sub}</span></div>)}
              </div>
            </div>
            {/* phone: the same steps as horizontal bars */}
            <div className="lap-bridge-list">
              {steps.map((s) => (
                <div key={s.label} className="lap-bl-row">
                  <div className="lap-bl-head"><span>{s.label}</span><strong className={s.kind === "gain" ? "lap-pos" : s.kind === "loss" ? "lap-neg" : ""}>{rpShort(s.value)}</strong></div>
                  <div className="lap-bl-track">
                    <div className={`lap-bar lap-bar-${s.kind}`} style={{ left: `${(s.lo / axisMax) * 100}%`, width: `max(3px, ${((s.hi - s.lo) / axisMax) * 100}%)` }} />
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
        <p className="lap-foot">Penawaran yang masih menunggu klien atau gagal tidak dihitung di sini. Pembagiannya ada di bawah.</p>
      </section>

      <div className="lap-two">
        <section className="card lap-card">
          <h2 className="lap-h2">Laba per hasil penawaran</h2>
          <p className="lap-sub">Laba dari {r.outcome.reduce((s, o) => s + o.count, 0)} penawaran yang harganya sudah di-ACC.</p>
          {outTotal > 0 && (
            <div className="lap-stack" role="img" aria-label="Pembagian laba per hasil">
              {r.outcome.filter((o) => o.laba > 0).map((o) => (
                <div key={o.hasil} className={`lap-seg-${o.hasil}`} style={{ flexGrow: o.laba }} title={`${HASIL_LABEL[o.hasil]}: ${formatRp(o.laba)}`} />
              ))}
            </div>
          )}
          <div className="lap-out-head"><span>Hasil</span><span>Nilai penawaran</span><span>Laba</span></div>
          {r.outcome.map((o) => (
            <div key={o.hasil} className="lap-out-row">
              <div className="lap-out-name">
                <span className={`lap-key lap-seg-${o.hasil}`} />
                <div>
                  <div className={`lap-out-title lap-${o.hasil}-text`}><Icon name={HASIL_ICON[o.hasil]} />{HASIL_LABEL[o.hasil]}</div>
                  <div className="lap-small">{o.count} penawaran, {HASIL_NOTE[o.hasil]}</div>
                </div>
              </div>
              <div className="lap-out-pen">{rpShort(o.penawaran)}</div>
              <div className={`lap-out-laba${o.laba < 0 ? " lap-neg" : ""}`}>{rpShort(o.laba)}</div>
            </div>
          ))}
        </section>

        <section className="card lap-card">
          <h2 className="lap-h2">Pembayaran invoice</h2>
          {invTotal === 0 ? (
            <p className="lap-sub">Belum ada invoice dari penawaran berhasil di periode ini.</p>
          ) : (
            <>
              <p className="lap-sub">Dari {rpShort(invTotal)} yang ditagih (termasuk PPN), {Math.round((r.invoices.lunas.amount / invTotal) * 100)}% sudah lunas.</p>
              <div className="lap-inv-labels">
                <span className="lap-berhasil-text"><Icon name="ok" />Lunas, {r.invoices.lunas.count} invoice</span>
                <span className="lap-menunggu-text"><Icon name="wait" />Belum dibayar, {r.invoices.belum.count} invoice</span>
              </div>
              <div className="lap-stack" role="img" aria-label="Lunas dibanding belum dibayar">
                {r.invoices.lunas.amount > 0 && <div className="lap-seg-berhasil" style={{ flexGrow: r.invoices.lunas.amount }} title={`Lunas: ${formatRp(r.invoices.lunas.amount)}`} />}
                {r.invoices.belum.amount > 0 && <div className="lap-seg-menunggu" style={{ flexGrow: r.invoices.belum.amount }} title={`Belum dibayar: ${formatRp(r.invoices.belum.amount)}`} />}
              </div>
              <div className="lap-inv-figs"><span>{rpShort(r.invoices.lunas.amount)}</span><span>{rpShort(r.invoices.belum.amount)}</span></div>
            </>
          )}
          {r.invoices.tanpaInvoice > 0 && <p className="lap-small" style={{ marginTop: 10 }}>{r.invoices.tanpaInvoice} penawaran berhasil belum dijadikan invoice.</p>}
          {r.invoices.unpaid.length > 0 && (
            <>
              <div className="lap-small lap-strong" style={{ marginTop: 16 }}>Belum dibayar, paling lama dulu</div>
              {r.invoices.unpaid.slice(0, 5).map((x) => (
                <div key={x.id} className="lap-unpaid">
                  <div><Link href={`/mbp/${x.id}`} className="lap-strong">{x.invoiceNo}</Link><div className="lap-small">{x.client}{x.invoiceDate ? `, dibuat ${fmtDate(x.invoiceDate)}` : ""}</div></div>
                  <strong>{rpShort(x.tagihan)}</strong>
                </div>
              ))}
            </>
          )}
          {canSeeInvoices && <Link href="/klien" className="lap-link lap-noprint">Buka Klien &amp; Tagihan</Link>}
        </section>
      </div>

      <section className="card lap-card">
        <h2 className="lap-h2">Laba per bulan</h2>
        <p className="lap-sub">Laba dari penawaran berhasil, menurut tanggal penawaran.</p>
        <div className="lap-months" role="img" aria-label="Laba per bulan">
          {[0.25, 0.5, 0.75].map((k) => <div key={k} className="lap-grid" style={{ bottom: `${k * 100}%` }}><span>{rpShort(monthMax * k)}</span></div>)}
          {monthAvg > 0 && <div className="lap-avg" style={{ bottom: `${(monthAvg / monthMax) * 100}%` }} />}
          {r.months.map((m) => (
            <div key={m.key} className="lap-mcol" title={`${monthLabel(m.key, true)}: ${m.laba < 0 ? "rugi" : "laba"} ${formatRp(m.laba)} dari ${m.count} penawaran berhasil`}>
              <div className={`lap-mbar${m.laba < 0 ? " is-neg" : ""}`} style={{ height: `${(Math.abs(m.laba) / monthMax) * 100}%` }}>
                {((m.key === best.key && m.laba > 0) || (m.laba < 0 && m.laba === worst)) && <span>{rpShort(m.laba)}</span>}
              </div>
            </div>
          ))}
        </div>
        <div className="lap-mlabels">
          {r.months.map((m, i) => <span key={m.key} className={r.months.length > 6 && i % 2 ? "lap-odd" : ""}>{monthLabel(m.key, r.months.length > 12 || i === 0 || m.key.endsWith("-01"))}</span>)}
        </div>
        <div className="lap-mlegend">
          {best.laba > 0 && <span>Tertinggi: {monthLabel(best.key, true)}, {rpShort(best.laba)}</span>}
          {worst < 0 && <span>Batang merah berarti rugi</span>}
          {monthAvg > 0 && <span><i aria-hidden="true" />Rata-rata per bulan {rpShort(monthAvg)}</span>}
        </div>
      </section>

      <section className="card lap-card">
        <h2 className="lap-h2">Per klien</h2>
        <p className="lap-sub">Hanya penawaran berhasil, diurutkan dari laba terbesar.</p>
        {r.clients.length === 0 ? (
          <div className="lap-empty">Belum ada penawaran berhasil di periode ini.</div>
        ) : (
          <div className="lap-table-wrap">
            <table className="table lap-table">
              <thead><tr><th>Klien</th><th className="num">Penawaran</th><th className="num">Setelah diskon</th><th className="num">Modal</th><th className="num">Laba</th><th className="num">Margin</th><th>Bagian dari laba</th></tr></thead>
              <tbody>
                {r.clients.map((c) => {
                  const share = b.laba > 0 ? Math.max(c.laba, 0) / b.laba : 0;
                  return (
                    <tr key={c.client}>
                      <td data-label="Klien" className="lap-strong">{c.client}</td>
                      <td data-label="Penawaran" className="num">{c.count}</td>
                      <td data-label="Setelah diskon" className="num">{formatRp(c.penawaran)}</td>
                      <td data-label="Modal" className="num">{formatRp(c.modal)}</td>
                      <td data-label="Laba" className={`num lap-strong${c.laba < 0 ? " lap-neg" : ""}`}>{formatRp(c.laba)}</td>
                      <td data-label="Margin" className="num">{pct(margin(c.laba, c.penawaran))}</td>
                      <td data-label="Bagian dari laba" className="lap-wide"><div className="lap-share"><div><div style={{ width: `${(share / clientShareMax) * 100}%` }} /></div><span>{Math.round(share * 100)}%</span></div></td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot><tr><td>Total</td><td className="num">{b.count}</td><td className="num">{formatRp(b.penawaran)}</td><td className="num">{formatRp(b.modal)}</td><td className={`num ${loss ? "lap-neg" : "lap-pos"}`}>{formatRp(b.laba)}</td><td className="num">{pct(margin(b.laba, b.penawaran))}</td><td /></tr></tfoot>
            </table>
          </div>
        )}
      </section>

      <section className="card lap-card">
        <div className="lap-head">
          <div>
            <h2 className="lap-h2">Rincian per penawaran</h2>
            <p className="lap-sub">Semua penawaran di periode ini. Baris merah berarti harga penawaran di bawah modal.</p>
          </div>
          <div className="seg lap-noprint lap-hasil-seg">
            <Link className={`seg-opt${!hasilFilter ? " is-on" : ""}`} href={href({ hasil: undefined, semua: undefined })}>Semua {rows.length}</Link>
            <Link className={`seg-opt${hasilFilter === "berhasil" ? " is-on" : ""}`} href={href({ hasil: "berhasil", semua: undefined })}>Berhasil {counts.berhasil}</Link>
            <Link className={`seg-opt${hasilFilter === "menunggu" ? " is-on" : ""}`} href={href({ hasil: "menunggu", semua: undefined })}>Menunggu {counts.menunggu}</Link>
            <Link className={`seg-opt${hasilFilter === "gagal" ? " is-on" : ""}`} href={href({ hasil: "gagal", semua: undefined })}>Gagal {counts.gagal}</Link>
            <Link className={`seg-opt${hasilFilter === "rugi" ? " is-on" : ""}`} href={href({ hasil: "rugi", semua: undefined })}>Rugi {counts.rugi}</Link>
          </div>
        </div>
        {shown.length === 0 ? (
          <div className="lap-empty">Tidak ada penawaran untuk pilihan ini.</div>
        ) : (
          <div className="lap-table-wrap">
            <table className="table lap-table">
              <thead><tr><th>No. penawaran</th><th>Klien</th><th>Tanggal</th><th>Hasil</th><th className="num">Modal</th><th className="num">Setelah diskon</th><th className="num">Laba</th><th className="num">Margin</th><th>Invoice</th></tr></thead>
              <tbody>{shown.map((x) => <PenRow key={x.id} x={x} />)}</tbody>
            </table>
          </div>
        )}
        {listed.length > LIMIT && (
          <div className="lap-more lap-noprint">
            <span className="text-muted">Menampilkan {shown.length} dari {listed.length} penawaran</span>
            {!showAll && <Link className="btn btn-secondary" href={href({ semua: "1" })}>Tampilkan semua</Link>}
          </div>
        )}
      </section>

      <p className="lap-foot">
        Download Excel berisi semua tabel di halaman ini, satu sheet per tabel, untuk periode dan klien yang dipilih. Download PDF mencetak halaman ini seperti yang tampil.
      </p>
    </div>
  );
}

function PenRow({ x }: { x: ReportRow }) {
  const rugi = x.priced && x.laba < 0;
  return (
    <tr className={rugi ? "lap-row-rugi" : undefined}>
      <td data-label="No. penawaran"><Link href={`/mbp/${x.id}?from=penawaran`} className="lap-strong">{x.mbpNo}</Link></td>
      <td data-label="Klien">{x.client}</td>
      <td data-label="Tanggal" className="text-muted">{fmtDate(x.date)}</td>
      <td data-label="Hasil"><HasilTag h={x.hasil} /></td>
      <td data-label="Modal" className="num">{formatRp(x.modal)}</td>
      <td data-label="Setelah diskon" className="num">{x.priced ? formatRp(x.penawaran) : <span className="text-muted">Harga belum di-ACC</span>}</td>
      <td data-label="Laba" className={`num lap-strong${rugi ? " lap-neg" : x.hasil !== "berhasil" ? " text-muted" : ""}`}>
        {x.priced ? formatRp(x.laba) : "—"}
        {rugi && <div className="lap-note lap-neg"><Icon name="warn" size={12} />Rugi</div>}
        {!rugi && x.priced && x.hasil === "gagal" && <div className="lap-note">tidak jadi</div>}
        {x.priced && x.hasil === "dibatalkan" && <div className="lap-note">tidak dihitung</div>}
        {!rugi && x.priced && x.hasil === "menunggu" && <div className="lap-note">belum pasti</div>}
      </td>
      <td data-label="Margin" className={`num${rugi ? " lap-neg" : ""}`}>{x.priced ? pct(margin(x.laba, x.penawaran)) : "—"}</td>
      <td data-label="Invoice"><InvoiceTag s={x.invoice} /></td>
    </tr>
  );
}
