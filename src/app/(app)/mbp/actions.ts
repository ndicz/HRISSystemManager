"use server";

import { randomUUID } from "node:crypto";

import { UserError } from "@/lib/userError";
import { formatRp } from "@/lib/payroll";
import { db } from "@/lib/db";
import { requireAccess, requireMbpAccess } from "@/lib/authz";
import { MBP_OFFICE_DENY, MBP_SIDE_DENY, PENAWARAN_SIDE_DENY, mbpSideOf } from "@/lib/rbac";
import { hidePenawaranPrices } from "@/lib/mbpAccess";
import { revalidatePath } from "next/cache";
import { nextMbpNo, nextInvoiceBjNo, nextRequestNo, nextTrxNo, retryOnDuplicateNumber } from "@/lib/docNumber";
import { invoiceFromPenawaran, MAX_RP, mbpBudgetOf, mbpLock, penawaranBudgetOf, MBP_LOCK_TEXT, mbpRequestVisibleTo, priceOpenSince } from "@/lib/mbpValue";
import { mbpRequestLastModified } from "@/lib/auditInfo";
import { COMPANY_KEYS } from "@/lib/companies";
import { findOrCreateClientByName } from "@/app/(app)/klien/actions";

// A requisition form: header (project title, site, division, building,
// who asked) plus several item rows (item{i}: itemId{i} or itemName{i}/
// unit{i}, stock{i}, qty{i}, cost{i}, note{i}). Each row is stored as its
// own MbpRequest, all sharing one generated request number, so the rest of
// the flow (pulling items into an MBP one by one) works as before.
// Deliberately doesn't touch anything else yet (no Mbp created here).
export async function deleteMbpRequestDraft(draftKey: string) {
  const session = await requireMbpAccess();
  await db.mbpRequest.deleteMany({ where: { draftKey, status: "draft", createdById: session.user.id } });
  revalidatePath("/mbp");
}

// Save a requisition — as a draft (formData "intent" = "draft": no reqNo
// yet, only its creator sees it) or submitted to the office. "draftKey"
// names an existing draft being continued; its rows are replaced.
export async function addMbpRequest(formData: FormData) {
  const session = await requireMbpAccess();
  const asDraft = formData.get("intent") === "draft";
  const existingDraft = String(formData.get("draftKey") ?? "").trim() || null;

  const projectTitle = String(formData.get("projectTitle") ?? "").trim();
  const siteName = String(formData.get("siteName") ?? "").trim() || null;
  let requesterName = String(formData.get("requesterName") ?? "").trim();
  const clientNameRaw = String(formData.get("clientName") ?? "").trim();
  if (!clientNameRaw && !asDraft) throw new UserError("Klien wajib diisi.");
  if (!projectTitle && !asDraft) throw new UserError("Nama project wajib diisi.");
  // Matched to an existing client by name; a new name is only kept as text
  // (a field employee doesn't create clients) and becomes a client with the MBP.
  const knownClient = clientNameRaw ? await db.client.findFirst({ where: { name: { equals: clientNameRaw, mode: "insensitive" } }, select: { id: true, name: true } }) : null;
  const client = { clientId: knownClient?.id ?? null, clientName: knownClient?.name ?? (clientNameRaw || null) };

  // A field employee's own account can only ever request as themselves —
  // re-derive from their linked Employee server-side rather than trusting
  // whatever the client posted, in case the requester field was tampered
  // with (the UI already hides/locks it, this is the actual enforcement).
  if (session.user.role === "EMPLOYEE") {
    const me = await db.user.findUnique({ where: { id: session.user.id }, select: { employee: { select: { name: true } } } });
    if (!me?.employee) throw new UserError("Akun Anda belum terhubung ke data karyawan.");
    requesterName = me.employee.name;
  }
  if (!requesterName) throw new UserError("Nama peminta wajib diisi.");

  type Row = { itemId: string | null; itemName: string; unit: string; qty: number; stockQty: number; cost: number; note: string | null };
  const rows: Row[] = [];
  for (let i = 1; formData.has(`qty${i}`); i++) {
    const itemId = String(formData.get(`itemId${i}`) ?? "").trim() || null;
    const qty = Math.max(1, parseInt(String(formData.get(`qty${i}`) ?? "1"), 10) || 1);
    const stockQty = Math.max(0, parseInt(String(formData.get(`stock${i}`) ?? "0"), 10) || 0);
    const note = String(formData.get(`note${i}`) ?? "").trim() || null;
    if (itemId) {
      const item = await db.inventoryItem.findUnique({ where: { id: itemId } });
      if (!item) throw new UserError("Barang tidak ditemukan.");
      rows.push({ itemId, itemName: item.name, unit: item.unit, qty, stockQty, cost: item.price, note });
    } else {
      const itemName = String(formData.get(`itemName${i}`) ?? "").trim();
      if (!itemName) continue; // an untouched blank row
      const unit = String(formData.get(`unit${i}`) ?? "").trim() || "unit";
      const cost = Math.max(0, parseInt(String(formData.get(`cost${i}`) ?? "0"), 10) || 0);
      rows.push({ itemId: null, itemName, unit, qty, stockQty, cost, note });
    }
  }
  if (rows.length === 0) throw new UserError("Minimal 1 barang wajib diisi.");

  if (existingDraft) {
    const mine = await db.mbpRequest.count({ where: { draftKey: existingDraft, status: "draft", createdById: session.user.id } });
    if (mine === 0) throw new UserError("Draft tidak ditemukan atau sudah diajukan.");
  }

  if (asDraft) {
    const draftKey = existingDraft ?? randomUUID();
    await db.$transaction([
      db.mbpRequest.deleteMany({ where: { draftKey, status: "draft", createdById: session.user.id } }),
      db.mbpRequest.createMany({
        data: rows.map((r) => ({ ...r, status: "draft", draftKey, ...client, projectTitle, requesterName, siteName, createdById: session.user.id })),
      }),
    ]);
    revalidatePath("/mbp");
    return null;
  }

  const reqNo = await db.$transaction(async (tx) => {
    if (existingDraft) {
      await tx.mbpRequest.deleteMany({ where: { draftKey: existingDraft, status: "draft", createdById: session.user.id } });
    }
    // One at a time, so two people saving together can't get the same number.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(7101)`;
    const no = await nextRequestNo(tx);
    const trxNo = await nextTrxNo(tx);
    await tx.mbpRequest.createMany({
      data: rows.map((r) => ({
        ...r, reqNo: no, trxNo, ...client, projectTitle, requesterName, siteName, createdById: session.user.id,
      })),
    });
    return no;
  });

  await db.auditLog.create({
    data: { userId: session.user.id, action: "mbpRequest.create", entity: "MbpRequest", entityId: reqNo, detail: JSON.stringify({ projectTitle, items: rows.length, requesterName }) },
  });

  revalidatePath("/mbp");
  return reqNo;
}

export async function decideMbpRequest(id: string, decision: "disetujui" | "ditolak", note?: string) {
  const session = await requireMbpAccess({ denyRoles: MBP_SIDE_DENY });

  const request = await db.mbpRequest.findUnique({ where: { id } });
  if (!request) return;
  if (request.status !== "menunggu") throw new UserError("Permintaan ini sudah diputuskan sebelumnya.");

  await db.mbpRequest.update({
    where: { id },
    data: { status: decision, decidedAt: new Date(), decisionNote: note?.trim() || null },
  });

  await db.auditLog.create({
    data: { userId: session.user.id, action: "mbpRequest." + decision, entity: "MbpRequest", entityId: id, detail: request.itemName },
  });

  revalidatePath("/mbp");
}

// Tolak a whole request form at once (every still-waiting item in it).
export async function rejectMbpRequests(ids: string[], note?: string) {
  const session = await requireMbpAccess({ denyRoles: MBP_SIDE_DENY });
  if (ids.length === 0) return;
  const res = await db.mbpRequest.updateMany({
    where: { id: { in: ids }, status: "menunggu" },
    data: { status: "ditolak", decidedAt: new Date(), decisionNote: note?.trim() || null },
  });
  if (res.count === 0) throw new UserError("Permintaan ini sudah diputuskan sebelumnya.");
  await db.auditLog.create({
    data: { userId: session.user.id, action: "mbpRequest.ditolak", entity: "MbpRequest", entityId: ids[0], detail: `${res.count} barang` },
  });
  revalidatePath("/mbp");
}

type MbpItemInput = { desc: string; spec: string | null; unit: string | null; note: string | null; qty: number; cost: number; otherCost: number; price: number; sourceRequestId: string | null };

// Item rows are desc{i}/qty{i}/cost{i}/price{i}, same indexed-FormData shape
// as InvoiceBjFormFields — plus an optional sourceRequestId{i} when the row
// started life as a pulled-in approved MbpRequest (see MbpForm),
// so that request can be marked consumed once the Mbp is actually saved.
function parseMbpItems(formData: FormData): MbpItemInput[] {
  const items: MbpItemInput[] = [];
  for (let i = 1; formData.has(`desc${i}`); i++) {
    const desc = String(formData.get(`desc${i}`) ?? "").trim();
    if (!desc) continue;
    const qty = Math.max(1, parseInt(String(formData.get(`qty${i}`) ?? "1"), 10) || 1);
    const cost = Math.max(0, parseInt(String(formData.get(`cost${i}`) ?? "0"), 10) || 0);
    const price = Math.max(0, parseInt(String(formData.get(`price${i}`) ?? "0"), 10) || 0);
    const otherCost = Math.max(0, parseInt(String(formData.get(`otherCost${i}`) ?? "0"), 10) || 0);
    const spec = String(formData.get(`spec${i}`) ?? "").trim() || null;
    const unit = String(formData.get(`unit${i}`) ?? "").trim() || null;
    const note = String(formData.get(`note${i}`) ?? "").trim() || null;
    const sourceRequestId = String(formData.get(`sourceRequestId${i}`) ?? "").trim() || null;
    items.push({ desc, spec, unit, note, qty, cost, otherCost, price, sourceRequestId });
  }
  return items;
}

// The request number(s) behind an MBP, taken from the requests pulled in.
async function reqNoOf(items: MbpItemInput[]): Promise<string | null> {
  const ids = items.map((i) => i.sourceRequestId).filter((v): v is string => !!v);
  if (ids.length === 0) return null;
  const rows = await db.mbpRequest.findMany({ where: { id: { in: ids } }, select: { reqNo: true } });
  const nos = [...new Set(rows.map((r) => r.reqNo).filter((v): v is string => !!v))];
  return nos.length > 0 ? nos.join(", ") : null;
}

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];

// The Transaction Number of an MBP: that of the first request pulled in. A
// request from before these numbers existed gets one now; an MBP without
// requests starts its own (a draft waits for that until it's created).
async function trxNoFor(tx: Tx, items: MbpItemInput[], asDraft: boolean): Promise<string | null> {
  const firstId = items.find((i) => i.sourceRequestId)?.sourceRequestId;
  const request = firstId ? await tx.mbpRequest.findUnique({ where: { id: firstId }, select: { id: true, reqNo: true, trxNo: true } }) : null;
  if (request?.trxNo) return request.trxNo;
  if (!request) return asDraft ? null : nextTrxNo(tx);
  const trxNo = await nextTrxNo(tx);
  await tx.mbpRequest.updateMany({ where: request.reqNo ? { reqNo: request.reqNo } : { id: request.id }, data: { trxNo } });
  return trxNo;
}

// Biaya lain-lain lines under the items: "extraLabel{j}", "extraKind{j}"
// (percent of the item total, or a fixed amount) and "extraValue{j}".
// Lines left at 0 are dropped.
function parseExtraCostLines(formData: FormData) {
  const out: { label: string; kind: "percent" | "amount"; value: number }[] = [];
  for (let j = 1; formData.has(`extraValue${j}`); j++) {
    const kind = formData.get(`extraKind${j}`) === "amount" ? "amount" : "percent";
    const value = Math.max(0, parseFloat(String(formData.get(`extraValue${j}`) ?? "0")) || 0);
    const label = String(formData.get(`extraLabel${j}`) ?? "").trim() || "Biaya lain";
    if (value > 0) out.push({ label, kind, value });
  }
  return out;
}

// Save the MBP form. "intent" = "draft" keeps it as a draft: no number yet
// (a DRAFT-… placeholder), not shown in Penawaran, and the requests it
// pulled in stay "menunggu" but reserved to it (mbpId set) so nobody else
// takes them. Otherwise it's created for real: numbered, and its requests
// are ACC'd and consumed. "draftId" continues an existing draft — saving
// it again, or turning it into the real MBP (same record, now numbered).
export async function createMbp(formData: FormData) {
  const session = await requireMbpAccess({ denyRoles: MBP_SIDE_DENY });
  const asDraft = formData.get("intent") === "draft";
  const draftId = String(formData.get("draftId") ?? "").trim() || null;
  // changing an MBP that's already numbered (see mbpLock)
  const editId = String(formData.get("editId") ?? "").trim() || null;
  if (editId && (asDraft || draftId)) throw new UserError("Permintaan tidak valid.");

  let clientId = String(formData.get("clientId") ?? "").trim() || null;
  const clientNameManual = String(formData.get("clientNameManual") ?? "").trim() || null;
  if (!clientId && !clientNameManual && !asDraft) throw new UserError("Klien wajib dipilih atau diisi manual.");

  const signerName = String(formData.get("signerName") ?? "").trim() || null;
  if (!signerName && !asDraft) throw new UserError("Penanda tangan wajib diisi.");

  // The MBP side never sets (or sees) the selling price — that is set by
  // Marketing at "Cek & ACC harga".
  const items = parseMbpItems(formData).map((it) => (mbpSideOf(session.user.role) === "mbp" ? { ...it, price: 0 } : it));
  if (items.length === 0) throw new UserError("Minimal 1 item wajib diisi.");
  if (items.some((i) => i.cost > MAX_RP) || mbpBudgetOf({ items, extraCosts: parseExtraCostLines(formData) }).grand > MAX_RP) throw new UserError(TOO_LARGE);

  if (draftId) {
    const d = await db.mbp.findUnique({ where: { id: draftId }, select: { isDraft: true } });
    if (!d?.isDraft) throw new UserError("Draft MBP tidak ditemukan atau sudah disimpan.");
  }

  if (editId) {
    const m = await db.mbp.findUnique({ where: { id: editId }, include: { items: { select: { price: true } } } });
    if (!m) throw new UserError("MBP tidak ditemukan.");
    const lock = mbpLock(m);
    if (lock) throw new UserError(MBP_LOCK_TEXT[lock]);
  }

  // The form can stay open for a while, so check the requests are still free
  // (or already this draft's) before taking them.
  const sourceIds = [...new Set(items.map((i) => i.sourceRequestId).filter((v): v is string => !!v))];
  const free = await db.mbpRequest.count({
    where: {
      id: { in: sourceIds },
      OR: [
        { status: "menunggu", mbpId: null },
        ...(draftId ? [{ status: "menunggu", mbpId: draftId }] : []),
        ...(editId ? [{ mbpId: editId }] : []),
      ],
    },
  });
  if (free !== sourceIds.length) throw new UserError(REQUEST_TAKEN);

  // Taking the requests is part of saving the MBP itself. When two people use
  // the same request at once, the second one waits here, finds it taken, and
  // nothing of their MBP is kept.
  const takeRequests = async (tx: Tx, mbpId: string) => {
    // requests a continued draft no longer includes go back to the pool
    await tx.mbpRequest.updateMany({
      where: { mbpId, id: { notIn: sourceIds } },
      data: { mbpId: null, status: "menunggu", decidedAt: null },
    });
    // Pulling a pending request into a real Mbp *is* its ACC; a draft only
    // reserves it.
    const taken = await tx.mbpRequest.updateMany({
      where: { id: { in: sourceIds }, OR: [{ status: "menunggu", mbpId: null }, { mbpId }] },
      data: asDraft ? { mbpId } : { mbpId, status: "disetujui", decidedAt: new Date() },
    });
    if (taken.count !== sourceIds.length) throw new UserError(REQUEST_TAKEN);
  };

  // From here on it's billable work, so a new name becomes a real client.
  if (!clientId && clientNameManual && !asDraft) clientId = (await findOrCreateClientByName(clientNameManual)).id;

  // Pajak and diskon are set at the Penawaran stage (Cek & ACC), not here.
  const data = {
    clientId,
    clientNameManual: clientId ? null : clientNameManual,
    jobTitle: String(formData.get("jobTitle") ?? "").trim() || null,
    signerName,
    ongkir: Math.max(0, parseInt(String(formData.get("ongkir") ?? "0"), 10) || 0),
    dllPercent: Math.max(0, parseInt(String(formData.get("dllPercent") ?? "0"), 10) || 0),
    extraCosts: parseExtraCostLines(formData),
    reqNo: await reqNoOf(items),
    isDraft: asDraft,
  };
  const itemRows = items.map(({ desc, spec, unit, note, qty, cost, otherCost, price, sourceRequestId }) => ({ desc, spec, unit, note, qty, cost, otherCost, price, sourceRequestId }));

  const mbp = editId ? await db.$transaction(async (tx) => {
    // still not locked, checked again together with the change itself
    const open = await tx.mbp.updateMany({ where: { id: editId, isDraft: false, status: { in: ["draft", "terkirim"] }, priceAccAt: null, priceDraftAt: null, invoiceBjId: null, items: { none: { price: { gt: 0 } } }, OR: [{ priceOpenAt: null }, { priceOpenAt: { lte: priceOpenSince() } }] }, data: { jobTitle: data.jobTitle } });
    if (open.count === 0) throw new UserError("Penawaran MBP ini baru saja dibuka atau diproses, jadi MBP tidak bisa diubah. Muat ulang halaman.");
    // number, date and Transaction Number stay
    const saved = await tx.mbp.update({ where: { id: editId }, data: { ...data, items: { deleteMany: {}, create: itemRows } } });
    await takeRequests(tx, saved.id);
    return saved;
  }) : await retryOnDuplicateNumber(async () => {
    const mbpNo = asDraft ? `DRAFT-${randomUUID().slice(0, 8)}` : await nextMbpNo();
    return db.$transaction(async (tx) => {
      const trxNo = await trxNoFor(tx, items, asDraft);
      if (draftId) {
        // the same draft turned into an MBP on another screen
        const mine = await tx.mbp.updateMany({ where: { id: draftId, isDraft: true }, data: { jobTitle: data.jobTitle } });
        if (mine.count === 0) throw new UserError("Draft MBP tidak ditemukan atau sudah disimpan.");
        const saved = await tx.mbp.update({
          where: { id: draftId },
          data: {
            ...data,
            trxNo,
            // a draft keeps its placeholder; the real number comes on saving
            ...(asDraft ? {} : { mbpNo, date: new Date(), withPpn: false }),
            items: { deleteMany: {}, create: itemRows },
          },
        });
        await takeRequests(tx, saved.id);
        return saved;
      }
      const saved = await tx.mbp.create({ data: { ...data, trxNo, mbpNo, withPpn: false, items: { create: itemRows } } });
      await takeRequests(tx, saved.id);
      return saved;
    });
  });

  await db.auditLog.create({
    data: { userId: session.user.id, action: editId ? "mbp.edit" : asDraft ? "mbp.draft" : "mbp.create", entity: "Mbp", entityId: mbp.id, detail: mbp.mbpNo },
  });

  revalidatePath("/mbp");
  return mbp.id;
}

// An ACC'd penawaran is read-only. The one thing still accepted is the name of
// the signer on one from before that was required, and only while it's empty.
export async function setMissingMbpSigner(id: string, formData: FormData) {
  const session = await requireAccess("/mbp", { denyRoles: PENAWARAN_SIDE_DENY });
  const signerName = String(formData.get("signerName") ?? "").trim();
  if (!signerName) throw new UserError("Penanda tangan wajib diisi.");
  const saved = await db.mbp.updateMany({
    where: { id, priceAccAt: { not: null }, invoiceBjId: null, status: { not: "dibatalkan" }, OR: [{ signerName: null }, { signerName: "" }] },
    data: { signerName },
  });
  if (saved.count === 0) throw new UserError("Penanda tangan sudah terisi atau penawaran sudah diproses. Muat ulang halaman.");
  await db.auditLog.create({ data: { userId: session.user.id, action: "mbp.signer", entity: "Mbp", entityId: id, detail: signerName } });
  revalidatePath("/mbp");
}

// The price dialog says it is open (and again every so often), which locks the
// MBP for the MBP side; closing it releases only this person's own lock.
export async function setMbpPriceOpen(id: string, open: boolean) {
  const session = await requireAccess("/mbp", { denyRoles: PENAWARAN_SIDE_DENY });
  if (open) await db.mbp.updateMany({ where: { id, isDraft: false }, data: { priceOpenAt: new Date(), priceOpenById: session.user.id } });
  else await db.mbp.updateMany({ where: { id, priceOpenById: session.user.id }, data: { priceOpenAt: null, priceOpenById: null } });
}

export async function deleteMbpDraft(id: string) {
  const session = await requireMbpAccess({ denyRoles: MBP_SIDE_DENY });
  const d = await db.mbp.findUnique({ where: { id }, select: { isDraft: true, mbpNo: true } });
  if (!d?.isDraft) throw new UserError("Hanya draft MBP yang bisa dihapus.");
  await db.$transaction([
    db.mbpRequest.updateMany({ where: { mbpId: id }, data: { mbpId: null, status: "menunggu", decidedAt: null } }),
    db.mbp.delete({ where: { id } }),
  ]);
  await db.auditLog.create({
    data: { userId: session.user.id, action: "mbp.draft.delete", entity: "Mbp", entityId: id, detail: d.mbpNo },
  });
  revalidatePath("/mbp");
}

const TOO_LARGE = "Nilainya terlalu besar. Harga per barang dan total satu dokumen maksimal Rp999 triliun. Cek lagi angkanya, mungkin kelebihan nol.";
const REQUEST_TAKEN = "Request ini sudah dipakai di MBP lain atau sudah ditolak. Kembali ke daftar MBP untuk melihat statusnya.";
const STATUS_FLOW: Record<string, string> = { draft: "terkirim", terkirim: "disetujui_klien" };
const MBP_STATUS_CHANGED = "Status MBP ini sudah berubah (mungkin baru diproses orang lain) — muat ulang halaman.";

// Pure status cycle — unlike InvoiceBj's "lunas" step, MBP never touches
// Kas; the only downstream side effect happens later, in
// convertMbpToInvoice, once the client has actually said yes.
export async function advanceMbpStatus(id: string, fromStatus: string) {
  const session = await requireAccess("/mbp", { denyRoles: PENAWARAN_SIDE_DENY });

  const mbp = await db.mbp.findUnique({ where: { id } });
  if (!mbp) return;
  // Same stale-tab rule as invoices: advance only from the status the
  // person actually saw.
  if (mbp.status !== fromStatus) throw new UserError(MBP_STATUS_CHANGED);
  const next = STATUS_FLOW[mbp.status];
  if (!next) throw new UserError("Status MBP ini tidak bisa dilanjutkan lagi.");

  // Conditional on the status just read: a stale tab clicking "Kirim ke
  // klien" again must not push the MBP one more step to "disetujui".
  const moved = await db.mbp.updateMany({ where: { id, status: mbp.status }, data: { status: next } });
  if (moved.count === 0) throw new UserError(MBP_STATUS_CHANGED);

  await db.auditLog.create({
    data: { userId: session.user.id, action: "mbp.advance", entity: "Mbp", entityId: id, detail: next },
  });

  revalidatePath("/mbp");
}

// "Berhasil": the client accepted the penawaran (straight from draft or
// terkirim — there's no separate "sent" step in the UI any more). Making it
// an invoice is a separate, optional click afterwards.
export async function markMbpWon(id: string) {
  const session = await requireAccess("/mbp", { denyRoles: PENAWARAN_SIDE_DENY });
  const mbp = await db.mbp.findUnique({ where: { id }, select: { priceAccAt: true } });
  if (mbp && !mbp.priceAccAt) throw new UserError("Harga penawaran belum di-ACC.");
  const moved = await db.mbp.updateMany({ where: { id, status: { in: ["draft", "terkirim"] } }, data: { status: "disetujui_klien" } });
  if (moved.count === 0) throw new UserError(MBP_STATUS_CHANGED);
  await db.auditLog.create({
    data: { userId: session.user.id, action: "mbp.advance", entity: "Mbp", entityId: id, detail: "disetujui_klien" },
  });
  revalidatePath("/mbp");
}

export async function rejectMbpByClient(id: string) {
  const session = await requireAccess("/mbp", { denyRoles: PENAWARAN_SIDE_DENY });

  const mbp = await db.mbp.findUnique({ where: { id } });
  if (!mbp) return;
  if (mbp.status !== "draft" && mbp.status !== "terkirim") throw new UserError("Penawaran ini sudah ditandai sebelumnya.");

  // A rejected MBP is a dead end — the requests it pulled in should go
  // back to the pending pool so they're available for a fresh MBP
  // attempt (different pricing, different client, etc.), instead of
  // being permanently stuck pointing at an MBP that never became real.
  // Since pulling a request into an MBP is also what ACCs it now, undoing
  // that has to undo the ACC too — back to "menunggu", not left "disetujui"
  // with nothing attached.
  await db.$transaction(async (tx) => {
    const moved = await tx.mbp.updateMany({ where: { id, status: { in: ["draft", "terkirim"] } }, data: { status: "ditolak_klien" } });
    if (moved.count === 0) throw new UserError(MBP_STATUS_CHANGED);
    await tx.mbpRequest.updateMany({ where: { mbpId: id }, data: { mbpId: null, status: "menunggu", decidedAt: null, decisionNote: null } });
  });

  await db.auditLog.create({
    data: { userId: session.user.id, action: "mbp.rejectByClient", entity: "Mbp", entityId: id },
  });

  revalidatePath("/mbp");
}

export async function cancelMbp(id: string) {
  const session = await requireAccess("/mbp", { denyRoles: PENAWARAN_SIDE_DENY });

  const mbp = await db.mbp.findUnique({ where: { id } });
  if (!mbp) return;
  if (mbp.status === "dibatalkan") throw new UserError("MBP ini sudah dibatalkan sebelumnya.");
  if (mbp.invoiceBjId) throw new UserError("MBP ini sudah dikonversi jadi invoice — tidak bisa dibatalkan dari sini.");

  // Same reasoning as rejectMbpByClient — cancelling shouldn't permanently
  // lock the requests this MBP had pulled in, and undoing the pull undoes
  // the ACC too.
  await db.$transaction(async (tx) => {
    const moved = await tx.mbp.updateMany({ where: { id, status: mbp.status, invoiceBjId: null }, data: { status: "dibatalkan" } });
    if (moved.count === 0) throw new UserError(MBP_STATUS_CHANGED);
    await tx.mbpRequest.updateMany({ where: { mbpId: id }, data: { mbpId: null, status: "menunggu", decidedAt: null, decisionNote: null } });
  });

  await db.auditLog.create({
    data: { userId: session.user.id, action: "mbp.cancel", entity: "Mbp", entityId: id, detail: mbp.mbpNo },
  });

  revalidatePath("/mbp");
}

// The hand-off into real billing: builds an InvoiceBj from this Mbp's
// penawaran (items, biaya lain-lain, diskon — cost never crosses over) using the exact same invoiceNo
// generator as addInvoiceBj in klien/actions.ts. If the Mbp was only ever
// linked to a manual client name (no real Client record yet), resolves/
// creates one via findOrCreateClientByName — reused as-is, not duplicated.
export async function convertMbpToInvoice(id: string) {
  const session = await requireAccess("/mbp", { denyRoles: PENAWARAN_SIDE_DENY });

  const mbp = await db.mbp.findUnique({ where: { id }, include: { items: true } });
  if (!mbp) throw new UserError("MBP tidak ditemukan.");
  if (mbp.status !== "disetujui_klien") throw new UserError("Hanya MBP yang sudah disetujui klien yang bisa dijadikan invoice.");
  if (mbp.invoiceBjId) throw new UserError("MBP ini sudah pernah dikonversi jadi invoice.");
  if (mbp.items.length === 0) throw new UserError("MBP ini tidak punya item.");

  let clientId = mbp.clientId;
  if (!clientId) {
    if (!mbp.clientNameManual) throw new UserError("MBP ini belum punya klien — lengkapi dulu sebelum dikonversi.");
    const client = await findOrCreateClientByName(mbp.clientNameManual);
    clientId = client.id;
  }

  const dueDate = new Date();
  dueDate.setDate(dueDate.getDate() + 14);
  const bill = invoiceFromPenawaran(mbp);

  // The invoice and the MBP's link to it land together, and only if no
  // other click converted this MBP in the meantime — otherwise a double
  // click made two invoices for the same MBP.
  const invoice = await retryOnDuplicateNumber(async () => {
    const invoiceNo = await nextInvoiceBjNo();
    return db.$transaction(async (tx) => {
      const trxNo = mbp.trxNo ?? await nextTrxNo(tx);
      const created = await tx.invoiceBj.create({
        data: {
          invoiceNo,
          trxNo,
          clientId,
          date: new Date(),
          dueDate,
          withPpn: mbp.withPpn,
          ppnPercent: mbp.ppnPercent,
          jobTitle: mbp.jobTitle,
          signerName: mbp.signerName,
          discountPercent: bill.discountPercent,
          items: { create: bill.items },
        },
      });
      const linked = await tx.mbp.updateMany({ where: { id, invoiceBjId: null, status: "disetujui_klien" }, data: { clientId, trxNo, invoiceBjId: created.id } });
      if (linked.count === 0) throw new UserError("MBP ini sudah pernah dikonversi jadi invoice.");
      return created;
    });
  });
  const invoiceNo = invoice.invoiceNo;

  await db.auditLog.create({
    data: { userId: session.user.id, action: "mbp.convertToInvoice", entity: "Mbp", entityId: id, detail: JSON.stringify({ mbpNo: mbp.mbpNo, invoiceNo }) },
  });

  revalidatePath("/mbp");
  revalidatePath("/klien");
  return invoice.id;
}

// Fetch-and-setState refresh, same pattern as fetchSalaryComponents in
// karyawan/actions.ts — called directly from client components right after
// a mutation instead of relying on revalidatePath + the implicit page
// refresh that follows a Server Action, which doesn't reliably reach an
// already-mounted client tree here. Scoped the same way the page itself is:
// an EMPLOYEE only ever gets their own requests back, with cost zeroed out
// so it's not just hidden in the UI but never actually reaches their
// browser — pricing/markup is office business, not the requester's.
export async function fetchMbpRequests() {
  const session = await requireMbpAccess();

  // Marketing works from the numbered MBPs only, never the requests
  if (mbpSideOf(session.user.role) === "penawaran") return [];
  const isEmployee = session.user.role === "EMPLOYEE";
  // someone's unsubmitted draft is only ever visible to that person
  const where = isEmployee ? { createdById: session.user.id } : mbpRequestVisibleTo(session.user.id);
  const rows = await db.mbpRequest.findMany({ where, orderBy: { createdAt: "desc" } });
  const lastModified = await mbpRequestLastModified(rows);
  const withAudit = rows.map((r) => ({ ...r, ...lastModified.get(r.reqNo ?? r.id) }));
  return isEmployee ? withAudit.map((r) => ({ ...r, cost: 0 })) : withAudit;
}

// The narrow MBP page (mbpView "penawaran") writes the selling price only and
// is never sent the cost, so the profit can't be worked out from it.
export async function saveMbpValues(mbpId: string, formData: FormData) {
  const session = await requireAccess("/mbp");
  if (session.user.mbpView !== "penawaran") throw new UserError("Akun Anda tidak punya akses untuk aksi ini.");

  const mbp = await db.mbp.findUnique({ where: { id: mbpId }, include: { items: { select: { id: true } } } });
  if (!mbp) throw new UserError("Dokumen MBP tidak ditemukan.");
  if (mbp.status === "dibatalkan") throw new UserError("MBP ini sudah dibatalkan.");
  // Once the client has answered or it became an invoice, the selling
  // price is what was agreed/billed.
  if (mbp.priceAccAt) throw new UserError(PRICE_LOCKED);
  if ((mbp.invoiceBjId || mbp.status === "disetujui_klien" || mbp.status === "ditolak_klien")) {
    throw new UserError("Penawaran ini sudah dijawab klien atau dijadikan invoice, harganya tidak bisa diubah lagi.");
  }

  const updates = mbp.items.map((it) => {
    const raw = String(formData.get(`v-${it.id}`) ?? "").trim();
    return { id: it.id, value: raw === "" ? null : Math.max(0, parseInt(raw, 10) || 0) };
  });
  await db.$transaction(
    updates.filter((u) => u.value !== null).map((u) => db.mbpItem.update({ where: { id: u.id }, data: { price: u.value as number } })),
  );

  await db.auditLog.create({
    data: { userId: session.user.id, action: "mbp.penawaran", entity: "Mbp", entityId: mbp.id, detail: mbp.mbpNo },
  });
  revalidatePath("/mbp");
}

export async function fetchMbps() {
  const session = await requireMbpAccess({ denyRoles: MBP_OFFICE_DENY });
  const side = mbpSideOf(session.user.role);

  // a draft MBP is still the MBP side's work — Marketing sees it once numbered
  const mbpsRaw = await db.mbp.findMany({ where: side === "penawaran" ? { isDraft: false } : undefined, include: { items: true, client: true, requests: { select: { trxNo: true } }, invoiceBj: { select: { status: true } } }, orderBy: { createdAt: "desc" } });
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
  return side === "mbp" ? rows.map(hidePenawaranPrices) : rows;
}

// Penawaran stage — "Cek & ACC harga", the one place a created MBP is
// changed: Marketing sets the harga penawaran per item ("itemId{k}" +
// "offer{k}", starting at the harga MBP) and may adjust the biaya
// lain-lain lines, pajak and diskon. Saving ACCs it — only then can the
// penawaran be printed or marked berhasil.
const PRICE_LOCKED = "Harga penawaran ini sudah di-ACC, jadi tidak bisa diubah lagi. Muat ulang halaman.";
export async function accMbpPrices(id: string, formData: FormData) {
  const session = await requireAccess("/mbp", { denyRoles: PENAWARAN_SIDE_DENY });
  const mbp = await db.mbp.findUnique({ where: { id }, include: { items: { select: { id: true, qty: true } } } });
  if (!mbp) throw new UserError("MBP tidak ditemukan.");
  if (mbp.status === "dibatalkan" || mbp.status === "ditolak_klien" || mbp.invoiceBjId) {
    throw new UserError("Penawaran yang sudah gagal, dibatalkan, atau dijadikan invoice tidak bisa diubah.");
  }
  // "Simpan draft" (intent=draft) keeps the figures without ACC'ing —
  // only offered before the first ACC, so an ACC'd penawaran never falls back.
  // An ACC'd penawaran can still be changed (and is ACC'd again with the
  // change) until it is made an invoice: prices, diskon, harga setelah nego.
  const asDraft = formData.get("intent") === "draft";
  const reAcc = !!mbp.priceAccAt;
  if (reAcc && asDraft) throw new UserError("Penawaran ini sudah di-ACC. Simpan perubahannya dengan ACC lagi.");
  const accVersion = String(formData.get("accVersion") ?? "");
  if (reAcc && accVersion !== mbp.priceAccAt!.toISOString()) {
    throw new UserError("Penawaran ini baru saja diubah orang lain. Muat ulang halaman, lalu ubah lagi.");
  }
  // a draft may leave the company open; the ACC fixes it
  const picked = String(formData.get("companyKey") ?? "");
  const companyKey = (COMPANY_KEYS as string[]).includes(picked) ? picked : null;
  if (!companyKey && !asDraft) throw new UserError("Pilih perusahaan untuk kop surat penawaran.");
  // signs the penawaran and later the invoice
  const signerName = String(formData.get("signerName") ?? "").trim() || null;
  if (!signerName && !asDraft) throw new UserError("Penanda tangan wajib diisi.");
  const prices: { itemId: string; price: number }[] = [];
  for (let k = 1; formData.has(`itemId${k}`); k++) {
    prices.push({
      itemId: String(formData.get(`itemId${k}`)),
      price: Math.max(0, Math.round(parseFloat(String(formData.get(`offer${k}`) ?? "0")) || 0)),
    });
  }
  // the MBP side may have changed the items while this was open
  const priced = new Set(prices.map((p) => p.itemId));
  if (mbp.items.length !== priced.size || mbp.items.some((i) => !priced.has(i.id))) {
    throw new UserError("Barang di MBP ini baru saja diubah. Muat ulang halaman, lalu cek harganya lagi.");
  }
  const discountKind = formData.get("discountKind") === "amount" ? "amount" : "percent";
  const discountValue = Math.max(0, parseFloat(String(formData.get("discountValue") ?? "0")) || 0);
  const withPpn = formData.get("withPpn") === "on";
  const ppnPercent = Math.max(0, parseInt(String(formData.get("ppnPercent") ?? "11"), 10) || 0);
  const extraCosts = parseExtraCostLines(formData);
  const negoRaw = String(formData.get("negoPrice") ?? "").replace(/\D/g, "");
  const negoPrice = negoRaw === "" ? null : Number(negoRaw);
  const priceOf = new Map(prices.map((p) => [p.itemId, p.price]));
  const pen = penawaranBudgetOf({ items: mbp.items.map((i) => ({ qty: i.qty, cost: 0, price: priceOf.get(i.id) ?? 0 })), extraCosts, withPpn, ppnPercent, discountKind, discountValue });
  if (prices.some((p) => p.price > MAX_RP) || pen.grand > MAX_RP) throw new UserError(TOO_LARGE);
  if (negoPrice !== null && negoPrice > pen.grand) {
    throw new UserError(`Total penawaran setelah nego tidak boleh lebih dari total penawaran sekarang (${formatRp(pen.grand)}). Kosongkan kalau tidak ada nego.`);
  }
  await db.$transaction(async (tx) => {
    // not ACC'd by someone else in the meantime
    const saved = await tx.mbp.updateMany({
      where: { id, priceAccAt: reAcc ? mbp.priceAccAt : null, invoiceBjId: null, status: { in: ["draft", "terkirim", "disetujui_klien"] } },
      data: {
        ...(asDraft ? { priceDraftAt: new Date() } : { priceAccAt: new Date() }),
        negoPrice: negoPrice === null || negoPrice >= pen.grand ? null : negoPrice,
        companyKey,
        signerName: signerName ?? mbp.signerName,
        withPpn,
        ppnPercent,
        // the older fixed fields are folded into the lines
        ongkir: 0,
        dllPercent: 0,
        extraCosts,
        discountKind,
        discountValue,
      },
    });
    if (saved.count === 0) throw new UserError(PRICE_LOCKED);
    for (const p of prices) await tx.mbpItem.updateMany({ where: { id: p.itemId, mbpId: id }, data: { price: p.price } });
  });
  await db.auditLog.create({
    data: { userId: session.user.id, action: asDraft ? "mbp.acc_draft" : reAcc ? "mbp.acc_ubah" : "mbp.acc", entity: "Mbp", entityId: id, detail: JSON.stringify({ mbpNo: mbp.mbpNo, negoPrice, totalPenawaran: pen.grand }) },
  });
  revalidatePath("/mbp");
}
