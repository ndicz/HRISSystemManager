import { db } from "@/lib/db";
import { requirePageAccess } from "@/lib/authz";
import { formatRp } from "@/lib/payroll";
import { MBP_STATUS_LABEL, MBP_STATUS_NOT_COUNTED, mbpValues } from "@/lib/mbpValue";

export default async function ProyekPage() {
  await requirePageAccess("/proyek");

  const mbps = await db.mbp.findMany({ include: { items: true, client: true }, orderBy: { createdAt: "desc" } });
  const rows = mbps.map((m) => ({
    id: m.id,
    mbpNo: m.mbpNo,
    client: m.client?.name ?? m.clientNameManual ?? "-",
    jobTitle: m.jobTitle ?? "-",
    status: m.status,
    counted: !MBP_STATUS_NOT_COUNTED.includes(m.status),
    ...mbpValues(m.items),
  }));

  const counted = rows.filter((r) => r.counted);
  const totalPenawaran = counted.reduce((s, r) => s + r.penawaran, 0);
  const totalMbp = counted.reduce((s, r) => s + r.nilaiMbp, 0);
  const totalLaba = totalPenawaran - totalMbp;
  const totalMargin = totalPenawaran > 0 ? (totalLaba / totalPenawaran) * 100 : 0;
  const tone = (n: number) => (n < 0 ? "var(--color-danger)" : undefined);

  return (
    <div>
      <div className="page-header" style={{ marginBottom: "var(--space-6)" }}>
        <h1 style={{ margin: 0 }}>Rugi Laba Project</h1>
        <p style={{ margin: "var(--space-1) 0 0", opacity: 0.6 }}>Nilai penawaran dikurangi nilai MBP per project, sebelum PPN</p>
      </div>

      <div className="grid-cols" style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: "var(--space-4)", marginBottom: "var(--space-4)" }}>
        <div className="card"><div className="card-kicker">Nilai penawaran</div><div className="card-title" style={{ fontSize: 20 }}>{formatRp(totalPenawaran)}</div></div>
        <div className="card"><div className="card-kicker">Nilai MBP</div><div className="card-title" style={{ fontSize: 20 }}>{formatRp(totalMbp)}</div></div>
        <div className="card"><div className="card-kicker">{totalLaba < 0 ? "Rugi" : "Laba"}</div><div className="card-title" style={{ fontSize: 20, color: tone(totalLaba) }}>{formatRp(totalLaba)}</div></div>
        <div className="card"><div className="card-kicker">Margin</div><div className="card-title" style={{ fontSize: 20, color: tone(totalLaba) }}>{totalMargin.toFixed(1)}%</div></div>
      </div>

      <div className="card">
        {rows.length === 0 ? (
          <p style={{ fontSize: 13, opacity: 0.6, margin: 0 }}>Belum ada dokumen MBP. Project muncul di sini begitu MBP dibuat.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="table">
              <thead>
                <tr>
                  <th>No. MBP</th>
                  <th>Klien</th>
                  <th>Pekerjaan</th>
                  <th>Status</th>
                  <th>Penawaran</th>
                  <th>Nilai MBP</th>
                  <th>Laba / Rugi</th>
                  <th>Margin</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} style={r.counted ? undefined : { opacity: 0.5 }}>
                    <td className="text-muted">{r.mbpNo}</td>
                    <td>{r.client}</td>
                    <td>{r.jobTitle}</td>
                    <td><span className={"tag " + (r.status === "disetujui_klien" ? "tag-accent" : r.counted ? "tag-neutral" : "tag-danger")}>{MBP_STATUS_LABEL[r.status] ?? r.status}</span></td>
                    <td>{formatRp(r.penawaran)}</td>
                    <td>{formatRp(r.nilaiMbp)}</td>
                    <td style={{ fontWeight: 600, color: tone(r.laba) }}>{formatRp(r.laba)}</td>
                    <td style={{ color: tone(r.laba) }}>{r.marginPct.toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p style={{ fontSize: 12, opacity: 0.6, margin: "var(--space-3) 0 0" }}>
          Total di atas tidak menghitung MBP yang dibatalkan atau ditolak klien (baris pudar). Penawaran diisi dari halaman Nilai Penawaran, nilai MBP dari halaman Nilai MBP.
        </p>
      </div>
    </div>
  );
}
