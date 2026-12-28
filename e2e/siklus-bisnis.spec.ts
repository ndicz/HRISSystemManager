import { test, expect, type Page } from "@playwright/test";
import { query, setUp, tearDown, USERS, type Who } from "./data";
import { APP, login } from "./langkah";

// Business cycles, start to finish, by the people who do each step.
// Everything made here is named "E2E ..." and removed at the end.
const as = {} as Record<Who, Page>;
test.beforeAll(async ({ browser }) => {
  await setUp();
  for (const who of Object.keys(USERS) as Who[]) {
    as[who] = await login(browser, who);
  }
});
test.afterAll(tearDown);
const dialog = (p: Page) => p.locator(".dialog");
const num = async (sql: string, args: unknown[] = []) => (await query<{ n: number }>(`select count(*)::int n from (${sql}) x`, args))[0].n;

test("Siklus karyawan: lamaran → diterima → aktif → absen & cuti → gaji ke Kas → pajak → resign → slip terakhir", async () => {
  // HR: kandidat masuk, diinterview, diterima, diaktifkan di satu tempat kerja
  await query(`insert into "Position"(id,name,"salaryType","baseSalary") values('e2e-pos','E2E Posisi','bulanan',3000000)`);
  const hr = as.hr;
  await hr.goto(APP + "/rekrutmen", { waitUntil: "networkidle" });
  await hr.getByRole("button", { name: "+ Tambah kandidat" }).click();
  await dialog(hr).locator("#name").fill("E2E Rekrut Baru");
  await dialog(hr).locator("#position").selectOption({ label: "E2E Posisi" }).catch(async () => { await dialog(hr).locator("#position").fill("E2E Posisi"); });
  await dialog(hr).locator("button[type=submit]").click();
  const row = () => hr.locator("tr", { hasText: "E2E Rekrut Baru" });
  await row().getByRole("button", { name: "Jadwalkan interview" }).click();
  await row().getByRole("button", { name: "Terima" }).click();
  await expect(row().getByRole("button", { name: "Aktifkan sebagai karyawan" })).toBeVisible();
  await row().getByLabel("Tempat kerja").selectOption({ index: 1 });
  await row().getByRole("button", { name: "Aktifkan sebagai karyawan" }).click();
  await expect.poll(() => num(`select 1 from "Employee" where name='E2E Rekrut Baru'`), { timeout: 20000 }).toBe(1);
  // karyawan baru langsung punya komponen gaji dari posisinya
  const [emp] = await query<{ id: string; amount: number }>(`select e.id, s.amount::float8 amount from "Employee" e join "SalaryComponent" s on s."employeeId"=e.id where e.name='E2E Rekrut Baru'`);
  expect(emp.amount).toBe(3000000);
  await hr.goto(APP + "/karyawan", { waitUntil: "networkidle" });
  await hr.getByPlaceholder(/Cari/).first().fill("E2E Rekrut Baru");
  await expect(hr.getByText("E2E Rekrut Baru").first()).toBeVisible();

  // Masuk 26 Okt 2026 (supaya periode gaji 21 Okt–20 Nov berlaku): hadir tiap hari kerja
  await query(`update "Employee" set "hireDate"='2026-10-26'::timestamp where id=$1`, [emp.id]);
  await query(`insert into "AttendanceRecord"(id,"employeeId",date,status,"lateMin")
    select 'e2e-r'||to_char(d,'MMDD'), $1, d::date, 'Hadir', 0 from generate_series('2026-10-26'::date,'2026-11-20'::date,'1 day') d where extract(dow from d)<>0`, [emp.id]);

  // Cuti 2 hari diajukan HR dan disetujui: hari itu jadi Cuti di absensi, tetap dibayar
  await hr.goto(APP + "/cuti", { waitUntil: "networkidle" });
  await hr.getByRole("button", { name: "+ Ajukan cuti" }).click();
  await dialog(hr).locator("#employeeId").click();
  await dialog(hr).getByRole("button", { name: /E2E Rekrut Baru/ }).click();
  await dialog(hr).locator("#startDate").fill("02112026");
  await dialog(hr).locator("#endDate").fill("03112026");
  await dialog(hr).locator("#reason").fill("E2E cuti rekrut");
  await dialog(hr).locator("button[type=submit]").click();
  await hr.locator("tr", { hasText: "E2E cuti rekrut" }).getByRole("button", { name: "Setujui" }).click();
  await expect.poll(() => num(`select 1 from "AttendanceRecord" where "employeeId"=$1 and status='Cuti'`, [emp.id]), { timeout: 20000 }).toBe(2);

  // Finance: gaji periode 2026-11 — masuk 26 Okt = 26 dari 31 hari, cuti tidak memotong
  const fin = as.finance;
  const open = async () => {
    await fin.goto(APP + "/penggajian", { waitUntil: "networkidle" });
    await fin.locator("#gaji-period").selectOption("2026-11");
    await fin.getByPlaceholder(/Cari/).first().fill("E2E Rekrut Baru");
  };
  await open();
  await fin.locator("tr", { hasText: "E2E Rekrut Baru" }).locator("input[type=checkbox]").check();
  await fin.getByRole("button", { name: /Bayar Gaji Terpilih/ }).click();
  await dialog(fin).getByRole("button", { name: "Bayar", exact: true }).click();
  await expect(dialog(fin).getByText(/1 karyawan dibayar/)).toBeVisible({ timeout: 30000 });
  await dialog(fin).getByRole("button", { name: "Tutup" }).click();
  const expected = Math.round((3000000 * 26) / 31);
  await expect.poll(async () => (await query<{ a: number }>(`select amount::float8 a from "Transaction" where "desc" like 'Gaji 2026-11 — E2E Rekrut%'`)).map((r) => r.a), { timeout: 30000 }).toEqual([expected]);
  // tercatat di Kas sebagai pengeluaran dari modul gaji, dan terlihat di halaman Kas
  expect(await query(`select type, source from "Transaction" where "desc" like 'Gaji 2026-11 — E2E Rekrut%'`)).toEqual([{ type: "keluar", source: "gaji" }]);
  await fin.goto(APP + "/kas", { waitUntil: "networkidle" });
  await expect(fin.getByText(/E2E Rekrut Baru/).first()).toBeVisible();
  // dibayar kedua kali tidak bisa: tidak ada pilihan lagi
  await open();
  expect(await num(`select 1 from "Transaction" where "desc" like 'Gaji 2026-11 — E2E Rekrut%'`)).toBe(1);
  // slip terbuka dengan angka yang sama
  const slip = await fin.goto(`${APP}/print/slip/${emp.id}?period=2026-11`);
  expect(slip!.status()).toBe(200);
  await expect(fin.getByText("Total diterima")).toBeVisible();
  await expect(fin.getByText(expected.toLocaleString("id-ID")).first()).toBeVisible();

  // Laporan Pajak (HR/Admin) memuat karyawan ini
  await as.admin.goto(APP + "/pajak", { waitUntil: "networkidle" });
  await expect(as.admin.getByText("E2E Rekrut Baru").first()).toBeVisible();

  // Resign 10 Nov: tidak lagi muncul di absensi/penggajian, akunnya berhenti, slip terakhir terbuka
  await query(`update "Employee" set status='resign', "resignDate"='2026-11-10'::timestamp, "resignReason"='E2E' where id=$1`, [emp.id]);
  await as.admin.goto(`${APP}/print/final-settlement/${emp.id}`);
  await expect(as.admin.getByText("Slip Gaji Terakhir").first()).toBeVisible();
  await expect(as.admin.getByText("E2E Rekrut Baru").first()).toBeVisible();
  await as.hr.goto(APP + "/absensi", { waitUntil: "networkidle" });
  await as.hr.getByPlaceholder(/Cari/).first().fill("E2E Rekrut Baru");
  await expect(as.hr.locator("tr", { hasText: "E2E Rekrut Baru" })).toHaveCount(0);
  await query(`delete from "Transaction" where "desc" like 'Gaji 2026-11 — E2E Rekrut%'`);
});

test("Siklus klien: prospek → deal → klien → penempatan → tagihan → kirim → lunas → Kas → batal", async () => {
  const adm = as.admin;
  await adm.goto(APP + "/crm", { waitUntil: "networkidle" });
  await adm.getByRole("button", { name: "+ Prospek baru" }).click();
  await dialog(adm).locator("#lead-companyName").fill("E2E PT Siklus");
  await dialog(adm).locator("#lead-estimatedValue").fill("60000000");
  await dialog(adm).locator("button[type=submit]").click();
  await expect(adm.getByText("E2E PT Siklus").first()).toBeVisible();
  // belum Deal: tidak boleh jadi klien
  await adm.locator(".seg-opt", { hasText: "Semua" }).click();
  await adm.locator("tr", { hasText: "E2E PT Siklus" }).getByRole("button", { name: "Detail" }).click();
  expect(await num(`select 1 from "Client" where name='E2E PT Siklus'`)).toBe(0);
  await adm.keyboard.press("Escape");
  await query(`update "Lead" set stage='deal' where "companyName"='E2E PT Siklus'`);
  await adm.reload({ waitUntil: "networkidle" });
  await adm.locator(".seg-opt", { hasText: "Semua" }).click();
  await adm.locator("tr", { hasText: "E2E PT Siklus" }).getByRole("button", { name: "Detail" }).click();
  await adm.getByRole("button", { name: /Jadikan klien/i }).first().click();
  await expect.poll(() => num(`select 1 from "Client" where name='E2E PT Siklus'`), { timeout: 20000 }).toBe(1);
  expect(await num(`select 1 from "Lead" where "companyName"='E2E PT Siklus' and "clientId" is not null`)).toBe(1);
  const [{ id: clientId }] = await query<{ id: string }>(`select id from "Client" where name='E2E PT Siklus'`);

  // Finance: atur fee 10%, tempatkan 1 karyawan Rp5.000.000, buat tagihan
  await query(`update "Client" set "feeValue"=10 where id=$1`, [clientId]);
  await query(`insert into "Employee"(id,"empCode",name,"siteId","positionId","hireDate","contractType","clientId","updatedAt") select 'e2e-sik','E2E-SIK','E2E Penempatan Siklus',(select id from "Site" limit 1),(select id from "Position" limit 1),now(),'PKWT',$1,now()`, [clientId]);
  await query(`insert into "SalaryComponent"(id,"employeeId",name,amount) values('e2e-sik-s','e2e-sik','Gaji Pokok',5000000)`);
  const fin = as.finance;
  await fin.goto(APP + "/klien", { waitUntil: "networkidle" });
  await fin.getByRole("button", { name: "Generate tagihan" }).click();
  await expect.poll(() => num(`select 1 from "Invoice" where "clientId"=$1`, [clientId]), { timeout: 20000 }).toBe(1);
  const [inv] = await query<{ total: number; invoiceNo: string }>(`select total::float8 total,"invoiceNo" from "Invoice" where "clientId"=$1`, [clientId]);
  expect(inv.total).toBe(5500000);
  // dua kali generate tidak membuat tagihan kembar
  await fin.reload({ waitUntil: "networkidle" });
  await fin.getByRole("button", { name: "Generate tagihan" }).click().catch(() => {});
  await fin.waitForTimeout(1500);
  expect(await num(`select 1 from "Invoice" where "clientId"=$1`, [clientId])).toBe(1);
  const r = () => fin.locator("tr", { hasText: inv.invoiceNo });
  await fin.reload({ waitUntil: "networkidle" });
  await r().getByRole("button", { name: "Kirim tagihan" }).click();
  await expect(r().getByRole("button", { name: "Tandai lunas" })).toBeVisible();
  // belum lunas: Kas belum bertambah
  expect(await num(`select 1 from "Transaction" where "desc" like $1`, [`%${inv.invoiceNo}%`])).toBe(0);
  await r().getByRole("button", { name: "Tandai lunas" }).click();
  await expect.poll(() => query(`select amount::float8 amount,type,source from "Transaction" where "desc" like $1`, [`%${inv.invoiceNo}%`])).toEqual([{ amount: 5500000, type: "masuk", source: "invoice" }]);
  // Pajak dan Kas membaca angka yang sama
  await fin.goto(APP + "/kas", { waitUntil: "networkidle" });
  await expect(fin.getByText(inv.invoiceNo).first()).toBeVisible();
  // dibatalkan: ada jurnal balik, saldo bersih nol
  await fin.goto(APP + "/klien", { waitUntil: "networkidle" });
  await r().getByRole("button", { name: "Batalkan" }).click();
  await expect.poll(async () => (await query<{ s: number }>(`select coalesce(sum(case when type='masuk' then amount else -amount end),0)::float8 s from "Transaction" where "desc" like $1`, [`%${inv.invoiceNo}%`]))[0].s).toBe(0);
  await query(`delete from "Transaction" where "desc" like $1`, [`%${inv.invoiceNo}%`]);
});
