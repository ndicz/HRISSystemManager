"use server";

import { UserError } from "@/lib/userError";
import { db } from "@/lib/db";
import { requireAccess } from "@/lib/authz";
import { revalidatePath } from "next/cache";

// Two input pages share one set of MBP items but each person only ever
// touches — and is only ever sent — their own side: /penawaran writes the
// selling price, /nilai-mbp the cost. Neither returns the other figure, so
// neither person can see the profit.
async function saveSide(field: "price" | "cost", page: "/penawaran" | "/nilai-mbp", mbpId: string, formData: FormData) {
  const session = await requireAccess(page);

  const mbp = await db.mbp.findUnique({ where: { id: mbpId }, include: { items: { select: { id: true } } } });
  if (!mbp) throw new UserError("Dokumen MBP tidak ditemukan.");
  if (mbp.status === "dibatalkan") throw new UserError("MBP ini sudah dibatalkan.");
  // Once the client has answered or it became an invoice, the selling
  // price is what was agreed/billed — only the cost side may still change.
  if (field === "price" && (mbp.invoiceBjId || mbp.status === "disetujui_klien" || mbp.status === "ditolak_klien")) {
    throw new UserError("Penawaran ini sudah dijawab klien atau dijadikan invoice, harganya tidak bisa diubah lagi.");
  }

  const updates = mbp.items.map((it) => {
    const raw = String(formData.get(`v-${it.id}`) ?? "").trim();
    return { id: it.id, value: raw === "" ? null : Math.max(0, parseInt(raw, 10) || 0) };
  });

  await db.$transaction(
    updates.filter((u) => u.value !== null).map((u) => db.mbpItem.update({ where: { id: u.id }, data: { [field]: u.value as number } })),
  );

  await db.auditLog.create({
    data: { userId: session.user.id, action: field === "price" ? "mbp.penawaran" : "mbp.nilaiMbp", entity: "Mbp", entityId: mbp.id, detail: mbp.mbpNo },
  });

  revalidatePath("/penawaran");
  revalidatePath("/nilai-mbp");
  revalidatePath("/proyek");
  revalidatePath("/mbp");
}

export async function savePenawaran(mbpId: string, formData: FormData) {
  await saveSide("price", "/penawaran", mbpId, formData);
}

export async function saveNilaiMbp(mbpId: string, formData: FormData) {
  await saveSide("cost", "/nilai-mbp", mbpId, formData);
}
