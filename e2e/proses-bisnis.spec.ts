import { test, expect, type Page } from "@playwright/test";
import { MBP_PEOPLE, CLIENT, query, setUp, tearDown, USERS, type Who } from "./data";
import { APP, askForItems, login, makeMbp, openMbp, photo } from "./langkah";

// The cases around the main flow (alur-mbp.spec.ts). Each one stands alone.
const as = {} as Record<Who, Page>;
test.beforeAll(async ({ browser }) => {
  await setUp();
  for (const who of MBP_PEOPLE) as[who] = await login(browser, who);
});
test.afterAll(tearDown);

const statusOf = async (id: string) => (await query<{ status: string }>(`select status from "Mbp" where id=$1`, [id]))[0].status;
const requestsOf = (trxNo: string) => query<{ status: string; mbpId: string | null }>(`select distinct status,"mbpId" from "MbpRequest" where "trxNo"=$1`, [trxNo]);
const invoiceOf = async (id: string) => (await query<{ id: string; invoiceNo: string; status: string }>(
  `select i.id,i."invoiceNo",i.status from "InvoiceBj" i join "Mbp" m on m."invoiceBjId"=i.id where m.id=$1`, [id]))[0];
const kasOf = async (invoiceNo: string) => (await query<{ masuk: number; keluar: number }>(
  `select coalesce(sum(amount) filter (where type='masuk'),0)::float8 masuk, coalesce(sum(amount) filter (where type='keluar'),0)::float8 keluar from "Transaction" where "desc" like $1`, [`%${invoiceNo}%`]))[0];

async function acc(id: string, fill: (dialog: ReturnType<Page["getByRole"]>) => Promise<void>) {
  const page = as.marketing;
  await openMbp(page, id, "penawaran");
  await page.getByRole("button", { name: "Cek & ACC harga" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Penawaran atas nama perusahaan").selectOption("wsp");
  await fill(dialog);
  await dialog.getByRole("button", { name: "ACC harga" }).click();
  await expect(page.getByRole("link", { name: "Cetak penawaran" })).toBeVisible();
}
async function toInvoice(id: string) {
  await as.marketing.getByRole("button", { name: "Berhasil" }).click();
  await as.marketing.getByRole("button", { name: "Jadikan invoice" }).click();
  await expect(as.marketing.getByText("Invoice dikirim, belum dibayar")).toBeVisible();
  return invoiceOf(id);
}
async function pay(id: string) {
  await openMbp(as.admin, id, "penawaran");
  await as.admin.getByRole("button", { name: "Invoice sudah dibayar" }).click();
  await expect(as.admin.getByText("Selesai, invoice lunas")).toBeVisible();
}
async function printed(path: string, text: string) {
  const page = await as.admin.context().newPage();
  await page.goto(`${APP}/print/${path}`);
  await expect(page.locator("body")).toContainText(text);
  await page.close();
}

test("Request ditolak: peminta melihat alasannya, tidak bisa jadi MBP", async () => {
  const { trxNo } = await askForItems(as.peminta, "Tes ditolak");
  const page = as.adminMbp;
  await page.goto(`${APP}/mbp`, { waitUntil: "networkidle" });
  await page.getByLabel("Cari request").fill(trxNo);
  await page.locator(".req-table").getByRole("button", { name: "Tolak" }).click();
  await page.getByPlaceholder("Alasan penolakan").fill("Stok masih ada di gudang");
  await page.getByRole("button", { name: "Konfirmasi Tolak" }).click();
  await expect.poll(() => requestsOf(trxNo)).toEqual([{ status: "ditolak", mbpId: null }]);

  await as.peminta.goto(`${APP}/mbp`, { waitUntil: "networkidle" });
  const row = as.peminta.locator("tr", { hasText: trxNo });
  await expect(row).toContainText("Ditolak");
  await row.getByRole("button", { name: "Lihat" }).click();
  await expect(as.peminta.getByRole("dialog").getByText("Stok masih ada di gudang")).toBeVisible();
  await as.peminta.keyboard.press("Escape");
});

test("Draft permintaan: disimpan dulu, dilanjutkan, baru diajukan", async () => {
  const page = as.peminta;
  await page.goto(`${APP}/mbp`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "+ Permintaan barang" }).click();
  await page.getByLabel("Nama project").fill("Tes draft");
  await page.getByLabel("Barang 1", { exact: true }).fill("Kabel");
  await page.getByRole("button", { name: "Simpan draft" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  const drafts = () => query(`select status,"trxNo" from "MbpRequest" where "projectTitle"='Tes draft'`);
  expect(await drafts()).toEqual([{ status: "draft", trxNo: null }]);
  // not visible to the MBP side until it's sent
  await as.adminMbp.goto(`${APP}/mbp`, { waitUntil: "networkidle" });
  await expect(as.adminMbp.getByText("Tes draft")).toHaveCount(0);
  await page.getByRole("button", { name: "Lanjutkan" }).click();
  await page.locator("#mbp-req-client").fill(CLIENT);
  await page.getByRole("button", { name: CLIENT, exact: true }).click();
  await page.getByRole("button", { name: "Ajukan permintaan" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  expect(await drafts()).toEqual([{ status: "menunggu", trxNo: expect.stringMatching(/^TRX-/) }]);
});

test("Dua request jadi satu MBP, lewat draft MBP yang bisa dihapus", async () => {
  const one = await askForItems(as.peminta, "Tes gabung A");
  const two = await askForItems(as.peminta, "Tes gabung B");
  const page = as.adminMbp;
  const fill = async () => {
    await page.goto(`${APP}/mbp/baru`, { waitUntil: "networkidle" });
    for (const r of [one, two]) await page.locator("label", { hasText: r.reqNo }).getByRole("checkbox").check();
    await expect(page.locator("#mbp-clientId")).toHaveValue(CLIENT);
    await page.locator("#mbp-signerName").fill("Tes Direktur");
  };
  await fill();
  await page.getByRole("button", { name: "Simpan draft" }).click();
  await expect(page.locator("h1")).toHaveText("Draft MBP");
  expect((await requestsOf(one.trxNo))[0]).toMatchObject({ status: "menunggu", mbpId: expect.any(String) });
  await page.getByRole("button", { name: /Hapus draft/ }).click();
  await expect.poll(() => requestsOf(two.trxNo)).toEqual([{ status: "menunggu", mbpId: null }]);

  await fill();
  await page.getByRole("button", { name: "Buat MBP" }).click();
  await expect(page.locator("h1")).toContainText("WG.WSP");
  const [a] = await requestsOf(one.trxNo), [b] = await requestsOf(two.trxNo);
  expect(a).toEqual({ status: "disetujui", mbpId: expect.any(String) });
  expect(b).toEqual(a);
  expect((await query<{ n: number }>(`select count(*)::int n from "MbpItem" where "mbpId"=$1`, [a.mbpId]))[0].n).toBe(4);
});

test("Harga belum di-ACC: tidak bisa ditandai berhasil atau dicetak penawarannya", async () => {
  const { trxNo } = await askForItems(as.peminta, "Tes belum ACC");
  const { id } = await makeMbp(as.adminMbp, trxNo);
  await openMbp(as.marketing, id, "penawaran");
  await expect(as.marketing.getByRole("button", { name: "Berhasil" })).toBeDisabled();
  await expect(as.marketing.getByRole("link", { name: "Cetak penawaran" })).toHaveCount(0);
  await as.marketing.goto(`${APP}/print/mbp/${id}`);
  await expect(as.marketing.getByText("Rp5.400.000")).toHaveCount(0);
});

test("Ongkir, DLL dan diskon nominal: jumlah sama di penawaran, invoice, Kas; lalu dibatalkan", async ({}, info) => {
  const { trxNo } = await askForItems(as.peminta, "Tes biaya lain");
  const { id } = await makeMbp(as.adminMbp, trxNo, true);
  // modal: 5.400.000 + ongkir 150.000 + DLL 10%
  await expect(as.adminMbp.getByText("Rp6.090.000").first()).toBeVisible();
  await acc(id, async (d) => {
    await d.getByLabel("Mark up persen Genset").fill("20");
    await d.getByLabel("Harga jual Lampu").fill("2500");
    await d.getByLabel("Jenis diskon").selectOption("amount");
    await d.locator(".extra-line", { hasText: "Diskon" }).locator("input[inputmode=numeric]").fill("50000");
    // 6.500.000 + 150.000 + 650.000 - 50.000
    await expect(d.locator(".sum-laba")).toContainText("Rp7.250.000");
    await expect(d.locator(".sum-laba .total")).toContainText("Rp1.160.000");
  });
  const inv = await toInvoice(id);
  await printed(`mbp/${id}`, "Rp7.250.000");
  await printed(`invoice-bj/${inv.id}`, "Rp7.250.000");
  await pay(id);
  expect(await kasOf(inv.invoiceNo)).toEqual({ masuk: 7_250_000, keluar: 0 });

  await as.admin.goto(`${APP}/klien`, { waitUntil: "networkidle" });
  await as.admin.locator("tr", { hasText: inv.invoiceNo }).getByRole("button", { name: "Batalkan" }).click();
  await expect.poll(async () => (await invoiceOf(id)).status).toBe("dibatalkan");
  expect(await kasOf(inv.invoiceNo)).toEqual({ masuk: 7_250_000, keluar: 7_250_000 });

  await openMbp(as.admin, id, "penawaran");
  await expect(as.admin.getByText("Invoice dibatalkan").first()).toBeVisible();
  // a cancelled invoice is neither owed nor profit
  await as.admin.goto(`${APP}/mbp/laporan?klien=${encodeURIComponent(CLIENT)}`);
  await photo(info, as.admin, "laporan setelah invoice dibatalkan");
  const row = as.admin.locator("tr", { hasText: (await query<{ n: string }>(`select "mbpNo" n from "Mbp" where id=$1`, [id]))[0].n });
  await expect(row.first()).not.toContainText("Belum dibayar");
  await expect(row.first()).toContainText("Dibatalkan");
  await expect(as.admin.locator(".lap-hero-figs")).not.toContainText("Rp1.160.000");
});

test("Invoice belum dibayar dihapus: penawaran bisa dijadikan invoice lagi", async () => {
  const { trxNo } = await askForItems(as.peminta, "Tes hapus invoice");
  const { id } = await makeMbp(as.adminMbp, trxNo);
  await acc(id, async (d) => { await d.getByLabel("Mark up persen Genset").fill("10"); });
  const inv = await toInvoice(id);
  await as.admin.goto(`${APP}/klien`, { waitUntil: "networkidle" });
  await as.admin.locator("tr", { hasText: inv.invoiceNo }).getByRole("button", { name: "Hapus" }).click();
  await expect.poll(() => invoiceOf(id)).toBeUndefined();
  await openMbp(as.marketing, id, "penawaran");
  await as.marketing.getByRole("button", { name: "Jadikan invoice" }).click();
  await expect(as.marketing.getByText("Invoice dikirim, belum dibayar")).toBeVisible();
  expect((await query(`select 1 from "InvoiceBj" where "trxNo"=$1`, [trxNo])).length).toBe(1);
});

test("Laporan: hanya penawaran berhasil yang dihitung, termasuk yang rugi", async ({}, info) => {
  const laba = async () => {
    await as.admin.goto(`${APP}/mbp/laporan?klien=${encodeURIComponent(CLIENT)}`);
    const text = await as.admin.locator(".lap-hero-figs .lap-fig").first().innerText();
    return Number(text.replace(/[^\d-]/g, ""));
  };
  const deal = async (project: string, price: string) => {
    const { trxNo } = await askForItems(as.peminta, project);
    const { id } = await makeMbp(as.adminMbp, trxNo);
    await acc(id, async (d) => {
      await d.getByLabel("Harga jual Genset").fill(price);
      await expect(d.getByText("penawaran ini rugi")).toHaveCount(Number(price) < 5_000_000 ? 1 : 0);
    });
    return id;
  };
  const before = await laba();
  await deal("Tes laporan menunggu", "9000000");
  expect(await laba()).toBe(before);
  const lost = await deal("Tes laporan gagal", "9000000");
  await as.marketing.getByRole("button", { name: "Gagal" }).click();
  await expect.poll(() => statusOf(lost)).toBe("ditolak_klien");
  expect(await laba()).toBe(before);
  await deal("Tes laporan untung", "6000000");
  await as.marketing.getByRole("button", { name: "Berhasil" }).click();
  await expect(as.marketing.getByText("Penawaran berhasil", { exact: true })).toBeVisible();
  expect(await laba()).toBe(before + 1_000_000);
  await deal("Tes laporan rugi", "4700000");
  await as.marketing.getByRole("button", { name: "Berhasil" }).click();
  await expect(as.marketing.getByText("Penawaran berhasil", { exact: true })).toBeVisible();
  expect(await laba()).toBe(before + 700_000);
  await photo(info, as.admin, "laporan");
});

test("Penawaran diubah setelah ACC, lalu harga nego: penawaran, invoice, Kas dan laporan ikut harga nego", async ({}, info) => {
  const rp = (n: number) => "Rp" + Math.round(n).toLocaleString("id-ID");
  const { trxNo } = await askForItems(as.peminta, "Tes nego");
  const { id } = await makeMbp(as.adminMbp, trxNo);
  await acc(id, async () => {});
  const m = as.marketing;
  const doc = async () => (await query<{ sub: number; withPpn: boolean; ppn: number; modal: number; nego: number | null; accAt: string }>(
    `select sum(i.qty*i.price)::float8 sub, bool_and(m."withPpn") "withPpn", max(m."ppnPercent")::int ppn, sum(i.qty*i.cost)::float8 modal, max(m."negoPrice")::float8 nego, max(m."priceAccAt")::text "accAt"
     from "Mbp" m join "MbpItem" i on i."mbpId"=m.id where m.id=$1`, [id]))[0];
  const before = await doc();

  // 1. sudah di-ACC tapi masih bisa diubah: harga Genset naik
  const ubah = async () => {
    await openMbp(m, id, "penawaran");
    await m.getByRole("button", { name: "Ubah penawaran" }).click();
    return m.getByRole("dialog");
  };
  let d = await ubah();
  await d.getByText("Ubah harga per barang").click();
  await d.getByLabel("Mark up persen Genset").fill("10");
  await d.getByRole("button", { name: "Simpan & ACC lagi" }).click();
  await expect(m.getByRole("link", { name: "Cetak penawaran" })).toBeVisible();
  await expect.poll(async () => (await doc()).sub).toBeGreaterThan(before.sub);
  const raised = await doc();
  expect(raised.accAt).not.toBe(before.accAt);

  // 2. harga nego lebih tinggi dari harga ditolak
  d = await ubah();
  await d.getByLabel(/Total penawaran baru/).fill(String(raised.sub * 2 + 1));
  await d.getByRole("button", { name: "Simpan & ACC lagi" }).click();
  await expect(d.getByText(/tidak boleh lebih dari/).first()).toBeVisible();
  expect((await doc()).nego).toBeNull();

  // 3. nego: klien setuju total penawaran baru (sudah termasuk PPN), setelah klien bilang Berhasil
  await d.getByRole("button", { name: "Batal" }).click();
  await m.getByRole("button", { name: "Berhasil" }).click();
  await expect(m.getByRole("button", { name: "Jadikan invoice" })).toBeVisible();
  const nego = raised.sub - 100_000; // harga sebelum PPN yang dihitung mundur
  const grand = nego + (raised.withPpn ? Math.round((nego * raised.ppn) / 100) : 0);
  d = await ubah();
  await d.getByLabel(/Total penawaran baru/).fill(String(grand));
  await expect(d.locator(".sum-laba")).toContainText(rp(nego));
  await expect(d.locator(".sum-laba")).toContainText(rp(grand));
  await d.getByRole("button", { name: "Simpan & ACC lagi" }).click();
  await expect.poll(async () => (await doc()).nego).toBe(grand);
  await openMbp(m, id, "penawaran");
  await expect(m.getByText("Harga setelah nego")).toBeVisible();
  await expect(m.getByText(rp(grand)).first()).toBeVisible();
  await photo(info, m, "penawaran setelah nego");
  await printed(`mbp/${id}`, "Harga setelah nego");
  await printed(`mbp/${id}`, rp(grand));

  // 4. invoice mengikuti harga nego; setelah jadi invoice tidak bisa diubah lagi
  await m.getByRole("button", { name: "Jadikan invoice" }).click();
  await expect(m.getByText("Invoice dikirim, belum dibayar")).toBeVisible();
  const inv = await invoiceOf(id);
  await printed(`invoice-bj/${inv.id}`, rp(grand));
  await printed(`invoice-bj/${inv.id}`, "Potongan harga (nego)");
  await openMbp(m, id, "penawaran");
  await expect(m.getByRole("button", { name: "Ubah penawaran" })).toHaveCount(0);
  await pay(id);
  expect(await kasOf(inv.invoiceNo)).toEqual({ masuk: grand, keluar: 0 });

  // 5. laporan: laba dihitung dari harga nego (sebelum PPN) dikurangi modal
  const no = (await query<{ n: string }>(`select "mbpNo" n from "Mbp" where id=$1`, [id]))[0].n;
  await as.admin.goto(`${APP}/mbp/laporan?klien=${encodeURIComponent(CLIENT)}`, { waitUntil: "networkidle" });
  await expect(as.admin.locator("tr", { hasText: no }).first()).toContainText(rp(nego - raised.modal));
});
