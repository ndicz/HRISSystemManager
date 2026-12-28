import { db } from "@/lib/db";

export type LastModified = { lastModifiedAt: Date; lastModifiedBy: string };

// One request form (reqNo) is several MbpRequest rows, and its history is
// spread across a few AuditLog entries logged under different entityIds
// (the reqNo itself on submit, an individual row's id on Tolak, and the MBP's
// id when it is pulled into one, which is what ACCs it) — this
// batches one query for every request passed in instead of one per row,
// and falls back to who created it when nothing else was ever logged
// (e.g. a request still sitting as "menunggu").
export async function mbpRequestLastModified<
  T extends { id: string; reqNo?: string | null; mbpId?: string | null; createdById?: string | null; createdAt: Date },
>(rows: T[]): Promise<Map<string, LastModified>> {
  const byKey = new Map<string, T[]>();
  for (const r of rows) {
    const key = r.reqNo ?? r.id;
    byKey.set(key, [...(byKey.get(key) ?? []), r]);
  }
  if (byKey.size === 0) return new Map();

  const candidateIds = [...new Set([...byKey.keys(), ...rows.map((r) => r.id)])];
  const mbpIds = [...new Set(rows.map((r) => r.mbpId).filter((v): v is string => !!v))];
  const [logs, creators] = await Promise.all([
    db.auditLog.findMany({
      where: {
        OR: [
          { entity: "MbpRequest", entityId: { in: candidateIds } },
          // later changes to the MBP itself aren't changes to the request
          { entity: "Mbp", action: { in: ["mbp.create", "mbp.draft"] }, entityId: { in: mbpIds } },
        ],
      },
      orderBy: { createdAt: "desc" },
      select: { entityId: true, createdAt: true, user: { select: { name: true } } },
    }),
    db.user.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.createdById).filter((v): v is string => !!v))] } },
      select: { id: true, name: true },
    }),
  ]);
  const creatorName = new Map(creators.map((u) => [u.id, u.name]));

  const out = new Map<string, LastModified>();
  for (const [key, group] of byKey) {
    const ids = new Set([key, ...group.flatMap((r) => (r.mbpId ? [r.id, r.mbpId] : [r.id]))]);
    // logs is already newest-first, so the first match is the latest one
    const hit = logs.find((l) => l.entityId && ids.has(l.entityId));
    const first = group[0];
    out.set(
      key,
      hit
        ? { lastModifiedAt: hit.createdAt, lastModifiedBy: hit.user?.name ?? "Sistem" }
        : { lastModifiedAt: first.createdAt, lastModifiedBy: (first.createdById && creatorName.get(first.createdById)) || "—" },
    );
  }
  return out;
}
