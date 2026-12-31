import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requirePageAccess } from "@/lib/authz";
import { formatRp } from "@/lib/payroll";
import { mbpBudgetOf, penawaranBudgetOf, extraCostLabel } from "@/lib/mbpValue";
import { companyOf } from "@/lib/companies";
import { MbpDetailActions, MbpDraftActions } from "@/components/MbpDetailActions";

const STATUS_LABEL: Record<string, string> = {
  draft: "Belum dikirim", terkirim: "Terkirim", disetujui_klien: "Berhasil", ditolak_klien: "Gagal", dibatalkan: "Dibatalkan",
};
const fmtDate = (d: Date | null | undefined) => (d ? d.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" }) : "—");

// Read-only detail of one MBP / penawaran — reachable at any stage, also
// after the prices are ACC'd, so the figures can always be looked at.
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
  const laba = pen.afterDiscount - cost.grand;
  const reqNos = [...new Set(mbp.requests.map((r) => r.reqNo).filter(Boolean))];
  const row = {
    ...mbp,
    clientName: mbp.client?.name ?? mbp.clientNameManual ?? "-",
    items: mbp.items.map((i) => ({ ...i, price: i.price ?? 0, cost: i.cost ?? 0 })),
  };
  const [clients, sites] = mbp.isDraft
    ? await Promise.all([
      db.client.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
      db.site.findMany({ select: { name: true }, orderBy: { name: "asc" } }),
    ])
    : [[], []];
  const right = { textAlign: "right" } as const;

  const info: [string, React.ReactNode][] = [
    ["No. Penawaran", mbp.isDraft ? "— (draft MBP, belum bernomor)" : mbp.mbpNo],
    ["Klien", mbp.client?.name ?? mbp.clientNameManual ?? "—"],
    ["Pekerjaan", mbp.jobTitle || "—"],
    ["Tanggal", fmtDate(mbp.date)],
    ["Perusahaan (kop)", mbp.companyKey ? companyOf(mbp.companyKey).name : "Belum dipilih"],
    ["Status", STATUS_LABEL[mbp.status] ?? mbp.status],
    ["Harga penawaran", acc ? `ACC ${fmtDate(mbp.priceAccAt)}` : mbp.priceDraftAt ? `Draft (${fmtDate(mbp.priceDraftAt)})` : "Belum dicek"],
    ["Penanda tangan", mbp.signerName || "—"],
    ["Dari request", reqNos.length ? reqNos.join(", ") : "—"],
  ];

  return (
    <div>
      <div className="page-header" style={{ marginBottom: "var(--space-6)", display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "var(--space-4)", flexWrap: "wrap" }}>
        <div>
          <Link href={fromPenawaran ? "/mbp?tab=penawaran" : "/mbp"} className="btn btn-secondary" style={{ marginBottom: "var(--space-3)", fontSize: 17, fontWeight: 600, padding: "12px 24px", minHeight: 48 }}>
            &larr; Kembali ke {fromPenawaran ? "Penawaran" : "MBP"}
          </Link>
          <h1 style={{ margin: 0 }}>Detail {fromPenawaran ? "penawaran" : "MBP"} {mbp.isDraft ? "(draft)" : mbp.mbpNo}</h1>
        </div>
        <div style={{ display: "flex", gap: "var(--space-2)", flexWrap: "wrap" }}>
          {mbp.isDraft
            ? <MbpDraftActions mbp={row} clients={clients} siteNames={sites.map((x) => x.name)} />
            : <MbpDetailActions mbp={row} />}
        </div>
      </div>

      <div className="card" style={{ marginBottom: "var(--space-4)" }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: "var(--space-3)" }}>
          {info.map(([k, v]) => (
            <div key={k}>
              <div className="card-kicker">{k}</div>
              <div style={{ fontSize: 14, marginTop: 2 }}>{v}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="card" style={{ marginBottom: "var(--space-4)" }}>
        <div className="card-kicker" style={{ marginBottom: "var(--space-3)" }}>Barang</div>
        <div style={{ overflowX: "auto" }}>
          <table className="table">
            <thead>
              <tr>
                <th>No</th><th>Barang</th><th>Satuan</th><th style={right}>Vol</th>
                <th style={right}>Harga MBP</th><th style={right}>Jumlah MBP</th>
                <th style={right}>Harga penawaran</th><th style={right}>Jumlah penawaran</th>
              </tr>
            </thead>
            <tbody>
              {mbp.items.map((it, k) => (
                <tr key={it.id}>
                  <td>{k + 1}</td>
                  <td>{it.desc}{it.spec ? <div className="text-muted" style={{ fontSize: 12 }}>{it.spec}</div> : null}</td>
                  <td className="text-muted">{it.unit || "—"}</td>
                  <td style={right}>{it.qty}</td>
                  <td style={right}>{formatRp(it.cost ?? 0)}</td>
                  <td style={right}>{formatRp((it.cost ?? 0) * it.qty)}</td>
                  <td style={right}>{acc || mbp.priceDraftAt ? formatRp(it.price ?? 0) : "—"}</td>
                  <td style={right}>{acc || mbp.priceDraftAt ? formatRp((it.price ?? 0) * it.qty) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "var(--space-4)" }}>
        <div className="card">
          <div className="card-kicker" style={{ marginBottom: "var(--space-3)" }}>Rincian MBP</div>
          <SumRow label="Total barang" value={cost.total} />
          {cost.lines.map((x, j) => <SumRow key={j} label={extraCostLabel(x)} value={x.amount} />)}
          <SumRow label="Grand Total MBP" value={cost.grand} strong />
        </div>
        <div className="card">
          <div className="card-kicker" style={{ marginBottom: "var(--space-3)" }}>Rincian penawaran</div>
          {acc || mbp.priceDraftAt ? (
            <>
              <SumRow label="Subtotal" value={pen.total} />
              {pen.lines.map((x, j) => <SumRow key={j} label={extraCostLabel(x)} value={x.amount} />)}
              <SumRow label="Harga sebelum diskon" value={pen.beforeDiscount} />
              <SumRow label="Diskon" value={-pen.discount} />
              <SumRow label="Harga setelah diskon" value={pen.afterDiscount} />
              {mbp.withPpn && <SumRow label={`PPN ${mbp.ppnPercent}%`} value={pen.tax} />}
              <SumRow label="Total penawaran" value={pen.grand} strong />
              <div style={{ borderTop: "1px solid var(--color-border)", marginTop: "var(--space-2)", paddingTop: "var(--space-2)" }}>
                <SumRow label={`${laba < 0 ? "Rugi" : "Laba"} (setelah diskon, sebelum PPN)`} value={laba} strong danger={laba < 0} />
                {!acc && <p className="text-muted" style={{ fontSize: 12, margin: "var(--space-1) 0 0" }}>Masih draft — belum di-ACC.</p>}
              </div>
            </>
          ) : (
            <p className="text-muted" style={{ fontSize: 13, margin: 0 }}>Harga penawaran belum dicek.</p>
          )}
        </div>
      </div>
    </div>
  );
}

function SumRow({ label, value, strong, danger }: { label: string; value: number; strong?: boolean; danger?: boolean }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: "var(--space-3)", fontSize: 14, padding: "3px 0", fontWeight: strong ? 600 : undefined, color: danger ? "var(--color-danger)" : undefined }}>
      <span>{label}</span>
      <span>{formatRp(value)}</span>
    </div>
  );
}
