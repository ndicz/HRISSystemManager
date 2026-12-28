// One-off: gives documents from before the Transaction Number existed one,
// following the links between request, MBP and invoice. Only fills empty
// trxNo columns; nothing else is touched, and running it again is harmless.
//   npx tsx prisma/backfill-trx-no.ts          shows what it would do
//   npx tsx prisma/backfill-trx-no.ts --write  saves it (to DATABASE_URL)
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const write = process.argv.includes("--write");

async function main() {
  console.log("Database:", new URL(process.env.DATABASE_URL!).hostname, write ? "(menyimpan)" : "(simulasi)");
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(7102)`;
    const requests = await tx.mbpRequest.findMany({ where: { status: { not: "draft" } }, orderBy: { createdAt: "asc" } });
    const mbps = await tx.mbp.findMany({ include: { items: { orderBy: { id: "asc" } } }, orderBy: { createdAt: "asc" } });
    const invoices = await tx.invoiceBj.findMany({ orderBy: { createdAt: "asc" } });

    const seqs = new Map<string, number>();
    for (const { trxNo } of [...requests, ...mbps, ...invoices]) {
      const m = /^(TRX-\d{4}-)(\d+)$/.exec(trxNo ?? "");
      if (m) seqs.set(m[1], Math.max(seqs.get(m[1]) ?? 0, Number(m[2])));
    }
    const next = (d: Date) => {
      const prefix = `TRX-${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getFullYear()).slice(-2)}-`;
      seqs.set(prefix, (seqs.get(prefix) ?? 0) + 1);
      return prefix + String(seqs.get(prefix)).padStart(3, "0");
    };

    // request forms first: MBPs and invoices take their number from them
    const keyOf = (r: { id: string; reqNo: string | null }) => r.reqNo ?? r.id;
    const byForm = new Map<string, string>();
    for (const r of requests) if (r.trxNo) byForm.set(keyOf(r), r.trxNo);
    const formOf = (m: (typeof mbps)[number]) => {
      const linked = m.items.map((i) => requests.find((r) => r.id === i.sourceRequestId)).find(Boolean) ?? requests.find((r) => r.mbpId === m.id);
      return linked ? keyOf(linked) : m.reqNo?.split(", ")[0] ?? null;
    };
    const mbpByInvoice = new Map(mbps.filter((m) => m.invoiceBjId).map((m) => [m.invoiceBjId!, m]));
    const forms = new Set(requests.map(keyOf));

    type Start = { at: Date; run: () => void };
    const newMbp = new Map<string, string>();
    const newInvoice = new Map<string, string>();
    const starts: Start[] = [];
    for (const key of forms) if (!byForm.has(key)) {
      const at = requests.find((r) => keyOf(r) === key)!.createdAt;
      starts.push({ at, run: () => byForm.set(key, next(at)) });
    }
    for (const m of mbps) {
      const form = formOf(m);
      if (!m.trxNo && !m.isDraft && !(form && forms.has(form))) starts.push({ at: m.date, run: () => newMbp.set(m.id, next(m.date)) });
    }
    for (const i of invoices) if (!i.trxNo && !mbpByInvoice.has(i.id)) starts.push({ at: i.date, run: () => newInvoice.set(i.id, next(i.date)) });
    starts.sort((a, b) => a.at.getTime() - b.at.getTime()).forEach((s) => s.run());

    for (const m of mbps) {
      const form = formOf(m);
      if (!m.trxNo && !newMbp.has(m.id) && form && byForm.has(form)) newMbp.set(m.id, byForm.get(form)!);
      const no = m.trxNo ?? newMbp.get(m.id);
      const inv = invoices.find((i) => i.id === m.invoiceBjId);
      if (inv && !inv.trxNo && no) newInvoice.set(inv.id, no);
    }

    for (const key of forms) console.log(byForm.get(key), "request", key);
    for (const m of mbps) console.log(m.trxNo ?? newMbp.get(m.id) ?? "-", "MBP", m.mbpNo, m.reqNo ?? "");
    for (const i of invoices) console.log(i.trxNo ?? newInvoice.get(i.id), "invoice", i.invoiceNo);
    if (!write) return;
    for (const r of requests) if (!r.trxNo) await tx.mbpRequest.update({ where: { id: r.id }, data: { trxNo: byForm.get(keyOf(r)) } });
    for (const [id, trxNo] of newMbp) await tx.mbp.update({ where: { id }, data: { trxNo } });
    for (const [id, trxNo] of newInvoice) await tx.invoiceBj.update({ where: { id }, data: { trxNo } });
    console.log("Tersimpan.");
  }, { timeout: 60_000 });
}

main().finally(() => db.$disconnect());
