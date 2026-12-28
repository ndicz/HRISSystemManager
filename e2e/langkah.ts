import { expect, type Browser, type Page, type TestInfo } from "@playwright/test";
import { CLIENT, PASSWORD, USERS, emailOf, query, type Who } from "./data";

export const APP = "/HRIS_APPS";
export const LINK = "https://www.tokopedia.com/toko-tes/genset-silent-5000-watt?extParam=src%3Dsearch";

const WATCH = process.env.LIHAT === "1";

// When someone is watching: bring this person's window to the front and say
// what is happening. The text is drawn by CSS, so it never counts as page text.
export async function show(page: Page, what = "") {
  if (!WATCH) return;
  await page.bringToFront();
  await page.evaluate((t) => { sessionStorage.setItem("tes", t); dispatchEvent(new Event("tes")); }, what);
}

// each person works in their own browser session, like on their own computer
export async function login(browser: Browser, who: Who): Promise<Page> {
  const context = await browser.newContext({ baseURL: "http://localhost:3000", viewport: { width: 1366, height: 800 } });
  // the print pages open the real Print window, which would hold up a visible run
  await context.addInitScript(() => { window.print = () => {}; });
  if (WATCH) {
    await context.addInitScript((name) => {
      addEventListener("DOMContentLoaded", () => {
        const style = document.createElement("style");
        const draw = () => { style.textContent = `html::after { content: "${name}  ${sessionStorage.getItem("tes") ?? ""}"; position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%); z-index: 99999; pointer-events: none; padding: 12px 22px; border-radius: 12px; background: #1d4ed8; color: #fff; font: 600 18px sans-serif; box-shadow: 0 6px 24px rgb(0 0 0 / .35); }`; };
        draw();
        addEventListener("tes", draw);
        document.head.append(style);
      });
    }, `${USERS[who].name.replace("Tes ", "")}:`);
  }
  const page = await context.newPage();
  // confirmations stay up for a moment when someone is watching
  page.on("dialog", async (d) => { if (WATCH) await new Promise((r) => setTimeout(r, 2500)); await d.accept(); });
  await page.goto(`${APP}/login?callbackUrl=/mbp`, { waitUntil: "networkidle" });
  await page.fill("[name=email]", emailOf(who));
  await page.fill("[name=password]", PASSWORD);
  await page.click("button[type=submit]");
  await page.waitForURL((u) => !u.pathname.includes("login"));
  await page.goto(`${APP}/mbp`, { waitUntil: "networkidle" });
  return page;
}

export const photo = async (info: TestInfo, page: Page, name: string) => { await info.attach(name, { body: await page.screenshot({ fullPage: true, caret: "initial" }), contentType: "image/png" }); };

export async function askForItems(page: Page, project: string) {
  await show(page, "mengajukan permintaan barang");
  if (!new URL(page.url()).pathname.endsWith("/mbp")) await page.goto(`${APP}/mbp`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "+ Permintaan barang" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Nama project").fill(project);
  await form.getByLabel("Barang 1", { exact: true }).fill("Genset");
  await form.getByLabel("Satuan 1").fill("Unit");
  // no client yet, so it can't be sent
  await expect(form.getByRole("button", { name: "Ajukan permintaan" })).toBeDisabled();
  await form.locator("#mbp-req-client").fill(CLIENT);
  await form.getByRole("button", { name: CLIENT, exact: true }).click();
  await form.getByRole("button", { name: "+ Tambah barang" }).click();
  await form.getByLabel("Barang 2", { exact: true }).fill("Lampu");
  await form.getByLabel("Satuan 2").fill("Pcs");
  await form.getByLabel("Jumlah 2").fill("200");
  await form.getByRole("button", { name: "Ajukan permintaan" }).click();
  await expect(form).toBeHidden();
  const [req] = await query<{ reqNo: string; trxNo: string; status: string; n: number }>(
    `select "reqNo","trxNo",status,count(*)::int n from "MbpRequest" where "createdById"='e2e-peminta' and "projectTitle"=$1 group by 1,2,3`, [project]);
  expect(req).toMatchObject({ status: "menunggu", n: 2 });
  expect(req.trxNo).toMatch(/^TRX-\d{4}-\d{3,}$/);
  return req;
}

export async function makeMbp(page: Page, trxNo: string, biaya = false) {
  await show(page, "membuat MBP dari request");
  await page.goto(`${APP}/mbp`, { waitUntil: "networkidle" });
  await page.getByLabel("Cari request").fill(trxNo);
  await page.locator(".req-table").getByText("Buat MBP").click();
  await expect(page.locator("#mbp-clientId")).toHaveValue(CLIENT);
  // the innermost box holding both the item's name and its keterangan
  const row = (item: string) => page.locator(".row-list div", { hasText: item, has: page.locator("[name^=note]") }).last();
  const cost = (item: string) => row(item).locator("input[inputmode=numeric]").last();
  await cost("Genset").fill("5000000");
  await cost("Lampu").fill("2000");
  await row("Genset").locator("[name^=note]").fill(LINK);
  if (biaya) {
    await page.getByRole("button", { name: "+ Tambah biaya" }).click();
    await page.getByLabel("Nama biaya 1").fill("Ongkir");
    await page.getByLabel("Jenis biaya 1").selectOption("amount");
    await page.locator(".extra-line input[inputmode=numeric]").fill("150000");
    await page.getByRole("button", { name: "+ Tambah biaya" }).click();
    await page.getByLabel("Nama biaya 2").fill("DLL");
    await page.getByLabel("Persen biaya 2").fill("10");
  }
  await page.getByRole("button", { name: "Buat MBP" }).click();
  await expect(page.getByText("Penanda tangan wajib diisi.")).toBeVisible();
  await page.locator("#mbp-signerName").fill("Tes Direktur");
  await page.getByRole("button", { name: "Buat MBP" }).click();
  await expect(page.locator("h1")).toContainText("WG.WSP");
  const id = new URL(page.url()).pathname.split("/").pop()!;
  const [mbp] = await query<{ mbpNo: string; trxNo: string }>(`select "mbpNo","trxNo" from "Mbp" where id=$1`, [id]);
  expect(mbp.trxNo).toBe(trxNo);
  return { id, ...mbp };
}

export async function openMbp(page: Page, id: string, from: "mbp" | "penawaran") {
  await show(page, from === "mbp" ? "melihat MBP" : "membuka penawaran");
  await page.goto(`${APP}/mbp/${id}?from=${from}`, { waitUntil: "networkidle" });
}
export const editButton = (page: Page) => page.getByRole("link", { name: "Ubah MBP" });
