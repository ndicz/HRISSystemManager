import { test, expect, type Page } from "@playwright/test";
import { query, setUp, tearDown, USERS, type Who } from "./data";
import { APP, login } from "./langkah";
import { computeTax, pph21Annual, computeBpjsKesehatan } from "../src/lib/payroll";

const SHOT = process.env.SHOT_DIR ?? "";
const as = {} as Record<Who, Page>;
test.beforeAll(async ({ browser }) => {
  await setUp();
  for (const who of Object.keys(USERS) as Who[]) as[who] = await login(browser, who);
});
test.afterAll(tearDown);

test("PPh21: hitungan tangan sama dengan hitungan aplikasi", () => {
  // 10jt/bulan: 120jt - biaya jabatan 6jt - PTKP 54jt = PKP 60jt, pajak 5% = 3jt setahun
  expect(computeTax(10_000_000, 0).pkp).toBe(60_000_000);
  expect(computeTax(10_000_000, 0).pph21Bulan).toBeCloseTo(250_000, 0);
  // di bawah PTKP: nol
  expect(computeTax(4_000_000, 0).pph21Bulan).toBe(0);
  // PKP 300jt: 3jt + 190jt*15% + 50jt*25% = 44jt
  expect(pph21Annual(300_000_000)).toBe(44_000_000);
  // PKP 600jt: 3 + 28.5 + 62.5 + 100jt*30% = 124jt
  expect(pph21Annual(600_000_000)).toBe(124_000_000);
  // lembur ikut dihitung
  expect(computeTax(10_000_000, 2_000_000).brutoBulan).toBe(12_000_000);
  // BPJS Kesehatan dibatasi gaji 12jt
  expect(computeBpjsKesehatan(20_000_000)).toEqual({ perusahaan: 480_000, karyawan: 120_000 });
});

test("Absensi: koreksi satu hari dari rekap tersimpan dan tercatat di Audit Log", async () => {
  await query(`insert into "AttendanceRecord"(id,"employeeId",date,status,"lateMin") select 'e2e-a'||g,'e2e-karyawan',('2026-10-0'||g)::date,'Hadir',0 from generate_series(1,5) g`);
  const p = as.hr;
  p.on("dialog", (d) => d.accept());
  await p.goto(APP + "/absensi", { waitUntil: "networkidle" });
  await p.getByPlaceholder(/Cari/).first().fill("Tes Peminta");
  await p.locator("tr", { hasText: "Tes Peminta" }).first().getByRole("button", { name: "Rekap bulanan" }).click();
  const sel = p.locator(".dialog select").filter({ has: p.locator("option", { hasText: "Sakit" }) }).last();
  await expect(sel).toBeVisible();
  await sel.selectOption("Sakit");
  await expect.poll(async () => (await query<{ n: number }>(`select count(*)::int n from "AttendanceRecord" where "employeeId"='e2e-karyawan' and status='Sakit'`))[0].n, { timeout: 20000 }).toBe(1);
  const log = await query<{ n: number }>(`select count(*)::int n from "AuditLog" where action='attendance.correct' and "entityId"='e2e-karyawan'`);
  expect(log[0].n).toBeGreaterThan(0);
  await query(`delete from "AuditLog" where action='attendance.correct' and "entityId"='e2e-karyawan'`);
  await query(`delete from "AttendanceRecord" where "employeeId"='e2e-karyawan'`);
});

test("Cetak: slip massal dan slip gaji terakhir terbuka dan berisi nama", async () => {
  await query(`update "Employee" set status='resign', "resignDate"='2026-11-10'::timestamp where id='e2e-karyawan'`);
  await query(`insert into "SalaryComponent"(id,"employeeId",name,amount) values('e2e-ks','e2e-karyawan','Gaji Pokok',3000000)`);
  const p = as.admin;
  let res = await p.goto(`${APP}/print/final-settlement/e2e-karyawan`);
  expect(res!.status()).toBe(200);
  await expect(p.getByText("Slip Gaji Terakhir").first()).toBeVisible();
  await expect(p.getByText("Tes Peminta").first()).toBeVisible();
  res = await p.goto(`${APP}/print/slip-batch?ids=e2e-karyawan&period=2026-10`);
  expect(res!.status()).toBe(200);
  await expect(p.getByText("Tes Peminta").first()).toBeVisible();
  // yang bukan karyawan resign tidak punya slip terakhir
  res = await p.goto(`${APP}/print/final-settlement/tidak-ada`);
  expect(res!.status()).toBe(404);
  // peran tanpa hak tidak boleh membuka slip
  await as.supervisor.goto(`${APP}/print/slip-batch?ids=e2e-karyawan&period=2026-10`);
  await expect(as.supervisor.getByText("Tes Peminta")).toHaveCount(0);
  await query(`delete from "SalaryComponent" where id='e2e-ks'`);
  await query(`update "Employee" set status='aktif', "resignDate"=null where id='e2e-karyawan'`);
});

const PAGES = ["/", "/absensi", "/laporan", "/karyawan", "/cuti", "/rekrutmen", "/penggajian", "/kas", "/gudang", "/mbp", "/mbp/baru", "/klien", "/crm", "/pajak", "/kemenaker", "/audit", "/pengguna"];
test("Tampilan HP (390px): semua menu tidak melebar, dan font termuat", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, storageState: await as.admin.context().storageState() });
  const p = await ctx.newPage();
  const bad: string[] = [];
  for (const path of PAGES) {
    await p.goto(APP + path, { waitUntil: "networkidle" });
    const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (over > 1) bad.push(`${path} melebar ${over}px`);
    if (SHOT) await p.screenshot({ path: `${SHOT}/hp${path.replace(/\//g, "_") || "_root"}.png` });
  }
  // the app font (Plus Jakarta Sans, served from the app itself) is the one in use and really loaded
  const font = await p.evaluate(async () => {
    await document.fonts.ready;
    const first = getComputedStyle(document.body).fontFamily.split(",")[0].replace(/"/g, "").trim();
    return { first, loaded: [...document.fonts].some((f) => f.family.replace(/"/g, "") === first && f.status === "loaded") };
  });
  expect(font.loaded, `font ${font.first} tidak termuat`).toBe(true);
  await ctx.close();
  expect(bad).toEqual([]);
});

test("Tampilan desktop: tangkap layar untuk dicek font dan teks terpotong", async () => {
  test.skip(!SHOT, "hanya jika SHOT_DIR diisi");
  const p = as.admin;
  const clipped: string[] = [];
  for (const path of PAGES) {
    await p.goto(APP + path, { waitUntil: "networkidle" });
    await p.screenshot({ path: `${SHOT}/pc${path.replace(/\//g, "_") || "_root"}.png`, fullPage: false });
    // elemen yang isinya lebih lebar dari kotaknya dan tidak bisa digulir
    const n = await p.evaluate(() => [...document.querySelectorAll<HTMLElement>("h1,h2,h3,.card-title,.lap-fig,.lap-val,.mbpd-kpi-value,.btn,.badge")]
      .filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflowX !== "auto")
      .map((e) => e.className + ":" + (e.textContent ?? "").slice(0, 30)).slice(0, 5));
    if (n.length) clipped.push(`${path}: ${n.join(" | ")}`);
  }
  expect(clipped).toEqual([]);
});
