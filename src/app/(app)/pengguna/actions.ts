"use server";

import { UserError } from "@/lib/userError";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { auth, forgetCachedAccount } from "@/auth";
import { revalidatePath } from "next/cache";
import { ASSIGNABLE_NAV_ITEMS, type Role } from "@/lib/rbac";

const ROLES: Role[] = ["ADMIN", "HR", "FINANCE", "SUPERVISOR", "EMPLOYEE", "MARKETING"];
const ASSIGNABLE_HREFS = new Set(ASSIGNABLE_NAV_ITEMS.map((i) => i.href));

async function requireAdmin() {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  if (session.user.role !== "ADMIN") throw new UserError("Hanya admin yang bisa mengelola pengguna.");
  return session;
}

function parsePageAccess(formData: FormData): string[] {
  if (formData.get("customAccess") !== "on") return [];
  return formData
    .getAll("pageAccess")
    .map((v) => String(v))
    .filter((href) => ASSIGNABLE_HREFS.has(href));
}

// Only an EMPLOYEE login can have one of these: that role has no access to
// the MBP documents by itself, so this is the only thing that opens them up.
function parseMbpView(formData: FormData, role: string): string | null {
  const v = String(formData.get("mbpView") ?? "");
  if (v !== "penawaran" && v !== "cost") return null;
  if (role !== "EMPLOYEE") throw new UserError("Tampilan MBP terbatas hanya untuk peran Employee.");
  return v;
}

export async function createUser(formData: FormData) {
  const session = await requireAdmin();

  const name = String(formData.get("name") ?? "").trim();
  const username = String(formData.get("username") ?? "").trim().toLowerCase();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const role = String(formData.get("role") ?? "");
  const employeeId = String(formData.get("employeeId") ?? "") || null;
  const pageAccess = parsePageAccess(formData);
  const mbpView = parseMbpView(formData, role);

  if (!name || !username || !email || !password) throw new UserError("Nama, ID login, email, dan password wajib diisi.");
  if (password.length < 6) throw new UserError("Password minimal 6 karakter.");
  if (!ROLES.includes(role as Role)) throw new UserError("Peran tidak valid.");

  const [existingEmail, existingUsername] = await Promise.all([
    db.user.findUnique({ where: { email } }),
    db.user.findUnique({ where: { username } }),
  ]);
  if (existingEmail) throw new UserError("Email ini sudah dipakai pengguna lain.");
  if (existingUsername) throw new UserError("ID login ini sudah dipakai pengguna lain.");
  if (await db.user.findFirst({ where: { OR: [{ email: username }, { username: email }] } })) throw new UserError("ID login dan email tidak boleh sama dengan milik pengguna lain.");

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await db.user.create({
    data: { name, username, email, passwordHash, role, employeeId, pageAccess, mbpView },
  });

  await db.auditLog.create({
    data: {
      userId: session.user.id,
      action: "user.create",
      entity: "User",
      entityId: user.id,
      detail: JSON.stringify({ username, email, role, customAccess: pageAccess.length > 0 ? pageAccess : undefined }),
    },
  });

  revalidatePath("/pengguna");
}

export async function updateUser(formData: FormData) {
  const session = await requireAdmin();

  const userId = String(formData.get("userId") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  const username = String(formData.get("username") ?? "").trim().toLowerCase();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const role = String(formData.get("role") ?? "");
  const active = formData.get("active") === "on";
  const employeeId = String(formData.get("employeeId") ?? "") || null;
  const pageAccess = parsePageAccess(formData);
  const mbpView = parseMbpView(formData, role);

  if (!userId) throw new UserError("Pengguna tidak ditemukan.");
  if (!name || !username || !email) throw new UserError("Nama, ID login, dan email wajib diisi.");
  if (!ROLES.includes(role as Role)) throw new UserError("Peran tidak valid.");

  const target = await db.user.findUnique({ where: { id: userId } });
  if (!target) throw new UserError("Pengguna tidak ditemukan.");
  if (target.id === session.user.id && !active) {
    throw new UserError("Tidak bisa menonaktifkan akun sendiri.");
  }
  if (target.id === session.user.id && role !== "ADMIN") {
    throw new UserError("Tidak bisa mengubah peran akun sendiri dari Admin.");
  }

  if (email !== target.email) {
    const existing = await db.user.findUnique({ where: { email } });
    if (existing) throw new UserError("Email ini sudah dipakai pengguna lain.");
  }
  if (username !== target.username) {
    const existing = await db.user.findUnique({ where: { username } });
    if (existing) throw new UserError("ID login ini sudah dipakai pengguna lain.");
  }
  if (await db.user.findFirst({ where: { id: { not: userId }, OR: [{ email: username }, { username: email }] } })) throw new UserError("ID login dan email tidak boleh sama dengan milik pengguna lain.");

  await db.user.update({
    where: { id: userId },
    data: { name, username, email, role, active, employeeId, pageAccess, mbpView },
  });
  // Deactivation / role changes apply to sessions already logged in.
  forgetCachedAccount(userId);

  await db.auditLog.create({
    data: {
      userId: session.user.id,
      action: "user.update",
      entity: "User",
      entityId: userId,
      detail: JSON.stringify({ username, email, role, active, customAccess: pageAccess.length > 0 ? pageAccess : undefined }),
    },
  });

  revalidatePath("/pengguna");
}

export async function deleteUser(formData: FormData) {
  const session = await requireAdmin();

  const userId = String(formData.get("userId") ?? "");
  if (!userId) throw new UserError("Pengguna tidak ditemukan.");
  if (userId === session.user.id) throw new UserError("Tidak bisa menghapus akun sendiri.");

  const target = await db.user.findUnique({ where: { id: userId } });
  if (!target) throw new UserError("Pengguna tidak ditemukan.");

  await db.user.delete({ where: { id: userId } });
  forgetCachedAccount(userId);

  await db.auditLog.create({
    data: {
      userId: session.user.id,
      action: "user.delete",
      entity: "User",
      entityId: userId,
      detail: JSON.stringify({ email: target.email, name: target.name }),
    },
  });

  revalidatePath("/pengguna");
}

export async function resetUserPassword(formData: FormData) {
  const session = await requireAdmin();

  const userId = String(formData.get("userId") ?? "");
  const password = String(formData.get("password") ?? "");
  if (!userId) throw new UserError("Pengguna tidak ditemukan.");
  if (password.length < 6) throw new UserError("Password minimal 6 karakter.");

  const passwordHash = await bcrypt.hash(password, 10);
  await db.user.update({ where: { id: userId }, data: { passwordHash } });

  await db.auditLog.create({
    data: { userId: session.user.id, action: "user.passwordReset", entity: "User", entityId: userId },
  });

  revalidatePath("/pengguna");
}

// Admin override for a locked-out 2FA account — the self-service toggle in
// TotpSetupCard only works once logged in, which is exactly what a lost/
// misconfigured authenticator app makes impossible. This is the only way
// back in for that case, so it deliberately skips re-verifying any code.
export async function resetUserTotp(formData: FormData) {
  const session = await requireAdmin();

  const userId = String(formData.get("userId") ?? "");
  if (!userId) throw new UserError("Pengguna tidak ditemukan.");

  await db.user.update({ where: { id: userId }, data: { totpEnabled: false, totpSecret: null } });

  await db.auditLog.create({
    data: { userId: session.user.id, action: "user.totpReset", entity: "User", entityId: userId },
  });

  revalidatePath("/pengguna");
}
