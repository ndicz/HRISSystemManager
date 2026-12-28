import { db } from "@/lib/db";

export type SignerOption = { name: string; position?: string };

// Who can sign a penawaran: active employees, plus names typed by hand on
// earlier MBPs so they only need typing once.
export async function signerOptions(): Promise<SignerOption[]> {
  const [employees, used] = await Promise.all([
    db.employee.findMany({ where: { status: "aktif" }, select: { name: true, position: { select: { name: true } } }, orderBy: { name: "asc" } }),
    db.mbp.findMany({ where: { signerName: { not: null } }, select: { signerName: true }, distinct: ["signerName"], orderBy: { signerName: "asc" } }),
  ]);
  const known = new Set(employees.map((e) => e.name));
  return [
    ...used.flatMap((u) => (u.signerName && !known.has(u.signerName) ? [{ name: u.signerName }] : [])),
    ...employees.map((e) => ({ name: e.name, position: e.position.name })),
  ];
}
