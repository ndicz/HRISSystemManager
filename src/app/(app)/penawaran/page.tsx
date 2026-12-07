import { db } from "@/lib/db";
import { requirePageAccess } from "@/lib/authz";
import { MbpValueTable, type MbpValueDoc } from "@/components/MbpValueTable";
import { savePenawaran } from "@/app/(app)/penawaran/actions";

export default async function Page() {
  await requirePageAccess("/penawaran");

  // Only this page's own figure is selected from the database — the other
  // side never reaches this session, so it can't be read from the payload.
  const mbps = await db.mbp.findMany({
    where: { status: { not: "dibatalkan" } },
    select: {
      id: true, mbpNo: true, clientNameManual: true, jobTitle: true, status: true, invoiceBjId: true,
      client: { select: { name: true } },
      items: { select: { id: true, desc: true, qty: true, price: true }, orderBy: { id: "asc" } },
    },
    orderBy: { createdAt: "desc" },
  });
  const docs: MbpValueDoc[] = mbps.map((m) => ({
    id: m.id,
    mbpNo: m.mbpNo,
    client: m.client?.name ?? m.clientNameManual ?? "-",
    jobTitle: m.jobTitle ?? "-",
    status: m.status,
    locked: !!m.invoiceBjId || m.status === "disetujui_klien" || m.status === "ditolak_klien",
    items: m.items.map((i) => ({ id: i.id, desc: i.desc, qty: i.qty, value: i.price })),
  }));

  return (
    <div>
      <div className="page-header" style={{ marginBottom: "var(--space-6)" }}>
        <h1 style={{ margin: 0 }}>Nilai Penawaran</h1>
        <p style={{ margin: "var(--space-1) 0 0", opacity: 0.6 }}>Isi harga jual per item untuk tiap dokumen MBP</p>
      </div>
      <div className="card">
        <MbpValueTable docs={docs} label="Nilai Penawaran" save={savePenawaran} />
      </div>
    </div>
  );
}
