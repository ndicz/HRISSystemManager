import { db } from "@/lib/db";
import { UserError } from "@/lib/userError";

// Accounts the app posts to on its own. Created on first use (a COA label is
// harmless to recreate), and when the Kas Besar is missing the action stops
// with a message, rather than finishing without a Kas entry.
const AUTO = {
  penugasan: { code: "5007", name: "Biaya Penugasan Tambahan" },
  hutang: { code: "5009", name: "Pembayaran Utang Usaha" },
  gudang: { code: "5011", name: "Pengeluaran Barang Gudang" },
} as const;

export async function kasTarget(kind: keyof typeof AUTO) {
  const { code, name } = AUTO[kind];
  const cashAccount = await db.cashAccount.findFirst({ where: { kind: "besar" } });
  if (!cashAccount) throw new UserError("Belum ada rekening Kas Besar — tambahkan dulu di Pengeluaran & Kas, lalu coba lagi.");
  let account = await db.account.findUnique({ where: { code } });
  if (!account) {
    try {
      account = await db.account.create({ data: { code, name, type: "beban" } });
    } catch {
      account = await db.account.findUnique({ where: { code } }); // someone else just made it
    }
  }
  if (!account) throw new UserError(`Akun ${code} ${name} gagal dibuat — coba lagi.`);
  return { account, cashAccount };
}
