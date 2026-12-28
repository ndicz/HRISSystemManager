import { test, expect } from "@playwright/test";
import { CLIENT, query, setUp, tearDown } from "./data";
import { APP, LINK, askForItems, editButton, login, makeMbp, openMbp, photo, show } from "./langkah";

test.beforeAll(setUp);
test.afterAll(tearDown);

test("Alur penuh: permintaan barang sampai lunas", async ({ browser }, info) => {
  let trxNo = "", id = "";
  const peminta = await login(browser, "peminta");
  const adminMbp = await login(browser, "adminMbp");
  const marketing = await login(browser, "marketing");
  const admin = await login(browser, "admin");

  await test.step("1. Peminta mengajukan permintaan barang (klien wajib)", async () => {
    ({ trxNo } = await askForItems(peminta, "Tes alur penuh"));
    await expect(peminta.getByText(trxNo).first()).toBeVisible();
    await photo(info, peminta, "1 permintaan barang");
  });

  await test.step("2. Admin MBP membuat MBP (penanda tangan wajib, link Tokopedia)", async () => {
    ({ id } = await makeMbp(adminMbp, trxNo));
    await expect(adminMbp.locator(`a[href="${LINK}"]`)).toHaveAttribute("target", "_blank");
    await expect(adminMbp.getByText("Rp5.400.000").first()).toBeVisible();
    await expect(editButton(adminMbp)).toBeVisible();
    await photo(info, adminMbp, "2 MBP dibuat");
  });

  const dialog = marketing.getByRole("dialog");
  await test.step("3. MBP terkunci selama penawaran dibuka", async () => {
    await openMbp(marketing, id, "penawaran");
    await marketing.getByRole("button", { name: "Cek & ACC harga" }).first().click();
    await expect.poll(async () => (await query<{ o: boolean }>(`select "priceOpenAt" is not null o from "Mbp" where id=$1`, [id]))[0].o).toBe(true);
    await openMbp(adminMbp, id, "mbp");
    await expect(editButton(adminMbp)).toHaveCount(0);
    await expect(adminMbp.getByText("Penawarannya sedang dibuka")).toBeVisible();
    // closed without saving: unlocked again
    await dialog.getByRole("button", { name: "Batal" }).click();
    await expect.poll(async () => (await query<{ o: boolean }>(`select "priceOpenAt" is not null o from "Mbp" where id=$1`, [id]))[0].o).toBe(false);
    await openMbp(adminMbp, id, "mbp");
    await expect(editButton(adminMbp)).toBeVisible();
  });

  await test.step("4. Marketing mark up harga, diskon dan PPN, lalu simpan draft", async () => {
    await show(marketing, "mark up harga, isi diskon dan PPN");
    await marketing.getByRole("button", { name: "Cek & ACC harga" }).first().click();
    await dialog.getByLabel("Penawaran atas nama perusahaan").selectOption("wsp");
    await dialog.getByLabel("Mark up persen Genset").fill("20");
    await expect(dialog.getByLabel("Harga jual Genset")).toHaveValue("6.000.000");
    await dialog.getByLabel("Mark up rupiah Lampu").fill("500");
    await expect(dialog.getByLabel("Harga jual Lampu")).toHaveValue("2.500");
    await expect(dialog.getByLabel("Mark up persen Lampu")).toHaveValue("25");
    await dialog.getByLabel("Persen diskon").fill("10");
    await dialog.getByLabel("PPN").check();
    // 6.500.000 - 10% = 5.850.000; + PPN 11% = 6.493.500; laba 5.850.000 - 5.400.000
    await expect(dialog.locator(".sum-laba")).toContainText("Rp6.493.500");
    await expect(dialog.locator(".sum-laba .total")).toContainText("Rp450.000");
    await photo(info, marketing, "4 harga penawaran");
    await dialog.getByRole("button", { name: "Simpan draft" }).click();
    await expect(marketing.getByRole("button", { name: "Lanjutkan cek harga" })).toBeVisible();
    await openMbp(adminMbp, id, "mbp");
    await expect(editButton(adminMbp)).toHaveCount(0);
    await expect(adminMbp.getByText("sudah disimpan sebagai draft")).toBeVisible();
  });

  await test.step("5. ACC harga, setelah itu hanya bisa dilihat", async () => {
    await show(marketing, "ACC harga");
    await marketing.getByRole("button", { name: "Lanjutkan cek harga" }).click();
    await dialog.getByRole("button", { name: "ACC harga" }).click();
    await expect(marketing.getByRole("link", { name: "Cetak penawaran" })).toBeVisible();
    await expect(marketing.getByRole("button", { name: /harga/i })).toHaveCount(0);
    await photo(info, marketing, "5 sudah ACC");
    await openMbp(adminMbp, id, "mbp");
    await expect(editButton(adminMbp)).toHaveCount(0);
    await expect(adminMbp.getByText("Rp6.493.500")).toHaveCount(0); // never shown to Admin MBP
    await photo(info, adminMbp, "5 MBP terkunci");
  });

  await test.step("6. Cetak penawaran", async () => {
    const print = await marketing.context().newPage();
    await print.goto(`${APP}/print/mbp/${id}`);
    for (const text of [trxNo, CLIENT, "Tes Direktur", "Rp6.493.500"]) await expect(print.locator("body")).toContainText(text);
    await expect(print.locator("body")).not.toContainText("tokopedia"); // cost notes stay internal
    await photo(info, print, "6 cetak penawaran");
    await print.close();
  });

  let invoiceId = "", invoiceNo = "";
  await test.step("7. Klien setuju, jadikan invoice", async () => {
    await show(marketing, "klien setuju, jadikan invoice");
    await marketing.getByRole("button", { name: "Berhasil" }).click();
    const popup = marketing.waitForEvent("popup");
    await marketing.getByRole("button", { name: "Jadikan invoice" }).click();
    await expect(marketing.getByText("Invoice dikirim, belum dibayar")).toBeVisible();
    // the invoice opens by itself to be printed, and the header button follows
    const opened = await popup;
    await expect(opened).toHaveURL(/\/print\/invoice-bj\//);
    await expect(opened.locator("body")).toContainText("Invoice Penagihan");
    await opened.close();
    await expect(marketing.getByRole("link", { name: "Cetak invoice" })).toBeVisible();
    await expect(marketing.getByRole("link", { name: "Cetak penawaran" })).toHaveCount(0);
    // Marketing can mark it paid from the MBP page
    await expect(marketing.getByRole("button", { name: "Invoice sudah dibayar" })).toBeVisible();
    const [inv] = await query<{ id: string; invoiceNo: string; trxNo: string; signerName: string }>(
      `select i.id,i."invoiceNo",i."trxNo",i."signerName" from "InvoiceBj" i join "Mbp" m on m."invoiceBjId"=i.id where m.id=$1`, [id]);
    expect(inv).toMatchObject({ trxNo, signerName: "Tes Direktur" });
    invoiceId = inv.id; invoiceNo = inv.invoiceNo;
    // an invoice is a bill, not a payment: nothing in Kas yet
    expect(await query(`select 1 from "Transaction" where "desc" like $1`, [`%${invoiceNo}%`])).toHaveLength(0);
    const print = await admin.context().newPage();
    await print.goto(`${APP}/print/invoice-bj/${invoiceId}`);
    for (const text of [invoiceNo, trxNo, CLIENT, "Rp6.493.500"]) await expect(print.locator("body")).toContainText(text);
    await photo(info, print, "7 cetak invoice");
    await print.close();
  });

  await test.step("8. Admin konfirmasi sudah dibayar, uangnya masuk Kas", async () => {
    await openMbp(admin, id, "penawaran");
    await show(admin, "konfirmasi invoice sudah dibayar");
    await admin.getByRole("button", { name: "Invoice sudah dibayar" }).click();
    await expect(admin.getByText("Selesai, invoice lunas")).toBeVisible();
    const kas = await query<{ type: string; amount: number }>(`select type,amount::int amount from "Transaction" where "desc" like $1 order by amount desc`, [`%${invoiceNo}%`]);
    expect(kas).toEqual([{ type: "masuk", amount: 5_850_000 }, { type: "masuk", amount: 643_500 }]);
    await photo(info, admin, "8 lunas");
  });
});

test("Penawaran gagal: hangus, request bisa dibuat MBP baru", async ({ browser }, info) => {
  const peminta = await login(browser, "peminta");
  const adminMbp = await login(browser, "adminMbp");
  const marketing = await login(browser, "marketing");
  const { trxNo } = await askForItems(peminta, "Tes penawaran gagal");
  const first = await makeMbp(adminMbp, trxNo);

  await openMbp(marketing, first.id, "penawaran");
  await marketing.getByRole("button", { name: "Cek & ACC harga" }).first().click();
  await marketing.getByLabel("Penawaran atas nama perusahaan").selectOption("wsp");
  await marketing.getByRole("dialog").getByRole("button", { name: "ACC harga" }).click();
  await expect(marketing.getByRole("link", { name: "Cetak penawaran" })).toBeVisible();
  await marketing.getByRole("button", { name: "Gagal" }).click();
  await expect(marketing.getByText("Penawaran gagal", { exact: true })).toBeVisible();
  await photo(info, marketing, "penawaran gagal");

  const second = await makeMbp(adminMbp, trxNo); // same Transaction Number
  expect(second.mbpNo).not.toBe(first.mbpNo);
  expect(await query(`select status from "Mbp" where id=$1`, [first.id])).toEqual([{ status: "ditolak_klien" }]);
});

test("Hak akses tiap peran", async ({ browser }) => {
  const adminMbp = await login(browser, "adminMbp");
  for (const path of ["/mbp/laporan", "/klien", "/pengguna", "/kas"]) {
    await adminMbp.goto(APP + path);
    await expect(adminMbp, path).toHaveURL(/akses-ditolak/);
  }
  expect((await adminMbp.request.get(`${APP}/mbp/export?type=request`)).status()).toBe(200);
  expect((await adminMbp.request.get(`${APP}/mbp/export?type=penawaran`)).status()).toBe(403);

  const marketing = await login(browser, "marketing");
  for (const path of ["/mbp/baru", "/mbp/laporan", "/pengguna"]) {
    await marketing.goto(APP + path);
    await expect(marketing, path).toHaveURL(/akses-ditolak/);
  }
  const peminta = await login(browser, "peminta");
  await expect(peminta.getByText("Permintaan Saya")).toBeVisible();
  await peminta.goto(`${APP}/mbp/baru`);
  await expect(peminta).toHaveURL(/akses-ditolak/);

  const admin = await login(browser, "admin");
  await admin.goto(`${APP}/mbp/laporan`);
  await expect(admin).toHaveURL(/laporan/);
});
