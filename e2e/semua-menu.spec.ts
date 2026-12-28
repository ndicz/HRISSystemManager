import { test, expect, type Page } from "@playwright/test";
import { query, setUp, tearDown, USERS, type Who } from "./data";
import { APP, login } from "./langkah";

// Every menu, as the people who really use it. Everything this test makes is
// named "E2E ..." and removed at the end (data.ts), so your own data stays as it is.
const as = {} as Record<Who, Page>;
const errors: string[] = [];
test.beforeAll(async ({ browser }) => {
  await setUp();
  await query(`update "Employee" set "ktpNumber"='3171999999990001', "bankAccount"='9988776655', "bankName"='BCA' where id='e2e-karyawan'`);
  for (const who of Object.keys(USERS) as Who[]) {
    as[who] = await login(browser, who);
    as[who].on("pageerror", (e) => errors.push(`${who}: ${e.message}`));
  }
});
test.afterAll(tearDown);

const ALL = ["/", "/absensi", "/laporan", "/karyawan", "/cuti", "/rekrutmen", "/penggajian", "/kas", "/gudang", "/mbp", "/klien", "/crm", "/pajak", "/kemenaker", "/audit", "/pengguna"];
const MAY: Record<string, string[]> = {
  admin: ALL,
  hr: ["/", "/absensi", "/laporan", "/karyawan", "/cuti", "/rekrutmen", "/penggajian", "/gudang", "/pajak", "/kemenaker"],
  finance: ["/", "/penggajian", "/kas", "/gudang", "/mbp", "/klien", "/pajak"],
  supervisor: ["/", "/absensi", "/laporan", "/cuti"],
};
const closeWhatIsOpen = async (p: Page) => { await p.locator(".dialog button", { hasText: /^(Batal|Tutup)$/ }).first().click({ timeout: 1500 }).catch(() => {}); };
const dialog = (p: Page) => p.locator(".dialog");
const money = (n: number) => "Rp" + n.toLocaleString("id-ID");
const num = async (sql: string, args: unknown[] = []) => (await query<{ n: number }>(`select count(*)::int n from (${sql}) x`, args))[0].n;
const todayDdmmyyyy = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10).split("-").reverse().join("");

test("Menu per peran: yang boleh terbuka tanpa galat dan tidak melebar, yang tidak boleh ditolak", async () => {
  for (const [who, may] of Object.entries(MAY)) {
    const p = as[who as Who];
    for (const path of ALL) {
      const res = await p.goto(APP + path, { waitUntil: "networkidle" });
      const denied = p.url().includes("akses-ditolak");
      expect(denied, `${who} ${path}`).toBe(!may.includes(path));
      if (!denied) {
        expect(res!.status(), `${who} ${path}`).toBeLessThan(400);
        expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${who} ${path} melebar`).toBeLessThanOrEqual(1);
        await expect(p.locator("h1").first(), `${who} ${path}`).toBeVisible();
      }
    }
  }
  expect(errors).toEqual([]);
});

test("Data pribadi dan uang tidak ikut terkirim ke yang tidak berhak (Supervisor)", async () => {
  for (const path of ["/", "/absensi", "/cuti"]) {
    await as.supervisor.goto(APP + path, { waitUntil: "networkidle" });
    const html = await as.supervisor.content();
    for (const secret of ["3171999999990001", "9988776655", "salaryComponents"]) expect(html, `${path} memuat ${secret}`).not.toContain(secret);
  }
  await as.supervisor.goto(APP + "/", { waitUntil: "networkidle" });
  await expect(as.supervisor.getByText("Saldo kas")).toHaveCount(0);
  await as.admin.goto(APP + "/", { waitUntil: "networkidle" });
  await expect(as.admin.getByText("Saldo kas (s.d. akhir periode)")).toBeVisible();
});

test("Karyawan & Lokasi: tempat kerja, posisi, karyawan, nomor kembar, resign, login berhenti", async () => {
  const p = as.hr;
  await p.goto(APP + "/karyawan", { waitUntil: "networkidle" });
  await p.getByRole("button", { name: "+ Tambah tempat kerja" }).click();
  await dialog(p).locator("#site-name").fill("E2E Lokasi");
  await dialog(p).locator("#site-umr").fill("3000000");
  await dialog(p).getByRole("button", { name: "Simpan" }).click();
  await expect(p.getByText("E2E Lokasi").first()).toBeVisible();
  await p.getByRole("button", { name: "+ Tambah posisi" }).click();
  await dialog(p).locator("#pos-name").fill("E2E Posisi");
  await dialog(p).locator("#pos-salary").fill("6000000");
  await dialog(p).getByRole("button", { name: "Simpan" }).click();
  await expect.poll(() => num(`select 1 from "Position" where name='E2E Posisi'`)).toBe(1);
  await p.getByRole("button", { name: "+ Tambah karyawan" }).click();
  await dialog(p).locator("#name").fill("E2E Budi");
  await dialog(p).locator("#siteId").selectOption({ label: "E2E Lokasi" });
  await dialog(p).locator("#positionId").selectOption({ label: "E2E Posisi" });
  await dialog(p).getByRole("button", { name: "Simpan" }).click();
  await expect.poll(() => num(`select 1 from "Employee" where name='E2E Budi'`)).toBe(1);
  const [emp] = await query<{ id: string; empCode: string }>(`select id,"empCode" from "Employee" where name='E2E Budi'`);
  expect(emp.empCode).toMatch(/^WSP \d+/); // numbered by itself
  expect(await query(`select amount::int amount from "SalaryComponent" where "employeeId"=$1`, [emp.id])).toEqual([{ amount: 6000000 }]);
  // a second one with the same number is refused
  await p.getByRole("button", { name: "+ Tambah karyawan" }).click();
  await dialog(p).locator("#name").fill("E2E Kembar");
  await dialog(p).locator("#empCode").fill(emp.empCode);
  await dialog(p).locator("#siteId").selectOption({ label: "E2E Lokasi" });
  await dialog(p).locator("#positionId").selectOption({ label: "E2E Posisi" });
  await dialog(p).getByRole("button", { name: "Simpan" }).click();
  await expect(dialog(p).getByText(/sudah digunakan/)).toBeVisible();
  await closeWhatIsOpen(p);
  expect(await num(`select 1 from "Employee" where name='E2E Kembar'`)).toBe(0);
  // a login for him, then he resigns: the date can't be ahead, and the login stops
  await query(`insert into "User"(id,email,"passwordHash",name,role,"employeeId","updatedAt") values('e2e-budi','e2e-budi@local.test','x','E2E Budi','EMPLOYEE',$1,now())`, [emp.id]);
  await p.reload({ waitUntil: "networkidle" });
  await p.getByPlaceholder(/Cari/).first().fill("E2E Budi");
  await p.locator("tr", { hasText: "E2E Budi" }).getByRole("button", { name: "Resign" }).click();
  await dialog(p).locator("#resignDate").fill("01012099");
  await dialog(p).locator("#resignReason").fill("tes");
  await dialog(p).locator("button[type=submit]").click();
  await expect(dialog(p).getByText(/belum tiba/)).toBeVisible();
  expect(await query(`select status from "Employee" where id=$1`, [emp.id])).toEqual([{ status: "aktif" }]);
  await dialog(p).locator("#resignDate").fill(todayDdmmyyyy());
  await dialog(p).locator("button[type=submit]").click();
  await expect.poll(async () => (await query<{ status: string }>(`select status from "Employee" where id=$1`, [emp.id]))[0].status).toBe("resign");
  expect(await query(`select active from "User" where id='e2e-budi'`)).toEqual([{ active: false }]);
});

test("Cuti: tidak bertumpuk, Minggu tidak dihitung, kuota dijaga, setuju mengisi absensi, tolak mengembalikan", async () => {
  const p = as.hr;
  const ajukan = async (start: string, end: string) => {
    await p.goto(APP + "/cuti", { waitUntil: "networkidle" });
    await p.getByRole("button", { name: "+ Ajukan cuti" }).click();
    await dialog(p).locator("#employeeId").click();
    await dialog(p).getByRole("button", { name: /Tes Peminta/ }).click();
    await dialog(p).locator("#startDate").fill(start);
    await dialog(p).locator("#endDate").fill(end);
    await dialog(p).locator("#reason").fill("E2E cuti");
    await dialog(p).locator("button[type=submit]").click();
  };
  await query(`update "Employee" set "cutiKuota"=5 where id='e2e-karyawan'`);
  await ajukan("02112026", "08112026"); // Mon-Sun: 6 leave days, the Sunday is not one
  await expect.poll(() => num(`select 1 from "LeaveRequest" where "employeeId"='e2e-karyawan'`)).toBe(1);
  await ajukan("05112026", "06112026");
  await expect(dialog(p).getByText(/bertumpuk/)).toBeVisible();
  await closeWhatIsOpen(p);
  expect(await num(`select 1 from "LeaveRequest" where "employeeId"='e2e-karyawan'`)).toBe(1);
  await p.goto(APP + "/cuti", { waitUntil: "networkidle" });
  await p.locator("tr", { hasText: "E2E cuti" }).getByRole("button", { name: "Setujui" }).click();
  await expect(p.getByText(/Kuota cuti/).first()).toBeVisible(); // 6 days against a quota of 5
  await query(`update "Employee" set "cutiKuota"=12 where id='e2e-karyawan'`);
  await p.reload({ waitUntil: "networkidle" });
  await p.locator("tr", { hasText: "E2E cuti" }).getByRole("button", { name: "Setujui" }).click();
  await expect.poll(() => num(`select 1 from "AttendanceRecord" where "employeeId"='e2e-karyawan' and status='Cuti'`)).toBe(6);
  await query(`update "LeaveRequest" set status='menunggu' where "employeeId"='e2e-karyawan'`);
  await p.reload({ waitUntil: "networkidle" });
  await p.locator("tr", { hasText: "E2E cuti" }).getByRole("button", { name: "Tolak" }).click();
  await expect.poll(() => num(`select 1 from "AttendanceRecord" where "employeeId"='e2e-karyawan'`)).toBe(0);
});

test("Absensi dan Laporan Kehadiran: rekap bulanan terbuka dan Tahunan berisi", async () => {
  await query(`insert into "AttendanceRecord"(id,"employeeId",date,status,"lateMin") select 'e2e-a'||g,'e2e-karyawan',('2026-10-0'||g)::date,'Hadir',0 from generate_series(1,5) g`);
  const p = as.hr;
  await p.goto(APP + "/absensi", { waitUntil: "networkidle" });
  await p.getByPlaceholder(/Cari/).first().fill("Tes Peminta");
  const row = p.locator("tr", { hasText: "Tes Peminta" }).first();
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Rekap bulanan" }).click();
  await expect(dialog(p).getByText("Hadir").first()).toBeVisible();
  await closeWhatIsOpen(p);
  await p.goto(APP + "/laporan", { waitUntil: "networkidle" });
  await p.locator(".seg-opt", { hasText: "Tahunan" }).click();
  await expect(p.locator("h1")).toBeVisible();
  await query(`delete from "AttendanceRecord" where "employeeId"='e2e-karyawan'`);
});

test("Rekrutmen: lamaran, interview, diterima; yang sudah aktif tidak bisa ditolak lagi", async () => {
  const p = as.hr;
  await p.goto(APP + "/rekrutmen", { waitUntil: "networkidle" });
  await p.getByRole("button", { name: "+ Tambah kandidat" }).click();
  await dialog(p).locator("#name").fill("E2E Kandidat");
  await dialog(p).locator("#position").selectOption({ index: 1 }).catch(async () => { await dialog(p).locator("#position").fill("E2E Posisi"); });
  await dialog(p).locator("button[type=submit]").click();
  const row = () => p.locator("tr", { hasText: "E2E Kandidat" });
  await expect(row()).toBeVisible();
  await row().getByRole("button", { name: "Jadwalkan interview" }).click();
  await expect(row().getByRole("button", { name: "Terima" })).toBeVisible();
  await row().getByRole("button", { name: "Terima" }).click();
  await expect(row().getByRole("button", { name: "Aktifkan sebagai karyawan" })).toBeVisible();
  expect(await query(`select status from "Candidate" where name='E2E Kandidat'`)).toEqual([{ status: "diterima" }]);
  await query(`update "Candidate" set status='aktif' where name='E2E Kandidat'`);
  await p.reload({ waitUntil: "networkidle" });
  await expect(row().getByRole("button", { name: "Tolak" })).toBeDisabled();
});

test("Gudang: barang, ambil, selesai ke Kas, stok tidak bisa minus", async () => {
  const p = as.admin;
  await p.goto(APP + "/gudang", { waitUntil: "networkidle" });
  await p.getByRole("button", { name: "+ Tambah barang" }).click();
  await dialog(p).locator("#inv-name").fill("E2E Kabel");
  await dialog(p).locator("#inv-qty").fill("5");
  await dialog(p).locator("#inv-price").fill("100000");
  await dialog(p).locator("button[type=submit]").click();
  await expect(p.getByText("E2E Kabel").first()).toBeVisible();
  const [{ id: itemId }] = await query<{ id: string }>(`select id from "InventoryItem" where name='E2E Kabel'`);
  await query(`insert into "InventoryRequest"(id,"itemId","itemName",qty,"unitPrice","requesterName",status) values('e2e-r1',$1,'E2E Kabel',4,100000,'E2E A','berjalan'),('e2e-r2',$1,'E2E Kabel',4,100000,'E2E B','berjalan')`, [itemId]);
  await p.reload({ waitUntil: "networkidle" });
  await p.getByRole("button", { name: "Selesaikan" }).first().click();
  await expect.poll(() => num(`select 1 from "InventoryRequest" where id in ('e2e-r1','e2e-r2') and status='selesai'`)).toBe(1);
  await p.reload({ waitUntil: "networkidle" });
  await p.getByRole("button", { name: "Selesaikan" }).first().click();
  await expect(p.getByText(/Stok tidak cukup/).first()).toBeVisible();
  expect(await query(`select qty from "InventoryItem" where id=$1`, [itemId])).toEqual([{ qty: 1 }]);
  expect(await query(`select amount::float8 amount,type from "Transaction" where "desc" like '%E2E Kabel%'`)).toEqual([{ amount: 400000, type: "keluar" }]);
});

test("Kas: rekening, akun, transaksi, transfer, hutang dibayar, semua laporan terbuka", async () => {
  const p = as.finance;
  await p.goto(APP + "/kas", { waitUntil: "networkidle" });
  await p.locator(".seg-opt", { hasText: "Rekening" }).click();
  for (const [name, opening] of [["E2E Kas A", "1000000"], ["E2E Kas B", ""]]) {
    await p.getByRole("button", { name: "+ Rekening baru" }).click();
    await dialog(p).locator("#cashacc-name").fill(name);
    if (opening) await dialog(p).locator("#cashacc-opening").fill(opening);
    await dialog(p).locator("button[type=submit]").click();
    await expect(p.getByText(name).first()).toBeVisible();
  }
  await p.locator(".seg-opt", { hasText: "Daftar Akun (COA)" }).click();
  await p.getByRole("button", { name: "+ Akun baru" }).click();
  await dialog(p).locator("#code").fill("5990");
  await dialog(p).locator("#name").fill("E2E Biaya");
  await dialog(p).locator("button[type=submit]").click();
  await expect(p.getByText("E2E Biaya").first()).toBeVisible();
  await p.getByRole("button", { name: "+ Akun baru" }).click();
  await dialog(p).locator("#code").fill("5991");
  await dialog(p).locator("#name").fill("E2E Biaya");
  await dialog(p).locator("button[type=submit]").click();
  await expect(dialog(p).getByText(/Sudah ada akun/)).toBeVisible();
  await closeWhatIsOpen(p);
  await p.locator(".seg-opt", { hasText: "Transaksi" }).first().click();
  await p.getByRole("button", { name: /Catat transaksi|Transaksi baru|\+ Transaksi/ }).first().click();
  const biaya = await query<{ id: string }>(`select id from "Account" where name='E2E Biaya'`);
  const kasA = await query<{ id: string }>(`select id from "CashAccount" where name='E2E Kas A'`);
  await dialog(p).locator("#accountCoaId").selectOption(biaya[0].id);
  await dialog(p).locator("#cashAccountId").selectOption(kasA[0].id);
  await dialog(p).locator("#desc").fill("E2E bayar listrik");
  await dialog(p).locator("#amount").fill("250000");
  await dialog(p).locator("button[type=submit]").click();
  await expect.poll(() => num(`select 1 from "Transaction" where "desc"='E2E bayar listrik'`)).toBe(1);
  await p.locator(".seg-opt", { hasText: "Rekening" }).click();
  await p.getByRole("button", { name: /Transfer/ }).first().click();
  const kasB = await query<{ id: string }>(`select id from "CashAccount" where name='E2E Kas B'`);
  await dialog(p).locator("#fromId").selectOption(kasA[0].id);
  await dialog(p).locator("#toId").selectOption(kasB[0].id);
  await dialog(p).locator("#amount").fill("300000");
  await dialog(p).locator("button[type=submit]").click();
  await expect.poll(() => num(`select 1 from "Transaction" where "cashAccountId" in ($1,$2) and "isTransfer"`, [kasA[0].id, kasB[0].id])).toBe(2);
  await p.reload({ waitUntil: "networkidle" });
  await p.locator(".seg-opt", { hasText: "Rekening" }).click();
  await expect(p.locator(".card", { hasText: "E2E Kas A" }).last()).toContainText(money(450000)); // 1.000.000 - 250.000 - 300.000
  await expect(p.locator(".card", { hasText: "E2E Kas B" }).last()).toContainText(money(300000));
  await p.locator(".seg-opt", { hasText: "Hutang Usaha" }).click();
  await p.getByRole("button", { name: "+ Catat hutang" }).click();
  await dialog(p).locator("#vendorName").fill("E2E Vendor");
  await dialog(p).locator("#amount").fill("700000");
  await dialog(p).locator("#dueDate").fill("30122026");
  await dialog(p).locator("button[type=submit]").click();
  await p.locator("tr", { hasText: "E2E Vendor" }).getByRole("button", { name: "Bayar" }).click();
  await expect.poll(async () => (await query<{ status: string }>(`select status from "Payable" where "vendorName"='E2E Vendor'`))[0]?.status).toBe("lunas");
  expect(await query(`select amount::float8 amount,type from "Transaction" where "desc" like '%E2E Vendor%'`)).toEqual([{ amount: 700000, type: "keluar" }]);
  for (const tab of ["Laba Rugi", "Neraca", "Arus Kas", "Piutang Usaha", "Anggaran"]) {
    await p.locator(".seg-opt", { hasText: tab }).click();
    await expect(p.locator(".card").first()).toBeVisible();
  }
});

test("Klien & Tagihan: klien, nama kembar ditolak, invoice outsourcing kirim, lunas, batal", async () => {
  const p = as.finance;
  await p.goto(APP + "/klien", { waitUntil: "networkidle" });
  await p.getByRole("button", { name: "+ Tambah klien" }).click();
  await dialog(p).locator("#name").fill("E2E PT Maju");
  await dialog(p).locator("#feeValue").fill("10");
  await dialog(p).locator("button[type=submit]").click();
  await expect(p.getByText("E2E PT Maju").first()).toBeVisible();
  await p.getByRole("button", { name: "+ Tambah klien" }).click();
  await dialog(p).locator("#name").fill("e2e pt maju");
  await dialog(p).locator("button[type=submit]").click();
  await expect(dialog(p).getByText(/sudah ada/)).toBeVisible();
  await closeWhatIsOpen(p);
  expect(await num(`select 1 from "Client" where name ilike 'e2e pt maju'`)).toBe(1);
  const [{ id: clientId }] = await query<{ id: string }>(`select id from "Client" where name='E2E PT Maju'`);
  await query(`insert into "Employee"(id,"empCode",name,"siteId","positionId","hireDate","contractType","clientId","updatedAt") select 'e2e-out','E2E-OUT','E2E Penempatan',(select id from "Site" limit 1),(select id from "Position" limit 1),'2026-01-05','PKWT',$1,now()`, [clientId]);
  await query(`insert into "SalaryComponent"(id,"employeeId",name,amount) values('e2e-out-s','e2e-out','Gaji Pokok',5000000)`);
  await p.reload({ waitUntil: "networkidle" });
  await p.getByRole("button", { name: "Generate tagihan" }).click();
  await expect.poll(() => num(`select 1 from "Invoice" where "clientId"=$1`, [clientId]), { timeout: 20000 }).toBeGreaterThan(0);
  const [inv] = await query<{ total: number; invoiceNo: string }>(`select total::float8 total,"invoiceNo" from "Invoice" where "clientId"=$1`, [clientId]);
  expect(inv.total).toBe(5500000); // 5.000.000 + fee 10%
  const row = () => p.locator("tr", { hasText: inv.invoiceNo });
  await row().getByRole("button", { name: "Kirim tagihan" }).click();
  await expect(row().getByRole("button", { name: "Tandai lunas" })).toBeVisible();
  await row().getByRole("button", { name: "Tandai lunas" }).click();
  await expect.poll(async () => await query(`select amount::float8 amount,type from "Transaction" where "desc" like $1`, [`%${inv.invoiceNo}%`])).toEqual([{ amount: 5500000, type: "masuk" }]);
  await row().getByRole("button", { name: "Batalkan" }).click();
  await expect.poll(async () => (await query<{ type: string }>(`select type from "Transaction" where "desc" like $1 order by type`, [`%${inv.invoiceNo}%`])).map((r) => r.type)).toEqual(["keluar", "masuk"]);
  await query(`delete from "Transaction" where "desc" like $1`, [`%${inv.invoiceNo}%`]);
});

test("CRM: prospek, semua tahap, jadikan klien ditolak kalau namanya sudah ada", async () => {
  const p = as.admin;
  await p.goto(APP + "/crm", { waitUntil: "networkidle" });
  await p.getByRole("button", { name: "+ Prospek baru" }).click();
  await dialog(p).locator("#lead-companyName").fill("E2E Prospek");
  await dialog(p).locator("#lead-estimatedValue").fill("5000000000");
  await dialog(p).locator("button[type=submit]").click();
  await expect(p.getByText("E2E Prospek").first()).toBeVisible();
  expect(await query(`select "estimatedValue"::float8 v from "Lead" where "companyName"='E2E Prospek'`)).toEqual([{ v: 5000000000 }]);
  for (const tab of ["Kontak Awal", "Penawaran", "Negosiasi", "Deal", "Batal", "Semua"]) {
    await p.locator(".seg-opt", { hasText: tab }).click();
    await expect(p.locator("h1")).toBeVisible();
  }
  await query(`insert into "Client"(id,name,pic,"feeType","feeValue","contractStart","contractEnd") values('e2e-crm','E2E Prospek','','percent',0,now(),now())`);
  await query(`update "Lead" set stage='deal' where "companyName"='E2E Prospek'`);
  await p.reload({ waitUntil: "networkidle" });
  await p.locator(".seg-opt", { hasText: "Semua" }).click();
  await p.locator("tr", { hasText: "E2E Prospek" }).getByRole("button", { name: "Detail" }).click();
  await p.getByRole("button", { name: /Jadikan klien/i }).first().click();
  await expect(p.getByText(/Sudah ada klien/).first()).toBeVisible();
  expect(await num(`select 1 from "Client" where name='E2E Prospek'`)).toBe(1);
});

test("Pengguna: buat akun, ID login dan email tidak boleh menyamai milik orang lain", async () => {
  const p = as.admin;
  await p.goto(APP + "/pengguna", { waitUntil: "networkidle" });
  const make = async (name: string, username: string, email: string) => {
    await p.getByRole("button", { name: "+ Tambah pengguna" }).click();
    await dialog(p).locator("#user-name").fill(name);
    await dialog(p).locator("#user-username").fill(username);
    await dialog(p).locator("#user-email").fill(email);
    await dialog(p).locator("#user-password").fill("abcdef123");
    await dialog(p).locator("#user-role").selectOption("EMPLOYEE");
    await dialog(p).locator("button[type=submit]").click();
  };
  await make("E2E Orang", "e2eorang", "e2e-orang@local.test");
  await expect(p.getByText("e2e-orang@local.test").first()).toBeVisible();
  await make("E2E Kembar", "e2e-orang@local.test", "e2e-kembar@local.test");
  await expect(dialog(p).getByText(/tidak boleh sama/)).toBeVisible();
  await closeWhatIsOpen(p);
  expect(await num(`select 1 from "User" where email='e2e-kembar@local.test'`)).toBe(0);
  await make("E2E Dobel", "e2eorang", "e2e-dobel@local.test");
  await expect(dialog(p).getByText(/sudah dipakai/)).toBeVisible();
  await closeWhatIsOpen(p);
});

test("Audit Log, Laporan Pajak dan Laporan Kemenaker terbuka dan berisi", async () => {
  await as.admin.goto(APP + "/audit", { waitUntil: "networkidle" });
  await expect(as.admin.locator("table tbody tr").first()).toBeVisible();
  for (const path of ["/pajak", "/kemenaker"]) {
    await as.hr.goto(APP + path, { waitUntil: "networkidle" });
    await expect(as.hr.locator("table tbody tr").first()).toBeVisible();
  }
});

test("Penggajian: dibayar sekali ke Kas, masuk di tengah periode dipotong, kasbon terpotong, slip terbuka", async () => {
  await query(`insert into "Employee"(id,"empCode",name,"siteId","positionId","hireDate","contractType","updatedAt") select 'e2e-g1','E2E-G1','E2E Gaji Penuh',(select id from "Site" limit 1),(select id from "Position" limit 1),'2026-01-05'::timestamp,'PKWT',now()
    union all select 'e2e-g2','E2E-G2','E2E Gaji Baru',(select id from "Site" limit 1),(select id from "Position" limit 1),'2026-10-26'::timestamp,'PKWT',now()
    union all select 'e2e-g3','E2E-G3','E2E Gaji Kasbon',(select id from "Site" limit 1),(select id from "Position" limit 1),'2026-01-05'::timestamp,'PKWT',now()`);
  await query(`insert into "SalaryComponent"(id,"employeeId",name,amount) values('e2e-g1s','e2e-g1','Gaji Pokok',3000000),('e2e-g2s','e2e-g2','Gaji Pokok',3000000),('e2e-g3s','e2e-g3','Gaji Pokok',3000000)`);
  await query(`update "Employee" set kasbon=1000000 where id='e2e-g3'`);
  await query(`insert into "AttendanceRecord"(id,"employeeId",date,status,"lateMin")
    select 'e2e-'||e||to_char(d,'MMDD'), e, d::date, 'Hadir', 0 from unnest(array['e2e-g1','e2e-g2','e2e-g3']) e, generate_series('2026-10-21'::date,'2026-11-20'::date,'1 day') d
    where extract(dow from d)<>0 and (e<>'e2e-g2' or d>='2026-10-26')`);
  const p = as.finance;
  p.on("dialog", (d) => d.accept());
  await p.goto(APP + "/penggajian", { waitUntil: "networkidle" });
  await p.locator("#gaji-period").selectOption("2026-11");
  await p.getByPlaceholder(/Cari/).first().fill("E2E Gaji");
  await expect(p.getByText("E2E Gaji Penuh").first()).toBeVisible();
  // joined 26 Oct: 26 of the period's 31 days are paid
  await expect(p.locator("tr", { hasText: "E2E Gaji Baru" })).toContainText(money(Math.round((3000000 * 26) / 31)).replace("Rp", "").slice(0, 3));
  // only the three test employees are picked, never everyone unpaid
  for (const name of ["E2E Gaji Penuh", "E2E Gaji Baru", "E2E Gaji Kasbon"]) await p.locator("tr", { hasText: name }).locator("input[type=checkbox]").check();
  await p.getByRole("button", { name: /Bayar Gaji Terpilih/ }).click();
  await dialog(p).getByRole("button", { name: "Bayar", exact: true }).click();
  await expect(dialog(p).getByText(/3 karyawan dibayar/)).toBeVisible({ timeout: 30000 });
  await dialog(p).getByRole("button", { name: "Tutup" }).click();
  await expect.poll(() => num(`select 1 from "Transaction" where "desc" like 'Gaji 2026-11 — E2E%'`), { timeout: 30000 }).toBe(3);
  const gaji = await query<{ desc: string; amount: number }>(`select "desc",amount::float8 amount from "Transaction" where "desc" like 'Gaji 2026-11 — E2E%'`);
  expect(gaji.find((g) => g.desc.includes("Penuh"))!.amount).toBe(3000000);
  expect(gaji.find((g) => g.desc.includes("Kasbon"))!.amount).toBe(2000000);
  expect(gaji.find((g) => g.desc.includes("Baru"))!.amount).toBe(Math.round((3000000 * 26) / 31));
  expect(await query(`select kasbon from "Employee" where id='e2e-g3'`)).toEqual([{ kasbon: 0 }]);
  await p.reload({ waitUntil: "networkidle" });
  expect(await num(`select 1 from "Transaction" where "desc" like 'Gaji 2026-11 — E2E%'`)).toBe(3); // nothing paid twice
  const res = await p.goto(`${APP}/print/slip/e2e-g1?period=2026-11`);
  expect(res!.status()).toBe(200);
  await expect(p.getByText("Total diterima")).toBeVisible();
  await query(`delete from "Transaction" where "desc" like 'Gaji 2026-11 — E2E%'`);
});
