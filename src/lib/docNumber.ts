import { monthWib } from "@/lib/dates";
import { db } from "@/lib/db";

// Running numbers on documents ("0007-INV-WSP-1026", "OS-202610-0012",
// "0003-MBP-WSP-1026") continue from the highest one in use. They used to be
// count + 1, which hands out an existing number as soon as any document is
// deleted (draft invoices can be) — and invoiceNo/mbpNo are unique, so
// saving simply failed from then on.
function maxSeq(values: string[], pattern: RegExp): number {
  let max = 0;
  for (const v of values) {
    const m = pattern.exec(v);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return max;
}

function mmYY(d = new Date()) {
  const { yyyy, mm } = monthWib(d);
  return mm + yyyy.slice(-2);
}

export async function nextInvoiceBjNo(): Promise<string> {
  const rows = await db.invoiceBj.findMany({ select: { invoiceNo: true } });
  const seq = Math.max(maxSeq(rows.map((r) => r.invoiceNo), /^(\d+)-INV-/), rows.length) + 1;
  return `${String(seq).padStart(4, "0")}-INV-WSP-${mmYY()}`;
}

// MBP / budgeting plan number "WG.WSP.001-12/2026": a running number that
// restarts each month, same scheme as the request number. Older documents
// keep their "0003-MBP-WSP-1026" numbers.
export async function nextMbpNo(now = new Date()): Promise<string> {
  const { yyyy, mm } = monthWib(now);
  const suffix = `-${mm}/${yyyy}`;
  const rows = await db.mbp.findMany({ where: { mbpNo: { endsWith: suffix } }, select: { mbpNo: true } });
  const seq = maxSeq(rows.map((r) => r.mbpNo), /^WG\.WSP\.(\d+)-/) + 1;
  return `WG.WSP.${String(seq).padStart(3, "0")}${suffix}`;
}

// Requisition form number "RQ.WSP.001-12/2026": a running number that
// restarts each month. Takes the transaction client so the caller can hold a
// lock while it picks the number and saves the rows with it.
export async function nextRequestNo(
  client: Pick<typeof db, "mbpRequest">,
  now = new Date(),
): Promise<string> {
  const { yyyy, mm } = monthWib(now);
  const suffix = `-${mm}/${yyyy}`;
  const rows = await client.mbpRequest.findMany({
    where: { reqNo: { endsWith: suffix } },
    select: { reqNo: true },
    distinct: ["reqNo"],
  });
  const seq = maxSeq(rows.map((r) => r.reqNo ?? ""), /^RQ\.WSP\.(\d+)-/) + 1;
  return `RQ.WSP.${String(seq).padStart(3, "0")}${suffix}`;
}

// Transaction Number "TRX-1226-001": the one code a job keeps from request to
// MBP, penawaran and invoice (each still has its own document number), so
// everything about it can be found by searching that code. Runs monthly over
// all three tables. Call inside a transaction: the lock is held until it
// commits, so two people can't get the same code.
export async function nextTrxNo(tx: Pick<typeof db, "mbpRequest" | "mbp" | "invoiceBj" | "$executeRaw">): Promise<string> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(7102)`;
  const prefix = `TRX-${mmYY()}-`;
  const query = { where: { trxNo: { startsWith: prefix } }, select: { trxNo: true }, distinct: ["trxNo" as const] };
  const requests = await tx.mbpRequest.findMany(query);
  const mbps = await tx.mbp.findMany(query);
  const invoices = await tx.invoiceBj.findMany(query);
  const seq = maxSeq([...requests, ...mbps, ...invoices].map((r) => r.trxNo ?? ""), /^TRX-\d{4}-(\d+)$/) + 1;
  return prefix + String(seq).padStart(3, "0");
}

// Highest running number used so far by outsourcing invoices; the caller
// adds 1 for each invoice it creates in one generate run.
export async function lastOutsourcingInvoiceSeq(): Promise<number> {
  const rows = await db.invoice.findMany({ select: { invoiceNo: true } });
  return Math.max(maxSeq(rows.map((r) => r.invoiceNo), /^OS-\d{6}-(\d+)$/), rows.length);
}

// Two people saving at the same moment can still pick the same next number;
// the unique index rejects the second one, so take a fresh number and retry.
export async function retryOnDuplicateNumber<T>(fn: () => Promise<T>, attempts = 5): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (err) {
      if ((err as { code?: string })?.code !== "P2002" || i >= attempts - 1) throw err;
    }
  }
}
