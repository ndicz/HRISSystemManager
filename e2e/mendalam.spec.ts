import ExcelJS from "exceljs";
import { test, expect, type Browser, type Page } from "@playwright/test";
import { MBP_PEOPLE, CLIENT, query, setUp, tearDown, USERS, type Who } from "./data";
import { APP, LINK, askForItems, editButton, login, makeMbp, openMbp } from "./langkah";

// The awkward details: two people at once, forms left open too long, odd
// input, what the downloads and prints really contain, back doors, phones.
const as = {} as Record<Who, Page>;
let browser_: Browser;
test.beforeAll(async ({ browser }) => {
  browser_ = browser;
  await setUp();
  for (const who of MBP_PEOPLE) as[who] = await login(browser, who);
});
test.afterAll(tearDown);

const newMbp = async (project: string, biaya = false) => {
  const { trxNo, reqNo } = await askForItems(as.peminta, project);
  return { ...(await makeMbp(as.adminMbp, trxNo, biaya)), trxNo, reqNo };
};
const openPrices = async (page: Page, id: string) => {
  await openMbp(page, id, "penawaran");
  await page.getByRole("button", { name: /cek harga|Cek & ACC harga/ }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Penawaran atas nama perusahaan").selectOption("wsp");
  return dialog;
};
const acc = async (id: string, genset = "6000000") => {
  const d = await openPrices(as.marketing, id);
  await d.getByLabel("Harga jual Genset").fill(genset);
  await d.getByRole("button", { name: "ACC harga" }).click();
  await expect(as.marketing.getByRole("link", { name: "Cetak penawaran" })).toBeVisible();
};
const count = async (sql: string, args: unknown[]) => (await query<{ n: number }>(`select count(*)::int n from ${sql}`, args))[0].n;

test.describe("Dua orang bersamaan", () => {
  test("Dua Admin MBP membuat MBP dari request yang sama: hanya satu yang jadi", async () => {
    const other = await login(browser_, "adminMbp");
    const { trxNo } = await askForItems(as.peminta, "Dalam: rebutan request");
    const [{ id }] = await query<{ id: string }>(`select id from "MbpRequest" where "trxNo"=$1 limit 1`, [trxNo]);
    for (const p of [as.adminMbp, other]) {
      await p.goto(`${APP}/mbp/baru?request=${id}`, { waitUntil: "networkidle" });
      await p.locator("#mbp-signerName").fill("Tes Direktur");
    }
    await Promise.all([as.adminMbp, other].map((p) => p.getByRole("button", { name: "Buat MBP" }).click()));
    await as.peminta.waitForTimeout(4000);
    expect(await count(`"Mbp" where "trxNo"=$1`, [trxNo])).toBe(1);
    // the one who lost out is told why
    const told = await Promise.all([as.adminMbp, other].map((p) => p.getByText("sudah dipakai di MBP lain").count()));
    expect(told.sort()).toEqual([0, 1]);
    await other.context().close();
  });

  test("Draft MBP yang sama dibuka di dua layar: hanya jadi satu MBP", async () => {
    const other = await login(browser_, "adminMbp");
    const { trxNo } = await askForItems(as.peminta, "Dalam: draft ganda");
    const [{ id }] = await query<{ id: string }>(`select id from "MbpRequest" where "trxNo"=$1 limit 1`, [trxNo]);
    await as.adminMbp.goto(`${APP}/mbp/baru?request=${id}`, { waitUntil: "networkidle" });
    await as.adminMbp.locator("#mbp-signerName").fill("Tes Direktur");
    await as.adminMbp.getByRole("button", { name: "Simpan draft" }).click();
    await expect(as.adminMbp.locator("h1")).toHaveText("Draft MBP");
    await as.adminMbp.waitForLoadState("networkidle");
    await other.goto(as.adminMbp.url(), { waitUntil: "networkidle" });
    await Promise.all([as.adminMbp, other].map((p) => p.getByRole("button", { name: "Buat MBP" }).click()));
    await as.peminta.waitForTimeout(4000);
    const made = await query<{ mbpNo: string; items: number }>(`select "mbpNo",(select count(*)::int from "MbpItem" where "mbpId"=m.id) items from "Mbp" m where "trxNo"=$1`, [trxNo]);
    expect(made).toEqual([{ mbpNo: expect.stringMatching(/^WG\.WSP/), items: 2 }]);
    await other.context().close();
  });

  test("Tiga orang mengajukan permintaan bersamaan: nomornya tidak kembar", async () => {
    const pages = [as.peminta, as.adminMbp, as.admin];
    for (const [i, p] of pages.entries()) {
      await p.goto(`${APP}/mbp`, { waitUntil: "networkidle" });
      await p.getByRole("button", { name: "+ Permintaan barang" }).click();
      const f = p.getByRole("dialog");
      await f.locator("#mbp-req-client").fill(CLIENT);
      await f.getByRole("button", { name: CLIENT, exact: true }).click();
      await f.getByLabel("Nama project").fill("Dalam: serentak");
      await f.getByLabel("Barang 1", { exact: true }).fill(`Barang ${i}`);
      if (i > 0) { await f.locator("#mbp-req-requester").fill(`Pemohon ${i}`); }
    }
    await Promise.all(pages.map((p) => p.getByRole("button", { name: "Ajukan permintaan" }).click()));
    for (const p of pages) await expect(p.getByRole("dialog")).toBeHidden();
    const rows = await query<{ reqNo: string; trxNo: string }>(`select "reqNo","trxNo" from "MbpRequest" where "projectTitle"='Dalam: serentak'`);
    expect(new Set(rows.map((r) => r.reqNo)).size).toBe(3);
    expect(new Set(rows.map((r) => r.trxNo)).size).toBe(3);
  });

  test("Berhasil dan Gagal, invoice dan lunas, diklik di dua layar: tercatat sekali", async () => {
    const { id } = await newMbp("Dalam: klik ganda");
    await acc(id);
    const m2 = await login(browser_, "marketing"), a2 = await login(browser_, "admin");
    await openMbp(m2, id, "penawaran");
    await as.marketing.getByRole("button", { name: "Berhasil" }).click();
    await expect(as.marketing.getByRole("button", { name: "Jadikan invoice" })).toBeVisible();
    // the other screen is out of date and must not undo it
    await m2.getByRole("button", { name: "Gagal" }).click();
    await expect(m2.getByText(/sudah ditandai sebelumnya|sudah berubah/)).toBeVisible();
    expect(await query(`select status from "Mbp" where id=$1`, [id])).toEqual([{ status: "disetujui_klien" }]);

    await openMbp(m2, id, "penawaran");
    await Promise.all([as.marketing, m2].map((p) => p.getByRole("button", { name: "Jadikan invoice" }).click()));
    await as.peminta.waitForTimeout(3000);
    expect(await count(`"InvoiceBj" where "clientId"='e2e-klien' and "jobTitle"=$1`, ["Dalam: klik ganda"])).toBe(1);

    const [{ no }] = await query<{ no: string }>(`select i."invoiceNo" no from "InvoiceBj" i join "Mbp" m on m."invoiceBjId"=i.id where m.id=$1`, [id]);
    for (const p of [as.admin, a2]) await openMbp(p, id, "penawaran");
    await Promise.all([as.admin, a2].map((p) => p.getByRole("button", { name: "Invoice sudah dibayar" }).click()));
    await as.peminta.waitForTimeout(3000);
    expect(await count(`"Transaction" where "desc" like $1`, [`Pembayaran ${no} (%`])).toBe(1);
    await m2.context().close(); await a2.context().close();
  });

  test("Form lama yang ketinggalan tidak menimpa: MBP dan harga", async () => {
    const { id } = await newMbp("Dalam: form lama");
    // Admin MBP leaves the edit form open while the price is being ACC'd
    await editButton(as.adminMbp).click();
    await expect(as.adminMbp.getByRole("button", { name: "Simpan perubahan" })).toBeVisible();
    await as.adminMbp.locator("#mbp-jobTitle").fill("SEHARUSNYA DITOLAK");
    // a second price form, opened before the ACC
    const m2 = await login(browser_, "marketing");
    const late = await openPrices(m2, id);
    await late.getByLabel("Harga jual Genset").fill("1");
    await acc(id);
    await as.adminMbp.getByRole("button", { name: "Simpan perubahan" }).click();
    await expect(as.adminMbp.getByText(/tidak bisa diubah lagi/)).toBeVisible();
    await late.getByRole("button", { name: "ACC harga" }).click();
    await expect(late.getByText(/baru saja diubah orang lain/)).toBeVisible();
    expect(await query(`select m."jobTitle", max(i.price)::int harga from "Mbp" m join "MbpItem" i on i."mbpId"=m.id where m.id=$1 group by 1`, [id]))
      .toEqual([{ jobTitle: "Dalam: form lama", harga: 6_000_000 }]);
    await m2.context().close();
  });
});

test.describe("Isian aneh dan angka ekstrem", () => {
  test("Mark up: koma, minus, kosong, huruf; rugi diberi peringatan", async () => {
    const { id } = await newMbp("Dalam: mark up");
    const d = await openPrices(as.marketing, id);
    const pct = d.getByLabel("Mark up persen Genset"), rp = d.getByLabel("Mark up rupiah Genset"), jual = d.getByLabel("Harga jual Genset");
    for (const [field, typed, want] of [
      [pct, "12,5", "5.625.000"], [pct, "12.5", "5.625.000"], [pct, "0", "5.000.000"], [pct, "-20", "4.000.000"], [pct, "abc", "5.000.000"], [pct, "33,33", "6.666.500"],
      [rp, "250000", "5.250.000"], [rp, "-250000", "4.750.000"], [rp, "", "5.000.000"],
    ] as const) { await field.fill(typed); await expect(jual, `mark up "${typed}"`).toHaveValue(want); }
    await jual.fill("4500000");
    await expect(pct).toHaveValue("-10");
    await expect(d.getByText("penawaran ini rugi")).toBeVisible();
    await expect(d.locator(".sum-laba .total")).toContainText("Rugi");
    await jual.fill("");
    await expect(d.getByText("1 barang belum diberi harga jual")).toBeVisible();
    await d.getByRole("button", { name: "Batal" }).click();
  });

  test("Nilai miliaran: sampai lunas dan tercatat benar di Kas", async () => {
    const { id } = await newMbp("Dalam: miliaran");
    await acc(id, "25000000000"); // well past the old Rp2,1 miliar limit
    await as.marketing.getByRole("button", { name: "Berhasil" }).click();
    await as.marketing.getByRole("button", { name: "Jadikan invoice" }).click();
    await expect(as.marketing.getByText("Invoice dikirim, belum dibayar")).toBeVisible();
    await openMbp(as.admin, id, "penawaran");
    await as.admin.getByRole("button", { name: "Invoice sudah dibayar" }).click();
    await expect(as.admin.getByText("Selesai, invoice lunas")).toBeVisible();
    // Kas gets the full amount: nothing cut off (this MBP has no PPN)
    const [{ no, dasar }] = await query<{ no: string; dasar: number }>(`select i."invoiceNo" no, sum(x.qty*x.price)::float8 dasar
      from "Mbp" m join "InvoiceBj" i on i.id=m."invoiceBjId" join "InvoiceBjItem" x on x."invoiceId"=i.id where m.id=$1 group by 1`, [id]);
    expect(dasar).toBeGreaterThan(25_000_000_000);
    expect(await query(`select amount::float8 amount from "Transaction" where "desc" like $1 order by amount desc`, [`%${no}%`])).toEqual([{ amount: dasar }]);
    // and every page that lists it still opens, with the whole number
    for (const path of ["/kas", "/klien", "/mbp/laporan", "/"]) {
      await as.admin.goto(APP + path);
      await expect(as.admin.locator("main, body").first()).toContainText(/25\.000\.400\.000/);
    }
  });

  test("Nilai di atas batas penyimpanan ditolak saat ACC dengan pesan yang jelas", async () => {
    const { id } = await newMbp("Dalam: terlalu besar");
    const d = await openPrices(as.marketing, id);
    // one price that is too large, then a total that is (200 x 9 triliun)
    for (const [item, price] of [["Genset", "3000000000000000"], ["Lampu", "9000000000000"]]) {
      await d.getByLabel("Harga jual Genset").fill("6000000");
      await d.getByLabel(`Harga jual ${item}`).fill(price);
      await d.getByRole("button", { name: "ACC harga" }).click();
      await expect(d.getByText("Nilainya terlalu besar")).toBeVisible();
    }
    expect(await query(`select "priceAccAt" from "Mbp" where id=$1`, [id])).toEqual([{ priceAccAt: null }]);
    await d.getByRole("button", { name: "Batal" }).click();
  });

  test("Kode HTML dan link berbahaya di nama barang dan keterangan hanya jadi teks", async () => {
    const { id } = await newMbp("Dalam <img src=x onerror=alert(1)>");
    await query(`update "MbpItem" set note='javascript:alert(1) <b>x</b>' where "mbpId"=$1`, [id]);
    await openMbp(as.adminMbp, id, "mbp");
    await expect(as.adminMbp.locator("h1 ~ p, .mbpd-sub").first()).toContainText("<img src=x");
    expect(await as.adminMbp.locator('a[href^="javascript"], img[src="x"]').count()).toBe(0);
    await expect(as.adminMbp.getByText("<b>x</b>").first()).toBeVisible();
  });
});

test("Isi cetakan: MBP, form permintaan, penawaran, invoice", async () => {
  const { id, mbpNo, trxNo, reqNo } = await newMbp("Dalam: cetakan", true);
  await acc(id);
  const read = async (page: Page, path: string) => {
    const p = await page.context().newPage();
    await p.goto(`${APP}/print/${path}`);
    const text = await p.locator("body").innerText();
    await p.close();
    return text;
  };
  const has = (text: string, yes: string[], no: string[]) => {
    for (const x of yes) expect(text.toLowerCase()).toContain(x.toLowerCase()); // some headings are printed in capitals
    for (const x of no) expect(text).not.toContain(x);
  };
  // cost side: capital prices and the Tokopedia link, no selling price
  has(await read(as.adminMbp, `mbp-budget/${id}`), [mbpNo, trxNo, reqNo, CLIENT, "Rp5.000.000", "Rp6.090.000", LINK, "Ongkir", "DLL 10%"], ["Rp6.000.000", "Laba"]);
  // client side: the reverse
  has(await read(as.marketing, `mbp/${id}`), [mbpNo, trxNo, CLIENT, "Rp6.000.000", "Rp7.190.000", "Tes Direktur", "Dalam: cetakan"], ["Rp5.000.000", "tokopedia", "Laba", "odal"]);
  const [{ rid }] = await query<{ rid: string }>(`select id rid from "MbpRequest" where "trxNo"=$1 limit 1`, [trxNo]);
  has(await read(as.peminta, `requisition/${rid}`), [reqNo, trxNo, "Genset", "Lampu", "200", "Tes Peminta"], ["Rp5.000.000", "Rp6.000.000"]);
});

test("Isi download: CSV request, CSV penawaran, Excel laporan sama dengan layar", async () => {
  const { id, mbpNo, trxNo } = await newMbp("Dalam: download", true);
  await acc(id);
  await as.marketing.getByRole("button", { name: "Berhasil" }).click();
  await expect(as.marketing.getByText("Penawaran berhasil", { exact: true })).toBeVisible();
  const line = (csv: string, key: string) => csv.split("\r\n").filter((l) => l.includes(key));
  const reqCsv = await (await as.adminMbp.request.get(`${APP}/mbp/export?type=request`)).text();
  expect(line(reqCsv, trxNo)).toHaveLength(2);
  expect(line(reqCsv, trxNo)[0]).toContain(mbpNo);
  const penCsv = await (await as.admin.request.get(`${APP}/mbp/export?type=penawaran`)).text();
  // modal; sebelum diskon; diskon; setelah diskon; PPN; total; laba
  expect(line(penCsv, mbpNo)[0]).toContain("6090000;7190000;0;7190000;0;7190000;1100000");

  await as.admin.goto(`${APP}/mbp/laporan?klien=${encodeURIComponent(CLIENT)}`);
  const onScreen = Number((await as.admin.locator(".lap-hero-figs .lap-fig").first().innerText()).replace(/[^\d-]/g, ""));
  const res = await as.admin.request.get(APP + (await as.admin.getByRole("link", { name: "Download Excel" }).getAttribute("href"))!.replace(APP, ""));
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await res.body()) as unknown as ExcelJS.Buffer);
  const cells = (sheet: string, first: string) => { let out: unknown[] = []; wb.getWorksheet(sheet)!.eachRow((r) => { if (r.getCell(1).value === first) out = (r.values as unknown[]).slice(1); }); return out; };
  expect(cells("Ringkasan", "Laba")[1]).toBe(onScreen);
  expect(cells("Per klien", "Total")[4]).toBe(onScreen);
  expect(cells("Per penawaran", mbpNo).slice(3, 10)).toEqual(["Berhasil", "Ya", 7_190_000, 0, 7_190_000, 6_090_000, 1_100_000]);
  // someone else can't fetch it by its address
  expect((await as.marketing.request.get(`${APP}/mbp/laporan/download?from=2026-01-01&to=2026-12-31`)).status()).not.toBe(200);
});

test("CSV: request yang dibuat pagi hari tertulis di tanggal yang benar (WIB)", async () => {
  const { trxNo } = await askForItems(as.peminta, "Dalam: tanggal");
  // 06:30 WIB on 15 December is still the 14th in UTC, which is what is stored
  await query(`update "MbpRequest" set "createdAt"='2026-12-14 23:30:00' where "trxNo"=$1`, [trxNo]);
  const csv = await (await as.adminMbp.request.get(`${APP}/mbp/export?type=request&from=2026-12-15&to=2026-12-15`)).text();
  const mine = csv.split("\r\n").filter((l) => l.includes(trxNo));
  expect(mine).toHaveLength(2);
  expect(mine[0].split(";")[0]).toBe("2026-12-15");
});

test("Pintu belakang: buka alamat langsung", async () => {
  const { id } = await newMbp("Dalam: pintu belakang");
  const denied = async (page: Page, path: string) => {
    const res = await page.goto(APP + path);
    expect(page.url().includes("akses-ditolak") || res!.status() === 404, `${path} -> ${page.url()} ${res!.status()}`).toBe(true);
  };
  await denied(as.peminta, `/mbp/${id}`);
  await denied(as.peminta, `/print/mbp-budget/${id}`);
  await denied(as.peminta, `/print/mbp/${id}`);
  await denied(as.adminMbp, `/print/mbp/${id}`);
  await acc(id);
  await openMbp(as.adminMbp, id, "penawaran"); // the other side's address
  // neither in what is shown nor in the data sent along with the page
  expect(await as.adminMbp.content()).not.toMatch(/6\.000\.000|6000000/);
  // a requester never sees someone else's request
  const [{ rid }] = await query<{ rid: string }>(`select id rid from "MbpRequest" where "createdById" not like 'e2e-%' or "createdById" is null limit 1`).then((r) => (r.length ? r : [{ rid: "tidak-ada" }]));
  expect((await as.peminta.goto(`${APP}/print/requisition/${rid}`))!.status()).toBe(404);
  // signed out: everything goes to the login page
  const stranger = await (await browser_.newContext({ baseURL: "http://localhost:3000" })).newPage();
  for (const path of ["/mbp", `/mbp/${id}`, `/print/mbp/${id}`, "/mbp/export?type=request", "/mbp/laporan"]) {
    await stranger.goto(APP + path);
    await expect(stranger, path).toHaveURL(/login/);
  }
  await stranger.context().close();
});

test("Tampilan HP: tidak ada halaman yang melebar", async () => {
  const { id } = await newMbp("Dalam: HP");
  const wide = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const phone = { width: 390, height: 844 };
  for (const p of [as.peminta, as.adminMbp, as.marketing, as.admin]) await p.setViewportSize(phone);
  try {
    for (const [page, path] of [
      [as.peminta, "/mbp"], [as.adminMbp, "/mbp"], [as.adminMbp, "/mbp/baru"], [as.adminMbp, `/mbp/${id}?from=mbp`], [as.adminMbp, `/mbp/${id}?from=mbp&ubah=1`],
      [as.marketing, "/mbp"], [as.marketing, `/mbp/${id}?from=penawaran`], [as.admin, "/mbp/laporan"], [as.admin, "/mbp?tab=penawaran"],
    ] as const) {
      await page.goto(APP + path, { waitUntil: "networkidle" });
      expect.soft(await wide(page), path).toBeLessThanOrEqual(0);
    }
    const d = await openPrices(as.marketing, id);
    expect(await d.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  } finally {
    for (const p of [as.peminta, as.adminMbp, as.marketing, as.admin]) await p.setViewportSize({ width: 1366, height: 800 });
  }
});
