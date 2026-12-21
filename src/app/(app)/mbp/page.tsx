import { db } from "@/lib/db";
import { mbpRequestVisibleTo } from "@/lib/mbpValue";
import { auth } from "@/auth";
import { MbpPageTabs } from "@/components/MbpPageTabs";
import { mbpSideOf, hidePenawaranPrices } from "@/lib/mbpAccess";
import { MyMbpRequestsPanel } from "@/components/MyMbpRequestsPanel";
import { MbpValueTable, type MbpValueDoc } from "@/components/MbpValueTable";
import { saveMbpValues } from "@/app/(app)/mbp/actions";

export default async function MbpPage() {
  const session = await auth();
  const isEmployeeRole = session?.user?.role === "EMPLOYEE";
  const mbpView = session?.user?.mbpView;

  // Narrow view: one person fills one side (selling price OR cost) per MBP
  // document. Only that side is selected from the database — the other one
  // never reaches this session, so profit can't be worked out from it.
  if (isEmployeeRole && (mbpView === "penawaran" || mbpView === "cost")) {
    const field = mbpView === "penawaran" ? "price" : "cost";
    const label = mbpView === "penawaran" ? "Nilai Penawaran" : "Nilai MBP";
    const mbps = await db.mbp.findMany({
      where: { status: { not: "dibatalkan" } },
      select: {
        id: true, mbpNo: true, clientNameManual: true, jobTitle: true, status: true, invoiceBjId: true,
        client: { select: { name: true } },
        items: { select: { id: true, desc: true, qty: true, price: field === "price", cost: field === "cost" }, orderBy: { id: "asc" } },
      },
      orderBy: { createdAt: "desc" },
    });
    const docs: MbpValueDoc[] = mbps.map((m) => ({
      id: m.id,
      mbpNo: m.mbpNo,
      client: m.client?.name ?? m.clientNameManual ?? "-",
      jobTitle: m.jobTitle ?? "-",
      status: m.status,
      locked: field === "price" && (!!m.invoiceBjId || m.status === "disetujui_klien" || m.status === "ditolak_klien"),
      items: m.items.map((i) => ({ id: i.id, desc: i.desc, qty: i.qty, value: (field === "price" ? i.price : i.cost) ?? 0 })),
    }));
    return (
      <div>
        <div className="page-header" style={{ marginBottom: "var(--space-6)" }}>
          <h1 style={{ margin: 0 }}>{label}</h1>
          <p style={{ margin: "var(--space-1) 0 0", opacity: 0.6 }}>
            {mbpView === "penawaran" ? "Isi harga jual per item untuk tiap dokumen MBP" : "Isi harga asli (cost) per item untuk tiap dokumen MBP"}
          </p>
        </div>
        <div className="card">
          <MbpValueTable docs={docs} label={label} save={saveMbpValues} />
        </div>
      </div>
    );
  }

  if (isEmployeeRole) {
    const [me, requestsRaw, itemsRaw, sites] = await Promise.all([
      session?.user?.id ? db.user.findUnique({ where: { id: session.user.id }, select: { employee: { select: { name: true } } } }) : null,
      session?.user?.id ? db.mbpRequest.findMany({ where: { createdById: session.user.id }, orderBy: { createdAt: "desc" } }) : [],
      db.inventoryItem.findMany({ where: { active: true, purpose: "mbp" }, select: { id: true, name: true, unit: true, price: true }, orderBy: { name: "asc" } }),
      db.site.findMany({ select: { name: true }, orderBy: { name: "asc" } }),
    ]);
    const siteNames = sites.map((s) => s.name);
    // Price/cost never reaches an EMPLOYEE session, not even zeroed-out in
    // devtools-inspectable payload form — it's office business, decided at
    // ACC/MBP-building time, not something the requester needs to see.
    const requests = requestsRaw.map((r) => ({ ...r, cost: 0 }));
    const items = itemsRaw.map((i) => ({ ...i, price: 0 }));

    return (
      <div>
        <div className="page-header" style={{ marginBottom: "var(--space-6)" }}>
          <h1 style={{ margin: 0 }}>Permintaan Barang</h1>
          <p style={{ margin: "var(--space-1) 0 0", opacity: 0.6 }}>Ajukan permintaan barang dan pantau status persetujuannya</p>
        </div>
        <MyMbpRequestsPanel requests={requests} items={items} siteNames={siteNames} myName={me?.employee?.name ?? session?.user?.name ?? ""} />
      </div>
    );
  }

  // MBP and penawaran are two people's jobs (see mbpSideOf): Admin MBP gets
  // the requests and the MBPs without selling prices, Marketing gets the
  // numbered MBPs only.
  const side = mbpSideOf(session?.user?.role ?? "");
  const [requests, mbpsRaw, items, employees, sites, clients] = await Promise.all([
    side === "penawaran" ? [] : db.mbpRequest.findMany({ where: mbpRequestVisibleTo(session?.user?.id ?? ""), orderBy: { createdAt: "desc" } }),
    db.mbp.findMany({ where: side === "penawaran" ? { isDraft: false } : undefined, include: { items: true, client: true }, orderBy: { createdAt: "desc" } }),
    db.inventoryItem.findMany({ where: { active: true, purpose: "mbp" }, select: { id: true, name: true, unit: true, price: true }, orderBy: { name: "asc" } }),
    db.employee.findMany({ where: { status: "aktif" }, select: { id: true, name: true, empCode: true }, orderBy: { name: "asc" } }),
    db.site.findMany({ select: { name: true }, orderBy: { name: "asc" } }),
    db.client.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const siteNames = sites.map((s) => s.name);
  const rows = mbpsRaw.map((m) => ({
    id: m.id,
    mbpNo: m.mbpNo,
    clientId: m.clientId,
    clientNameManual: m.clientNameManual,
    clientName: m.client?.name ?? m.clientNameManual ?? "-",
    date: m.date,
    jobTitle: m.jobTitle,
    signerName: m.signerName,
    withPpn: m.withPpn,
    ppnPercent: m.ppnPercent,
    ongkir: m.ongkir,
    dllPercent: m.dllPercent,
    extraCosts: m.extraCosts,
    discountKind: m.discountKind,
    discountValue: m.discountValue,
    priceAccAt: m.priceAccAt,
    priceDraftAt: m.priceDraftAt,
    companyKey: m.companyKey,
    isDraft: m.isDraft,
    reqNo: m.reqNo,
    status: m.status,
    invoiceBjId: m.invoiceBjId,
    items: m.items,
  }));
  const mbps = side === "mbp" ? rows.map(hidePenawaranPrices) : rows;

  return (
    <div>
      <div className="page-header" style={{ marginBottom: "var(--space-6)" }}>
        <h1 style={{ margin: 0 }}>{side === "penawaran" ? "Penawaran" : "MBP"}</h1>
        <p style={{ margin: "var(--space-1) 0 0", opacity: 0.6 }}>
          {side === "penawaran"
            ? "Tentukan harga jual, cetak penawaran dan catat jawaban klien"
            : side === "mbp"
              ? "Material Budget Plan — terima permintaan barang dan susun harga modal"
              : "Material Budget Plan — permintaan barang lapangan, persetujuan, dan penawaran ke klien"}
        </p>
      </div>

      <MbpPageTabs side={side} requests={requests} mbps={mbps} items={items} employees={employees} siteNames={siteNames} clients={clients} />
    </div>
  );
}
