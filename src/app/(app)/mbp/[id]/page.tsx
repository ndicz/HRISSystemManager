import { dateWib } from "@/lib/dates";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requirePageAccess } from "@/lib/authz";
import { formatRp } from "@/lib/payroll";
import { signerOptions } from "@/lib/signers";
import { mbpBudgetOf, mbpLock, MBP_LOCK_TEXT, penawaranBudgetOf, extraCostLabel } from "@/lib/mbpValue";
import { invoiceBjTotal } from "@/lib/finance";
import { companyOf } from "@/lib/companies";
import { MbpToolActions, MissingSignerForm, MbpDecisionBanner, MbpDraftActions } from "@/components/MbpDetailActions";
import { MbpForm } from "@/components/MbpForm";
import { mbpSideOf, hidePenawaranPrices } from "@/lib/mbpAccess";
import { Linkify } from "@/components/Linkify";
import { canAccess, mbpRoleOf } from "@/lib/rbac";

const STATUS_LABEL: Record<string, string> = {
  draft: "Belum dikirim", terkirim: "Terkirim", disetujui_klien: "Berhasil", ditolak_klien: "Gagal", dibatalkan: "Dibatalkan",
};
const STATUS_TAG: Record<string, string> = {
  draft: "tag-neutral", terkirim: "tag-info", disetujui_klien: "tag-success", ditolak_klien: "tag-danger", dibatalkan: "tag-danger",
};
const fmtDate = (d: Date | null | undefined) => (d ? dateWib(d, { day: "numeric", month: "long", year: "numeric" }) : "—");
const fmtShort = (d: Date | null | undefined) => (d ? dateWib(d, { day: "numeric", month: "short", year: "numeric" }) : "");

type StepState = "done" | "current" | "todo" | "failed";

// Detail of one MBP / penawaran — reachable at any stage, also after the
// prices are ACC'd, so the figures can always be looked at. Every change
// to it is made here too (see MbpDetailActions).
export default async function MbpDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string; ubah?: string }> }) {
  const session = await requirePageAccess("/mbp");
  const role = mbpRoleOf(session.user.role, session.user.mbpView);
  if (role === "EMPLOYEE") redirect("/akses-ditolak");
  const { id } = await params;
  // opened from the Penawaran tab or from the MBP tab — back goes there
  const { from, ubah } = await searchParams;
  const fromPenawaran = from === "penawaran";
  const mbp = await db.mbp.findUnique({
    where: { id },
    include: { client: true, items: { orderBy: { id: "asc" } }, requests: { select: { reqNo: true } }, invoiceBj: { include: { items: true } } },
  });
  if (!mbp) notFound();
  // MBP and penawaran are two people's jobs: Admin MBP (side "mbp") never
  // gets the selling price, Marketing (side "penawaran") never a draft MBP.
  const side = mbpSideOf(role);
  if (side === "penawaran" && mbp.isDraft) notFound();
  const showPen = side !== "mbp";
  const canSeeInvoices = canAccess(session.user.role, "/klien", session.user.pageAccess);

  const cost = mbpBudgetOf(mbp);
  const pen = penawaranBudgetOf(mbp);
  const acc = !!mbp.priceAccAt;
  const priced = showPen && (acc || !!mbp.priceDraftAt);
  const laba = pen.afterDiscount - cost.grand;
  const margin = pen.afterDiscount > 0 ? (laba / pen.afterDiscount) * 100 : 0;
  const reqNos = [...new Set(mbp.requests.map((r) => r.reqNo).filter(Boolean))];
  const clientName = mbp.client?.name ?? mbp.clientNameManual ?? "—";
  const { invoiceBj, ...doc } = mbp;
  const fullRow = {
    ...doc,
    clientName: mbp.client?.name ?? mbp.clientNameManual ?? "-",
    items: mbp.items.map((i) => ({ ...i, price: i.price ?? 0, cost: i.cost ?? 0 })),
  };
  // only what this person may see is handed to the client components
  const row = showPen ? fullRow : hidePenawaranPrices(fullRow);
  const invoice = invoiceBj && {
    id: invoiceBj.id, invoiceNo: invoiceBj.invoiceNo, status: invoiceBj.status,
    total: invoiceBjTotal(invoiceBj.items, invoiceBj.discountPercent, invoiceBj.withPpn, invoiceBj.ppnPercent),
  };
  const paid = invoiceBj?.status === "lunas";
  const invoiceCancelled = invoiceBj?.status === "dibatalkan";
  // once the invoice is paid, that is the status that matters
  const statusLabel = paid ? "Lunas" : invoiceCancelled ? "Invoice dibatalkan" : STATUS_LABEL[mbp.status] ?? mbp.status;
  // The MBP side changes a created MBP right on this page (?ubah=1), until its
  // penawaran is opened, saved as a draft or ACC'd.
  const ownsMbp = side !== "penawaran" && !mbp.isDraft;
  const lock = mbpLock(mbp);
  const editing = ownsMbp && !lock && ubah === "1";
  const here = `/mbp/${mbp.id}?from=${fromPenawaran ? "penawaran" : "mbp"}`;
  const [clients, sites] = mbp.isDraft || editing
    ? await Promise.all([
      db.client.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
      db.site.findMany({ select: { name: true }, orderBy: { name: "asc" } }),
    ])
    : [[], []];

  const signers = mbp.isDraft || editing || showPen ? await signerOptions() : [];

  // Where this penawaran is: MBP → harga ACC → hasil klien → invoice
  const open = mbp.status === "draft" || mbp.status === "terkirim";
  const steps: { title: string; note: string; state: StepState }[] = [
    mbp.isDraft
      ? { title: "MBP (draft)", note: "Belum bernomor", state: "current" }
      : { title: "MBP dibuat", note: fmtShort(mbp.createdAt), state: "done" },
    acc
      ? { title: "Harga di-ACC", note: fmtShort(mbp.priceAccAt), state: "done" }
      : { title: "Harga di-ACC", note: mbp.priceDraftAt ? "Draft harga tersimpan" : "Belum dicek", state: mbp.isDraft ? "todo" : "current" },
    mbp.status === "disetujui_klien" ? { title: "Hasil klien", note: "Berhasil", state: "done" }
      : mbp.status === "ditolak_klien" ? { title: "Hasil klien", note: "Gagal", state: "failed" }
        : mbp.status === "dibatalkan" ? { title: "Hasil klien", note: "Dibatalkan", state: "failed" }
          : { title: "Hasil klien", note: acc && open && !mbp.isDraft ? "Menunggu jawaban" : "Setelah harga di-ACC", state: acc && open && !mbp.isDraft ? "current" : "todo" },
    mbp.invoiceBjId ? { title: "Invoice dikirim", note: invoiceBj?.invoiceNo ?? "", state: "done" }
      : mbp.status === "disetujui_klien" ? { title: "Invoice dikirim", note: "Siap dijadikan invoice", state: "current" }
        : { title: "Invoice dikirim", note: "Setelah berhasil", state: "todo" },
    paid ? { title: "Lunas", note: "Pembayaran dikonfirmasi", state: "done" }
      : invoiceCancelled ? { title: "Lunas", note: "Invoice dibatalkan", state: "failed" }
      : mbp.invoiceBjId ? { title: "Lunas", note: "Belum dibayar", state: "current" }
        : { title: "Lunas", note: "Setelah klien membayar", state: "todo" },
  ];

  const kind = fromPenawaran ? "penawaran" : "MBP";

  return (
    <div className="mbpd">
      <div style={{ display: "flex", alignItems: "center", gap: "var(--space-4)", flexWrap: "wrap" }}>
        <Link href={fromPenawaran ? "/mbp?tab=penawaran" : "/mbp"} className="btn btn-secondary" style={{ fontSize: 17, fontWeight: 600, padding: "12px 24px", minHeight: 48 }}>
          &larr; Kembali ke {fromPenawaran ? "Penawaran" : "MBP"}
        </Link>
      </div>

      <section className="mbpd-card mbpd-head">
        <div className="mbpd-head-top">
          <div style={{ display: "flex", flexDirection: "column", gap: 10, minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span className="card-kicker" style={{ fontSize: 11 }}>Detail {kind}</span>
              {mbp.isDraft
                ? <span className="tag tag-warning tag-dot">Draft MBP</span>
                : <span className={`tag tag-dot ${STATUS_TAG[mbp.status] ?? "tag-neutral"}`}>{statusLabel}</span>}
              {!mbp.isDraft && showPen && (acc
                ? <span className="tag tag-success">Harga ACC · {fmtShort(mbp.priceAccAt)}</span>
                : mbp.priceDraftAt
                  ? <span className="tag tag-warning">Harga masih draft</span>
                  : <span className="tag tag-neutral">Harga belum dicek</span>)}
            </div>
            <h1 className="mbpd-title">{mbp.isDraft ? "Draft MBP" : mbp.mbpNo}</h1>
            <p className="mbpd-sub">{mbp.trxNo ? `${mbp.trxNo} · ` : ""}{clientName}{mbp.jobTitle ? ` · ${mbp.jobTitle}` : ""}</p>
          </div>
          <div className="mbpd-tools">
            {mbp.isDraft
              ? <MbpDraftActions mbp={row} />
              : editing ? <Link className="btn btn-secondary" href={here}>Batal ubah</Link>
              : <>{ownsMbp && !lock && <Link className="btn btn-secondary" href={`${here}&ubah=1`}>Ubah MBP</Link>}<MbpToolActions mbp={row} signers={signers} side={side} canPrintInvoice={canSeeInvoices || side !== "mbp"} /></>}
          </div>
        </div>
        {/* the lock is news to the MBP side only while the penawaran is still going */}
        {ownsMbp && lock && lock !== "closed" && !fromPenawaran && <p className="flow-note" style={{ margin: 0 }}>{MBP_LOCK_TEXT[lock]}</p>}
        <ol className="mbpd-steps" aria-label="Tahap penawaran">
          {steps.map((s, k) => (
            <li key={s.title} className="mbpd-step" data-state={s.state}>
              <div className="mbpd-step-bar" />
              <div className="mbpd-step-title">{k + 1} · {s.title}</div>
              <div className="mbpd-step-note">{s.note || "—"}</div>
            </li>
          ))}
        </ol>
      </section>

      {!mbp.isDraft && !editing && showPen && <MbpDecisionBanner mbp={row} invoice={invoice} invoiceHref={canSeeInvoices ? "/klien" : undefined} canPay />}

      {/* a draft is filled in right here; the read-only detail comes once it's created */}
      {mbp.isDraft && (
        <MbpForm
          clients={clients}
          siteNames={sites.map((x) => x.name)} signers={signers}
          reqNos={reqNos.filter((n): n is string => !!n)}
          initial={{ ...row, draftId: mbp.id }}
        />
      )}

      {editing && (
        <MbpForm
          clients={clients}
          siteNames={sites.map((x) => x.name)} signers={signers}
          reqNos={reqNos.filter((n): n is string => !!n)}
          initial={{ ...row, editId: mbp.id }}
          backHref={here}
        />
      )}
      {!mbp.isDraft && !editing && <><div className="mbpd-kpis">
        <div className="mbpd-kpi">
          <div className="mbpd-kicker">Grand total MBP</div>
          <div className="mbpd-kpi-value">{formatRp(cost.grand)}</div>
          <div className="mbpd-kpi-note">Modal: {mbp.items.length} barang{cost.lines.length ? ` + ${cost.lines.length} biaya tambahan` : ""}</div>
        </div>
        {showPen && <div className="mbpd-kpi">
          <div className="mbpd-kicker">Total penawaran</div>
          <div className="mbpd-kpi-value">{priced ? formatRp(pen.grand) : "—"}</div>
          <div className="mbpd-kpi-note">
            {priced
              ? [mbp.withPpn ? `Termasuk PPN ${mbp.ppnPercent}%` : "Tanpa PPN", pen.discount ? `diskon ${formatRp(pen.discount)}` : null].filter(Boolean).join(" · ")
              : "Harga penawaran belum dicek"}
          </div>
        </div>}
        {showPen && <div className="mbpd-kpi" data-tone={priced && laba < 0 ? "loss" : "profit"}>
          <div className="mbpd-kicker">{priced && laba < 0 ? "Rugi" : "Laba"}</div>
          {priced ? (
            <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
              <div className="mbpd-kpi-value">{formatRp(laba)}</div>
              <span className="mbpd-margin" data-loss={laba < 0 ? "" : undefined}>{margin.toLocaleString("id-ID", { maximumFractionDigits: 1 })}%</span>
            </div>
          ) : (
            <div className="mbpd-kpi-value">—</div>
          )}
          <div className="mbpd-kpi-note">{priced ? (acc ? "Setelah diskon, sebelum PPN" : "Masih draft — belum di-ACC") : "Muncul setelah harga dicek"}</div>
        </div>}
      </div>

      <div className="mbpd-body">
        <div className="mbpd-main">
          <section className="mbpd-card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, flexWrap: "wrap", marginBottom: "var(--space-4)" }}>
              <h2 className="mbpd-h2" style={{ margin: 0 }}>Barang</h2>
              {showPen && <div className="mbpd-legend">
                <span><i style={{ background: "#f1eee9" }} />Harga MBP (modal)</span>
                <span><i style={{ background: "var(--color-accent-100)", border: "1px solid var(--color-accent-200)" }} />Harga penawaran</span>
              </div>}
            </div>
            <div className="table-wrap">
            <table className="table table-full mbpd-table">
              <thead>
                <tr>
                  <th scope="col">No</th>
                  <th scope="col">Barang</th>
                  <th scope="col">Satuan</th>
                  <th scope="col" className="num">Vol</th>
                  <th scope="col" className="num col-mbp">Harga MBP</th>
                  <th scope="col" className="num col-mbp">Jumlah MBP</th>
                  {showPen && <th scope="col" className="num col-pen">Harga penawaran</th>}
                  {showPen && <th scope="col" className="num col-pen">Jumlah penawaran</th>}
                </tr>
              </thead>
              <tbody>
                {mbp.items.map((it, k) => (
                  <tr key={it.id}>
                    <td className="text-muted">{k + 1}</td>
                    <td style={{ whiteSpace: "normal", minWidth: 200 }}>
                      <div style={{ fontWeight: 500 }}>{it.desc}</div>
                      {it.spec ? <div className="text-muted" style={{ fontSize: 12 }}>{it.spec}</div> : null}
                      {it.note ? <div style={{ fontSize: 13, color: "var(--color-neutral-700)", overflowWrap: "anywhere" }}><Linkify text={it.note} /></div> : null}
                    </td>
                    <td className="text-muted">{it.unit || "—"}</td>
                    <td className="num">{it.qty}</td>
                    <td className="num col-mbp">{formatRp(it.cost ?? 0)}</td>
                    <td className="num col-mbp">{formatRp((it.cost ?? 0) * it.qty)}</td>
                    {showPen && <td className="num col-pen">{priced ? formatRp(it.price ?? 0) : "—"}</td>}
                    {showPen && <td className="num col-pen" style={{ fontWeight: 600 }}>{priced ? formatRp((it.price ?? 0) * it.qty) : "—"}</td>}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td />
                  <td>Total barang</td>
                  <td />
                  <td />
                  <td className="col-mbp" />
                  <td className="num col-mbp">{formatRp(cost.total)}</td>
                  {showPen && <td className="col-pen" />}
                  {showPen && <td className="num col-pen" style={{ color: "var(--color-accent-800)" }}>{priced ? formatRp(pen.total) : "—"}</td>}
                </tr>
              </tfoot>
            </table>
            </div>
          </section>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "var(--space-6)" }}>
            <section className="mbpd-card">
              <h2 className="mbpd-h2">Rincian MBP</h2>
              <SumRow label="Total barang" value={cost.total} />
              {cost.lines.map((x, j) => <SumRow key={j} label={extraCostLabel(x)} value={x.amount} />)}
              <SumRow label="Grand total MBP" value={cost.grand} strong />
            </section>
            {showPen && <section className="mbpd-card">
              <h2 className="mbpd-h2">Rincian penawaran</h2>
              {priced ? (
                <>
                  <SumRow label="Subtotal" value={pen.total} />
                  {pen.lines.map((x, j) => <SumRow key={j} label={extraCostLabel(x)} value={x.amount} />)}
                  <SumRow label="Harga sebelum diskon" value={pen.beforeDiscount} />
                  <SumRow label="Diskon" value={-pen.discount} danger={pen.discount > 0} />
                  <SumRow label="Harga setelah diskon" value={pen.afterDiscountOnly} />
                  {pen.nego > 0 && <SumRow label="Potongan harga (nego)" value={-pen.nego} danger />}
                  {pen.nego > 0 && <SumRow label="Harga setelah nego" value={pen.afterDiscount} />}
                  {mbp.withPpn && <SumRow label={`PPN ${mbp.ppnPercent}%`} value={pen.tax} />}
                  <SumRow label="Total penawaran" value={pen.grand} strong accent />
                  {!acc && <p className="text-muted" style={{ fontSize: 12, margin: "var(--space-2) 0 0" }}>Masih draft — belum di-ACC.</p>}
                </>
              ) : (
                <p className="text-muted" style={{ fontSize: 14, margin: 0 }}>Harga penawaran belum dicek.</p>
              )}
            </section>}
          </div>
        </div>

        <aside className="mbpd-side">
          <section className="mbpd-card">
            <h2 className="mbpd-h2">Informasi</h2>
            <dl className="mbpd-info">
              <Info label="Transaction Number">{mbp.trxNo ?? "—"}</Info>
              <Info label="No. penawaran">{mbp.isDraft ? "— (draft MBP, belum bernomor)" : mbp.mbpNo}</Info>
              <Info label="Klien">{clientName}</Info>
              <Info label="Pekerjaan">{mbp.jobTitle || "—"}</Info>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 14 }}>
                <Info label="Tanggal">{fmtDate(mbp.date)}</Info>
                <Info label="Status">{mbp.isDraft ? "Draft MBP" : statusLabel}</Info>
              </div>
              <Info label="Perusahaan (kop)">{mbp.companyKey ? companyOf(mbp.companyKey).name : "Belum dipilih"}</Info>
              <Info label="Penanda tangan">{mbp.signerName || (acc && showPen && !mbp.invoiceBjId && mbp.status !== "dibatalkan" ? <MissingSignerForm mbpId={mbp.id} signers={signers} /> : "Belum diisi")}</Info>
            </dl>
          </section>
          <section className="mbpd-card">
            <h2 className="mbpd-h2">Dari request</h2>
            {reqNos.length ? (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {reqNos.map((n) => <span key={n} className="mbpd-chip">{n}</span>)}
              </div>
            ) : (
              <p className="text-muted" style={{ fontSize: 14, margin: 0 }}>Tidak dari request.</p>
            )}
          </section>
        </aside>
      </div></>}
    </div>
  );
}

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="mbpd-kicker">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function SumRow({ label, value, strong, danger, accent }: { label: string; value: number; strong?: boolean; danger?: boolean; accent?: boolean }) {
  return (
    <div className="mbpd-sum" data-strong={strong ? "" : undefined}>
      <span>{label}</span>
      <span style={{ color: danger ? "var(--color-danger-800)" : accent ? "var(--color-accent-800)" : undefined }}>{formatRp(value)}</span>
    </div>
  );
}
