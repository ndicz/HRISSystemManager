import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requirePageAccess } from "@/lib/authz";
import { formatRp } from "@/lib/payroll";
import { mbpBudgetOf, penawaranBudgetOf, extraCostLabel } from "@/lib/mbpValue";
import { companyOf } from "@/lib/companies";
import { BASE_PATH } from "@/lib/basePath";
import { MbpDetailActions, MbpDraftActions } from "@/components/MbpDetailActions";

const fmtDate = (d: Date | null | undefined) => (d ? d.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" }) : "—");

type Step = { title: string; note: string; s: "done" | "now" | "todo" | "fail" };

// Detail of one MBP / penawaran, and the one place it is changed. Shown as
// the sheet the client receives (kop of the chosen company on top), with
// the flow, the actions and the margin in a rail beside it.
export default async function MbpDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string }> }) {
  const session = await requirePageAccess("/mbp");
  if (session.user.role === "EMPLOYEE") redirect("/akses-ditolak");
  const { id } = await params;
  // opened from the Penawaran tab or from the MBP tab — back goes there
  const fromPenawaran = (await searchParams).from === "penawaran";
  const mbp = await db.mbp.findUnique({
    where: { id },
    include: { client: true, items: { orderBy: { id: "asc" } }, requests: { select: { reqNo: true } } },
  });
  if (!mbp) notFound();

  const cost = mbpBudgetOf(mbp);
  const pen = penawaranBudgetOf(mbp);
  const acc = !!mbp.priceAccAt;
  const priced = acc || !!mbp.priceDraftAt;
  const laba = pen.afterDiscount - cost.grand;
  const reqNos = [...new Set(mbp.requests.map((r) => r.reqNo).filter(Boolean))];
  const clientName = mbp.client?.name ?? mbp.clientNameManual ?? null;
  const row = {
    ...mbp,
    clientName: clientName ?? "-",
    items: mbp.items.map((i) => ({ ...i, price: i.price ?? 0, cost: i.cost ?? 0 })),
  };
  const [clients, sites] = mbp.isDraft
    ? await Promise.all([
      db.client.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
      db.site.findMany({ select: { name: true }, orderBy: { name: "asc" } }),
    ])
    : [[], []];

  const state: { label: string; tone?: "good" | "bad" } =
    mbp.isDraft ? { label: "Draft MBP" }
    : mbp.status === "dibatalkan" ? { label: "Dibatalkan", tone: "bad" }
    : mbp.status === "ditolak_klien" ? { label: "Gagal", tone: "bad" }
    : mbp.invoiceBjId ? { label: "Sudah jadi invoice", tone: "good" }
    : mbp.status === "disetujui_klien" ? { label: "Berhasil", tone: "good" }
    : acc ? { label: mbp.status === "terkirim" ? "Terkirim ke klien" : "Siap dikirim" }
    : { label: "Menunggu ACC harga" };

  const steps: Step[] = [
    { title: "Request barang", note: reqNos.length ? reqNos.join(", ") : "Dibuat langsung, tanpa request", s: "done" },
    { title: "MBP", note: mbp.isDraft ? "Masih draft, belum bernomor" : `${mbp.mbpNo}, ${fmtDate(mbp.date)}`, s: mbp.isDraft ? "now" : "done" },
    {
      title: "Cek & ACC harga",
      note: acc ? `ACC ${fmtDate(mbp.priceAccAt)}` : mbp.priceDraftAt ? "Harga masih draft" : "Belum dicek",
      s: acc ? "done" : mbp.isDraft ? "todo" : "now",
    },
    {
      title: "Jawaban klien",
      note: mbp.status === "disetujui_klien" ? "Berhasil" : mbp.status === "ditolak_klien" ? "Gagal" : acc ? "Menunggu jawaban" : "Setelah harga di-ACC",
      s: mbp.status === "disetujui_klien" ? "done" : mbp.status === "ditolak_klien" ? "fail" : acc && mbp.status !== "dibatalkan" ? "now" : "todo",
    },
    {
      title: "Invoice",
      note: mbp.invoiceBjId ? "Sudah dibuat" : mbp.status === "disetujui_klien" ? "Bisa dijadikan invoice" : "Setelah penawaran berhasil",
      s: mbp.invoiceBjId ? "done" : mbp.status === "disetujui_klien" ? "now" : "todo",
    },
  ];
  if (mbp.status === "dibatalkan") steps.forEach((x) => { if (x.s === "now") x.s = "todo"; });

  const co = mbp.companyKey ? companyOf(mbp.companyKey) : null;
  const costShare = pen.afterDiscount > 0 ? Math.min(100, (cost.grand / pen.afterDiscount) * 100) : 100;

  return (
    <div className="mbpd">
      <div>
        <Link href={fromPenawaran ? "/mbp?tab=penawaran" : "/mbp"} className="btn btn-secondary mbpd-back">
          &larr; Kembali ke {fromPenawaran ? "Penawaran" : "MBP"}
        </Link>
      </div>

      <div className="mbpd-head">
        <div>
          <h1 className="mbpd-no">{mbp.isDraft ? "Draft MBP" : mbp.mbpNo}</h1>
          <p className="mbpd-sub">
            {clientName ?? "Klien belum diisi"}
            {mbp.jobTitle ? <>, pekerjaan {mbp.jobTitle}</> : null}
          </p>
        </div>
        <span className="mbpd-state" data-tone={state.tone}>{state.label}</span>
      </div>

      <div className="mbpd-layout">
        <article className="mbpd-sheet" aria-label="Isi penawaran">
          {co ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="mbpd-kop" data-small={co.kopMaxHeight ? "" : undefined} src={`${BASE_PATH}${co.kop}`} alt={`Kop surat ${co.name}`} />
          ) : (
            <div className="mbpd-kop-missing">Kop surat muncul di sini setelah perusahaan dipilih saat Cek &amp; ACC harga.</div>
          )}
          <dl className="mbpd-meta">
            <div><dt>No. Penawaran</dt><dd>{mbp.isDraft ? "Belum bernomor" : mbp.mbpNo}</dd></div>
            <div><dt>Kepada</dt><dd>{clientName ?? "—"}</dd></div>
            <div><dt>Tanggal</dt><dd>{fmtDate(mbp.date)}</dd></div>
            <div><dt>Penanda tangan</dt><dd>{mbp.signerName || "—"}</dd></div>
          </dl>

          <div style={{ overflowX: "auto" }}>
            <table className="mbpd-items">
              <thead>
                <tr>
                  <th>Barang</th><th className="num">Vol</th>
                  <th className="num">Harga MBP</th><th className="num">Harga penawaran</th><th className="num">Jumlah</th>
                </tr>
              </thead>
              <tbody>
                {mbp.items.map((it) => (
                  <tr key={it.id}>
                    <td>
                      {it.desc}{it.unit ? <span className="cost"> ({it.unit})</span> : null}
                      {it.spec ? <span className="spec">{it.spec}</span> : null}
                    </td>
                    <td className="num">{it.qty}</td>
                    <td className="num cost">{formatRp(it.cost ?? 0)}</td>
                    <td className="num">{priced ? formatRp(it.price ?? 0) : "—"}</td>
                    <td className="num">{priced ? formatRp((it.price ?? 0) * it.qty) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {priced ? (
            <div className="mbpd-totals">
              <div><span>Subtotal</span><span>{formatRp(pen.total)}</span></div>
              {pen.lines.map((x, j) => <div key={j}><span>{extraCostLabel(x)}</span><span>{formatRp(x.amount)}</span></div>)}
              {pen.discount > 0 && (
                <>
                  <div><span>Harga sebelum diskon</span><span>{formatRp(pen.beforeDiscount)}</span></div>
                  <div className="minus"><span>Diskon</span><span>&minus;{formatRp(pen.discount)}</span></div>
                  <div><span>Harga setelah diskon</span><span>{formatRp(pen.afterDiscount)}</span></div>
                </>
              )}
              {mbp.withPpn && <div><span>PPN {mbp.ppnPercent}%</span><span>{formatRp(pen.tax)}</span></div>}
              <div className="grand"><span>Total</span><span>{formatRp(pen.grand)}</span></div>
            </div>
          ) : (
            <p className="mbpd-pending">Harga penawaran belum diisi. Buka Cek &amp; ACC harga untuk mengisinya.</p>
          )}
          {priced && !acc && <p className="mbpd-pending">Harga ini masih draft dan belum di-ACC, jadi belum bisa dicetak.</p>}
        </article>

        <aside className="mbpd-rail">
          <section className="mbpd-panel">
            <h2>Aksi</h2>
            {mbp.isDraft
              ? <MbpDraftActions mbp={row} clients={clients} siteNames={sites.map((x) => x.name)} />
              : <MbpDetailActions mbp={row} />}
          </section>

          <section className="mbpd-panel mbpd-margin">
            <h2>{priced && laba < 0 ? "Rugi" : "Laba"}</h2>
            {priced ? (
              <>
                <p className="laba" data-loss={laba < 0 ? "" : undefined}>{formatRp(laba)}</p>
                <div className="mbpd-margin-bar" data-loss={laba < 0 ? "" : undefined} role="img" aria-label={`Modal MBP ${Math.round(costShare)}% dari harga penawaran`}>
                  <span style={{ width: `${costShare}%` }} />
                </div>
                <dl>
                  <div><dt>Penawaran setelah diskon</dt><dd>{formatRp(pen.afterDiscount)}</dd></div>
                  <div><dt>Grand total MBP</dt><dd>{formatRp(cost.grand)}</dd></div>
                </dl>
                <p style={{ marginTop: 10 }}>Dihitung sebelum PPN.{!acc && " Masih draft."}</p>
              </>
            ) : (
              <>
                <dl><div><dt>Grand total MBP</dt><dd>{formatRp(cost.grand)}</dd></div></dl>
                <p style={{ marginTop: 10 }}>Laba muncul setelah harga penawaran diisi.</p>
              </>
            )}
          </section>

          <section className="mbpd-panel">
            <h2>Alur dokumen</h2>
            <ol className="mbpd-flow">
              {steps.map((x) => (
                <li key={x.title} data-s={x.s} aria-current={x.s === "now" ? "step" : undefined}>
                  <b>{x.title}</b>
                  <small>{x.note}</small>
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </div>
  );
}
