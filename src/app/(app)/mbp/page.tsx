import { db } from "@/lib/db";
import { mbpRequestVisibleTo } from "@/lib/mbpValue";
import { mbpRequestLastModified } from "@/lib/auditInfo";
import { auth } from "@/auth";
import { MbpPageTabs } from "@/components/MbpPageTabs";
import { mbpSideOf, hidePenawaranPrices } from "@/lib/mbpAccess";
import { mbpRoleOf } from "@/lib/rbac";
import { MyMbpRequestsPanel } from "@/components/MyMbpRequestsPanel";
import { MbpValueTable, type MbpValueDoc } from "@/components/MbpValueTable";
import { saveMbpValues } from "@/app/(app)/mbp/actions";

export default async function MbpPage() {
  const session = await auth();
  const role = mbpRoleOf(session?.user?.role ?? "", session?.user?.mbpView);
  const isEmployeeRole = role === "EMPLOYEE";
  const mbpView = session?.user?.mbpView;

  // Narrow view: only fills in the selling price per MBP document. The cost
  // isn't even selected from the database, so profit can't be worked out.
  if (isEmployeeRole && mbpView === "penawaran") {
    const label = "Nilai Penawaran";
    const mbps = await db.mbp.findMany({
      where: { status: { not: "dibatalkan" } },
      select: {
        id: true, mbpNo: true, clientNameManual: true, jobTitle: true, status: true, invoiceBjId: true, priceAccAt: true,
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
      locked: !!m.priceAccAt || !!m.invoiceBjId || m.status === "disetujui_klien" || m.status === "ditolak_klien",
      items: m.items.map((i) => ({ id: i.id, desc: i.desc, qty: i.qty, value: i.price })),
    }));
    return (
      <div>
        <div className="page-header" style={{ marginBottom: "var(--space-6)" }}>
          <h1 style={{ margin: 0 }}>{label}</h1>
          <p style={{ margin: "var(--space-1) 0 0", opacity: 0.6 }}>
            Isi harga jual per item untuk tiap dokumen MBP
          </p>
        </div>
        <div className="card">
          <MbpValueTable docs={docs} label={label} save={saveMbpValues} />
        </div>
      </div>
    );
  }

  if (isEmployeeRole) {
    const [me, requestsRaw, itemsRaw, sites, clients] = await Promise.all([
      session?.user?.id ? db.user.findUnique({ where: { id: session.user.id }, select: { employee: { select: { name: true } } } }) : null,
      session?.user?.id ? db.mbpRequest.findMany({ where: { createdById: session.user.id }, orderBy: { createdAt: "desc" } }) : [],
      db.inventoryItem.findMany({ where: { active: true, purpose: "mbp" }, select: { id: true, name: true, unit: true, price: true }, orderBy: { name: "asc" } }),
      db.site.findMany({ select: { name: true }, orderBy: { name: "asc" } }),
      // names only, to say who a request is for
      db.client.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    ]);
    const siteNames = sites.map((s) => s.name);
    const lastModified = await mbpRequestLastModified(requestsRaw);
    // Price/cost never reaches an EMPLOYEE session, not even zeroed-out in
    // devtools-inspectable payload form — it's office business, decided at
    // ACC/MBP-building time, not something the requester needs to see.
    const requests = requestsRaw.map((r) => ({ ...r, cost: 0, ...lastModified.get(r.reqNo ?? r.id) }));
    const items = itemsRaw.map((i) => ({ ...i, price: 0 }));

    return (
      <div>
        <div className="page-header" style={{ marginBottom: "var(--space-6)" }}>
          <h1 style={{ margin: 0 }}>Permintaan Barang</h1>
          <p style={{ margin: "var(--space-1) 0 0", opacity: 0.6 }}>Ajukan permintaan barang dan pantau status persetujuannya</p>
        </div>
        <MyMbpRequestsPanel requests={requests} items={items} clients={clients} siteNames={siteNames} myName={me?.employee?.name ?? session?.user?.name ?? ""} />
      </div>
    );
  }

  // MBP and penawaran are two people's jobs (see mbpSideOf): Admin MBP gets
  // the requests and the MBPs without selling prices, Marketing gets the
  // numbered MBPs only.
  const side = mbpSideOf(role);
  const [requestsRaw, mbpsRaw, items, employees, sites, clients] = await Promise.all([
    side === "penawaran" ? [] : db.mbpRequest.findMany({ where: mbpRequestVisibleTo(session?.user?.id ?? ""), orderBy: { createdAt: "desc" } }),
    db.mbp.findMany({ where: side === "penawaran" ? { isDraft: false } : undefined, include: { items: true, client: true, requests: { select: { trxNo: true } }, invoiceBj: { select: { status: true } } }, orderBy: { createdAt: "desc" } }),
    db.inventoryItem.findMany({ where: { active: true, purpose: "mbp" }, select: { id: true, name: true, unit: true, price: true }, orderBy: { name: "asc" } }),
    db.employee.findMany({ where: { status: "aktif" }, select: { id: true, name: true, empCode: true }, orderBy: { name: "asc" } }),
    db.site.findMany({ select: { name: true }, orderBy: { name: "asc" } }),
    db.client.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const requestLastModified = await mbpRequestLastModified(requestsRaw);
  const requests = requestsRaw.map((r) => ({ ...r, ...requestLastModified.get(r.reqNo ?? r.id) }));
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
    negoPrice: m.negoPrice,
    priceAccAt: m.priceAccAt,
    priceDraftAt: m.priceDraftAt,
    companyKey: m.companyKey,
    isDraft: m.isDraft,
    reqNo: m.reqNo,
    trxNo: m.trxNo,
    requestTrxNos: m.requests.map((r) => r.trxNo),
    status: m.status,
    invoiceBjId: m.invoiceBjId,
    invoicePaid: m.invoiceBj?.status === "lunas",
    invoiceCancelled: m.invoiceBj?.status === "dibatalkan",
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
