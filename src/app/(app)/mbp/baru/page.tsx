import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requirePageAccess } from "@/lib/authz";
import { signerOptions } from "@/lib/signers";
import { mbpRoleOf, mbpSideOf } from "@/lib/rbac";
import { MbpForm } from "@/components/MbpForm";

const STEPS = ["MBP dibuat", "Harga di-ACC", "Hasil klien", "Invoice dikirim", "Lunas"];

// A new MBP, filled in on its own page with the same look as the detail page
// it turns into. ?request=<id of any row> starts from that request form.
// Nothing is stored until "Simpan draft" or "Buat MBP".
export default async function NewMbpPage({ searchParams }: { searchParams: Promise<{ request?: string }> }) {
  const session = await requirePageAccess("/mbp");
  // the MBP side's work only (createMbp enforces the same)
  const role = mbpRoleOf(session.user.role, session.user.mbpView);
  if (role === "EMPLOYEE" || mbpSideOf(role) === "penawaran") redirect("/akses-ditolak");
  const { request: requestId } = await searchParams;

  const [clients, sites, signers, waiting] = await Promise.all([
    db.client.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.site.findMany({ select: { name: true }, orderBy: { name: "asc" } }),
    signerOptions(),
    db.mbpRequest.findMany({
      where: { status: "menunggu", mbpId: null },
      select: { id: true, itemName: true, unit: true, qty: true, cost: true, requesterName: true, reqNo: true, trxNo: true, clientId: true, clientName: true, projectTitle: true, note: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  const first = requestId ? waiting.find((r) => r.id === requestId) : undefined;
  const picked = first ? (first.reqNo ? waiting.filter((r) => r.reqNo === first.reqNo) : [first]) : [];
  const gone = !!requestId && !first;

  return (
    <div className="mbpd">
      <div>
        <Link href="/mbp" className="btn btn-secondary" style={{ fontSize: 17, fontWeight: 600, padding: "12px 24px", minHeight: 48 }}>&larr; Kembali ke MBP</Link>
      </div>
      {gone ? (
        <section className="mbpd-card">
          <h1 className="mbpd-h2">Request tidak bisa dipakai</h1>
          <p style={{ margin: 0 }}>Request ini sudah masuk MBP lain atau sudah ditolak. Statusnya ada di daftar MBP.</p>
        </section>
      ) : (
        <>
          <section className="mbpd-card mbpd-head">
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span className="card-kicker" style={{ fontSize: 11 }}>Detail MBP</span>
                <span className="tag tag-neutral tag-dot">Belum disimpan</span>
              </div>
              <h1 className="mbpd-title">MBP baru</h1>
              <p className="mbpd-sub">{first ? [first.trxNo, first.clientName, first.projectTitle].filter(Boolean).join(" · ") : "Nomor MBP keluar setelah dibuat"}</p>
            </div>
            <ol className="mbpd-steps" aria-label="Tahap penawaran">
              {STEPS.map((s, k) => (
                <li key={s} className="mbpd-step" data-state={k === 0 ? "current" : "todo"}>
                  <div className="mbpd-step-bar" />
                  <div className="mbpd-step-title">{k + 1} · {s}</div>
                  <div className="mbpd-step-note">{k === 0 ? "Sedang diisi" : "—"}</div>
                </li>
              ))}
            </ol>
          </section>
          <MbpForm
            clients={clients}
            siteNames={sites.map((s) => s.name)} signers={signers}
            reqNos={first?.reqNo ? [first.reqNo] : []}
            pendingRequests={first ? [] : waiting}
            initial={{
              clientId: first?.clientId ?? null, clientNameManual: first?.clientName ?? null,
              jobTitle: first?.projectTitle ?? null, signerName: null,
              items: picked.map((r) => ({ desc: r.itemName, unit: r.unit, note: r.note, qty: r.qty, cost: r.cost, price: 0, sourceRequestId: r.id })),
            }}
          />
        </>
      )}
    </div>
  );
}
