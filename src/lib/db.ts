import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { plainCopy, rupiahAsNumber } from "@/lib/rupiah";

// Types only: the client as the app sees it, with the rupiah columns as plain
// numbers (the query extension in createClient does that at runtime).
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- used by `typeof` below
const typedClient = () => new PrismaClient({ adapter: undefined as never }).$extends({ result: rupiahAsNumber });
type Db = ReturnType<typeof typedClient>;

// Prisma 7 dropped the bundled Rust query engine — every provider needs an
// explicit driver adapter. This is the Postgres (Neon) adapter; the earlier
// SQLite dev setup used @prisma/adapter-better-sqlite3 here instead.

const globalForPrisma = globalThis as unknown as { prisma?: Db };

function createClient() {
  // node-postgres defaults to closing idle pool connections after just
  // 10s — far shorter than Neon's own compute suspend timeout (5min
  // default). That mismatch meant almost every gap between requests
  // (any normal pause between clicks/page loads) forced a brand new
  // TCP+TLS handshake to Neon, each one costing ~2-3s on its own —
  // measured directly: every relation query in a page's `include` was
  // paying this per-query since Prisma fires them concurrently, each
  // grabbing its own fresh connection from a cold pool. Keeping
  // connections alive well past normal request gaps (but still under
  // Neon's own suspend window) lets the pool actually stay warm.
  const adapter = new PrismaPg({
    connectionString: process.env.DATABASE_URL,
    max: 10,
    idleTimeoutMillis: 4 * 60 * 1000,
    keepAlive: true,
  });
  return (new PrismaClient({ adapter }).$extends({ query: { $allModels: { $allOperations: async ({ args, query }) => plainCopy(await query(args)) } } })) as unknown as Db;
}

export const db = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;

// Login accepts either a user's username or their email — both are unique
// identifiers, so either one on its own resolves to exactly one account.
export function findUserByIdentifier(identifier: string) {
  return db.user.findFirst({ where: { OR: [{ username: identifier }, { email: identifier }] } });
}
