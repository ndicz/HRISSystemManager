import { ymdWib } from "@/lib/dates";
import { db } from "@/lib/db";
import { requireMbpAccess } from "@/lib/authz";
import { MBP_OFFICE_DENY, mbpSideOf } from "@/lib/rbac";
import { mbpBudgetOf, penawaranBudgetOf } from "@/lib/mbpValue";

// same wording as the Penawaran table
const STATUS_LABEL: Record<string, string> = {
  draft: "Belum dikirim", terkirim: "Terkirim", disetujui_klien: "Berhasil", ditolak_klien: "Gagal", dibatalkan: "Dibatalkan",
};
import { companyOf } from "@/lib/companies";

// CSV backup of the MBP flow for a date range (?type=penawaran|request&from=YYYY-MM-DD&to=YYYY-MM-DD).
// Semicolon-separated with a UTF-8 BOM so Excel (Indonesian locale) opens it
// straight into columns.
function cell(v: unknown): string {
  const s = v == null ? "" : String(v);
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const ymd = (d: Date | null | undefined) => (d ? ymdWib(d) : "");

function parseDay(s: string | null, endOfDay: boolean): Date | undefined {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return undefined;
  const d = new Date(`${s}T00:00:00+07:00`);
  if (Number.isNaN(d.getTime())) return undefined;
  if (endOfDay) d.setTime(d.getTime() + 86_400_000 - 1);
  return d;
}

export async function GET(request: Request) {
  let role: string;
  try {
    role = (await requireMbpAccess({ denyRoles: MBP_OFFICE_DENY })).user.role;
  } catch {
    return new Response("Akun Anda tidak punya akses.", { status: 403 });
  }
  const url = new URL(request.url);
  const type = url.searchParams.get("type") === "request" ? "request" : "penawaran";
  // the overall rugi laba is for ADMIN only; the request list is the MBP side's
  if (type === "penawaran" ? role !== "ADMIN" : mbpSideOf(role) === "penawaran") {
    return new Response("Akun Anda tidak punya akses.", { status: 403 });
  }
  const fromS = url.searchParams.get("from");
  const toS = url.searchParams.get("to");
  const from = parseDay(fromS, false);
  const to = parseDay(toS, true);
  const range = from || to ? { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } : undefined;

  let rows: unknown[][];
  if (type === "request") {
    const reqs = await db.mbpRequest.findMany({
      where: { status: { not: "draft" }, ...(range ? { createdAt: range } : {}) },
      include: { mbp: { select: { mbpNo: true, isDraft: true } } },
      orderBy: { createdAt: "asc" },
    });
    rows = [
      ["Tanggal", "Transaction Number", "No. Request", "Klien", "Project", "Site", "Divisi", "Gedung", "Peminta", "Barang", "Satuan", "Qty", "Stok", "Harga", "Jumlah", "Status", "No. Penawaran", "Catatan"],
      ...reqs.map((r) => [
        ymd(r.createdAt), r.trxNo ?? "", r.reqNo ?? "", r.clientName ?? "", r.projectTitle ?? "", r.siteName ?? "", r.division ?? "", r.buildingName ?? "",
        r.requesterName, r.itemName, r.unit, r.qty, r.stockQty, r.cost, r.cost * r.qty, r.status,
        r.mbp && !r.mbp.isDraft ? r.mbp.mbpNo : "", r.note ?? "",
      ]),
    ];
  } else {
    const mbps = await db.mbp.findMany({
      where: { isDraft: false, ...(range ? { date: range } : {}) },
      include: { items: true, client: { select: { name: true } }, invoiceBj: { select: { status: true } } },
      orderBy: { date: "asc" },
    });
    rows = [
      ["Tanggal", "Transaction Number", "No. Penawaran", "Klien", "Pekerjaan", "Perusahaan", "Status", "ACC harga", "Nilai MBP", "Harga sebelum diskon", "Diskon & nego", "Harga setelah diskon", "PPN", "Total penawaran", "Rugi/Laba"],
      ...mbps.map((m) => {
        const cost = mbpBudgetOf(m);
        const pen = penawaranBudgetOf(m);
        const acc = !!m.priceAccAt;
        return [
          ymd(m.date), m.trxNo ?? "", m.mbpNo, m.client?.name ?? m.clientNameManual ?? "", m.jobTitle ?? "",
          m.companyKey ? companyOf(m.companyKey).name : "", m.invoiceBj?.status === "dibatalkan" ? "Invoice dibatalkan" : STATUS_LABEL[m.status] ?? m.status, acc ? ymd(m.priceAccAt) : "belum",
          Math.round(cost.grand),
          acc ? Math.round(pen.beforeDiscount) : "", acc ? Math.round(pen.discount + pen.nego) : "", acc ? Math.round(pen.afterDiscount) : "",
          acc ? Math.round(pen.tax) : "", acc ? Math.round(pen.grand) : "", acc ? Math.round(pen.afterDiscount - cost.grand) : "",
        ];
      }),
    ];
  }

  const csv = "\uFEFF" + rows.map((r) => r.map(cell).join(";")).join("\r\n") + "\r\n";
  const name = `${type === "request" ? "request-barang" : "penawaran"}_${fromS ?? "awal"}_${toS ?? "akhir"}.csv`;
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
