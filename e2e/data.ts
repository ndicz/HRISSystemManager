import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import bcrypt from "bcryptjs";
import { parse } from "dotenv";
import { Client } from "pg";

// Test data goes straight into the database the app uses, so this only ever
// runs against a database on this computer.
const url = parse(readFileSync(".env")).DATABASE_URL;
if (!["127.0.0.1", "localhost"].includes(new URL(url).hostname)) {
  throw new Error("Tes dihentikan: .env tidak menunjuk ke database lokal.");
}

export const CLIENT = "Klien Tes Otomatis";
export const PASSWORD = randomBytes(12).toString("hex");
export const USERS = {
  peminta: { id: "e2e-peminta", name: "Tes Peminta", role: "EMPLOYEE", mbpView: null, pages: ["/mbp"], employeeId: "e2e-karyawan" },
  adminMbp: { id: "e2e-adminmbp", name: "Tes Admin MBP", role: "EMPLOYEE", mbpView: "cost", pages: ["/gudang", "/mbp"], employeeId: null },
  marketing: { id: "e2e-marketing", name: "Tes Marketing", role: "MARKETING", mbpView: null, pages: [], employeeId: null },
  admin: { id: "e2e-admin", name: "Tes Admin", role: "ADMIN", mbpView: null, pages: [], employeeId: null },
  hr: { id: "e2e-hr", name: "Tes HR", role: "HR", mbpView: null, pages: [], employeeId: null },
  finance: { id: "e2e-finance", name: "Tes Finance", role: "FINANCE", mbpView: null, pages: [], employeeId: null },
  supervisor: { id: "e2e-supervisor", name: "Tes Supervisor", role: "SUPERVISOR", mbpView: null, pages: [], employeeId: null },
} as const;
export const MBP_PEOPLE = ["peminta", "adminMbp", "marketing", "admin"] as const;
export type Who = keyof typeof USERS;
export const emailOf = (who: Who) => `${USERS[who].id}@local.test`;

let db: Client;
let accountsBefore: string[] = [];

export async function query<T = Record<string, unknown>>(sql: string, args: unknown[] = []): Promise<T[]> {
  return (await db.query(sql, args)).rows as T[];
}

// Everything the test makes hangs off its own client, employee and users.
async function clean() {
  await query(`delete from "Transaction" t using "InvoiceBj" i where i."clientId"='e2e-klien' and t.source='invoice'
    and (t."desc" like 'Pembayaran ' || i."invoiceNo" || ' (%' or t."desc" like 'Pembatalan invoice ' || i."invoiceNo" || ' (%'
      or t."desc" in ('PPN Keluaran ' || i."invoiceNo", 'Pembatalan PPN Keluaran ' || i."invoiceNo"))`);
  await query(`delete from "MbpRequest" where "createdById" like 'e2e-%'`);
  await query(`delete from "Mbp" where "clientId"='e2e-klien'`);
  await query(`delete from "InvoiceBj" where "clientId"='e2e-klien'`);
  // what the menu tests make (everything they create is named "E2E ...")
  await query(`delete from "Transaction" where "desc" like '%E2E%' or "cashAccountId" in (select id from "CashAccount" where name like 'E2E%') or "accountCoaId" in (select id from "Account" where name like 'E2E%')`);
  await query(`delete from "InventoryRequest" where "itemName" like 'E2E%'`);
  await query(`delete from "InventoryItem" where name like 'E2E%'`);
  await query(`delete from "Payable" where "vendorName" like 'E2E%'`);
  await query(`delete from "CashAccount" where name like 'E2E%'`);
  await query(`delete from "Account" where name like 'E2E%'`);
  await query(`delete from "Candidate" where name like 'E2E%'`);
  await query(`delete from "Lead" where "companyName" like 'E2E%'`);
  await query(`delete from "ClosedPeriod" where "closedBy" like 'e2e-%'`);
  await query(`delete from "Invoice" where "clientId" in (select id from "Client" where name like 'E2E%')`);
  await query(`delete from "InvoiceBj" where "clientId" in (select id from "Client" where name like 'E2E%')`);
  await query(`delete from "AuditLog" where "userId" like 'e2e-%' or "userId" in (select id from "User" where email like 'e2e-%')`);
  await query(`delete from "User" where email like 'e2e-%'`);
  await query(`delete from "Employee" where name like 'E2E%'`);
  await query(`delete from "Client" where name like 'E2E%'`);
  await query(`delete from "Site" where name like 'E2E%'`);
  await query(`delete from "Position" where name like 'E2E%'`);
  await query(`delete from "AuditLog" where "userId" like 'e2e-%'`);
  await query(`delete from "User" where id like 'e2e-%'`);
  await query(`delete from "Employee" where id='e2e-karyawan'`);
  await query(`delete from "Client" where id='e2e-klien'`);
}

export async function setUp() {
  db = new Client({ connectionString: url }); // one per test file
  await db.connect();
  await clean();
  accountsBefore = (await query<{ id: string }>(`select id from "Account"`)).map((a) => a.id);
  await query(`insert into "Client"(id,name,pic,"feeType","feeValue","contractStart","contractEnd") values('e2e-klien',$1,'','percent',0,now(),now())`, [CLIENT]);
  await query(`insert into "Employee"(id,"empCode",name,"siteId","positionId","hireDate","contractType","updatedAt")
    select 'e2e-karyawan','E2E-0001','Tes Peminta',(select id from "Site" limit 1),(select id from "Position" limit 1),now(),'PKWT',now()`);
  const hash = await bcrypt.hash(PASSWORD, 10);
  for (const who of Object.keys(USERS) as Who[]) {
    const u = USERS[who];
    await query(`insert into "User"(id,email,"passwordHash",name,role,"mbpView","pageAccess","employeeId","updatedAt") values($1,$2,$3,$4,$5,$6,$7,$8,now())`,
      [u.id, emailOf(who), hash, u.name, u.role, u.mbpView, u.pages, u.employeeId]);
  }
}

export async function tearDown() {
  await clean();
  // accounts the app made for the first payment ever (Dana Klien, PPN)
  await query(`delete from "Account" a where not (a.id = any($1)) and not exists (select 1 from "Transaction" t where t."accountCoaId"=a.id)`, [accountsBefore]);
  await db.end();
}
