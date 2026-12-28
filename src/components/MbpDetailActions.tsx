"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { markMbpWon, rejectMbpByClient, convertMbpToInvoice, deleteMbpDraft, setMissingMbpSigner } from "@/app/(app)/mbp/actions";
import { advanceInvoiceBjStatus } from "@/app/(app)/klien/actions";
import { formatRp } from "@/lib/payroll";
import { BASE_PATH } from "@/lib/basePath";
import { SignerInput } from "@/components/SignerInput";
import { MbpPriceDialog } from "@/components/MbpPriceDialog";
import { formatActionError } from "@/lib/errors";
import type { SignerOption } from "@/lib/signers";
import type { MbpRow } from "@/components/MbpTable";
import type { MbpSide } from "@/lib/rbac";
import Link from "next/link";

// All changes to a created MBP / penawaran live on its detail page. They are
// split in two groups: the tools in the header (cek & ACC harga,
// cetak) and the client's outcome in the decision banner (berhasil / gagal,
// then jadikan invoice, then invoice sudah dibayar).

function PrintIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /><path d="M6 14h12v8H6z" />
    </svg>
  );
}

// One print button that follows the document's stage: the MBP until the price
// is ACC'd, then the penawaran, then the invoice once there is one. Admin MBP
// (side "mbp") always prints the MBP — the selling price is Marketing's — and
// someone without access to invoices stays on the penawaran.
export function MbpToolActions({ mbp, side, signers, canPrintInvoice }: { mbp: MbpRow; signers: SignerOption[]; side: MbpSide; canPrintInvoice: boolean }) {
  const print = side === "mbp" || !mbp.priceAccAt
    ? { label: "Cetak MBP", path: `mbp-budget/${mbp.id}` }
    : mbp.invoiceBjId && canPrintInvoice
      ? { label: "Cetak invoice", path: `invoice-bj/${mbp.invoiceBjId}` }
      : { label: "Cetak penawaran", path: `mbp/${mbp.id}` };
  // Same rule as accMbpPrices: the penawaran can be changed (and ACC'd
  // again) until the client said no or it was made an invoice.
  const canEdit = ["draft", "terkirim", "disetujui_klien"].includes(mbp.status) && !mbp.invoiceBjId;
  return (
    <>
      <a className="btn btn-secondary" href={`${BASE_PATH}/print/${print.path}`} target="_blank" rel="noopener noreferrer"><PrintIcon />{print.label}</a>
      {/* no separate Edit — "Cek & ACC harga" is where a created MBP is changed */}
      {canEdit && side !== "mbp" && <MbpPriceDialog mbp={mbp} signers={signers} />}
    </>
  );
}

// For a penawaran ACC'd before the signer was required.
export function MissingSignerForm({ mbpId, signers }: { mbpId: string; signers: SignerOption[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  return (
    <form
      style={{ display: "grid", gap: 8 }}
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        setError("");
        start(async () => {
          try { await setMissingMbpSigner(mbpId, fd); router.refresh(); } catch (err) { setError(formatActionError(err)); }
        });
      }}
    >
      <SignerInput id="missing-signer" options={signers} required />
      <button type="submit" className="btn btn-secondary" disabled={pending}>{pending ? "Menyimpan…" : "Simpan penanda tangan"}</button>
      {error && <span role="alert" style={{ fontSize: 13, color: "var(--color-danger-800)" }}>{error}</span>}
    </form>
  );
}

type Banner = { tone?: "success" | "danger" | "neutral"; title: string; body: string };

export function MbpDecisionBanner({ mbp, invoice, invoiceHref, canPay: mayPay }: { mbp: MbpRow; invoice: { id: string; invoiceNo: string; status: string; total: number } | null; invoiceHref?: string; canPay?: boolean }) {
  const router = useRouter();
  const [wonPending, startWon] = useTransition();
  const [rejPending, startRej] = useTransition();
  const [convPending, startConv] = useTransition();
  const [paidPending, startPaid] = useTransition();
  const [error, setError] = useState("");

  const open = mbp.status === "draft" || mbp.status === "terkirim";
  // a penawaran is only marked berhasil once Marketing ACC'd the prices
  const acc = !!mbp.priceAccAt;
  // invoiceHref is only given to people with access to Klien & Tagihan, who
  // are the ones allowed to confirm a payment (the server action checks too)
  const canPay = !!mayPay && (invoice?.status === "draft" || invoice?.status === "terkirim");
  const canConvert = mbp.status === "disetujui_klien" && !mbp.invoiceBjId;

  function run(action: () => Promise<void>, start: typeof startWon, confirmMsg: string) {
    if (!window.confirm(confirmMsg)) return;
    setError("");
    start(async () => {
      try {
        await action();
        router.refresh();
      } catch (err) {
        setError(formatActionError(err));
      }
    });
  }

  // Jadikan invoice, then open the invoice to print right away (it is what
  // the client pays against). The tab is opened first, inside the click, so
  // the browser does not block it.
  function convert() {
    if (!window.confirm("Jadikan invoice? Invoicenya langsung terbuka untuk dicetak.")) return;
    setError("");
    const tab = window.open("", "_blank");
    startConv(async () => {
      try {
        const id = await convertMbpToInvoice(mbp.id);
        if (tab) tab.location.href = `${BASE_PATH}/print/invoice-bj/${id}`;
        router.refresh();
      } catch (err) {
        tab?.close();
        setError(formatActionError(err));
      }
    });
  }

  // Same steps as in Klien & Tagihan, in one click: an invoice not marked as
  // sent yet is marked sent first. Being paid is what posts it to Kas.
  async function markPaid(inv: { id: string; status: string }) {
    try {
      if (inv.status === "draft") await advanceInvoiceBjStatus(inv.id, "draft");
      await advanceInvoiceBjStatus(inv.id, "terkirim");
    } catch (err) {
      router.refresh(); // the first step may have gone through
      throw err;
    }
  }

  let banner: Banner;
  if (mbp.invoiceBjId && invoice?.status === "lunas") banner = { tone: "success", title: "Selesai, invoice lunas", body: `Pembayaran invoice ${invoice.invoiceNo} sudah dikonfirmasi.` };
  else if (invoice?.status === "dibatalkan") banner = { tone: "neutral", title: "Invoice dibatalkan", body: `Invoice ${invoice.invoiceNo} sudah dibatalkan.` };
  else if (mbp.invoiceBjId) banner = { title: "Invoice dikirim, belum dibayar", body: `Invoice ${invoice?.invoiceNo ?? ""} menunggu pembayaran klien.${canPay ? " Kalau uangnya sudah masuk, konfirmasi di sini." : " Konfirmasi lunas dilakukan oleh Finance."}` };
  else if (canConvert) banner = { tone: "success", title: "Penawaran berhasil", body: "Klien menyetujui penawaran ini. Lanjutkan dengan menjadikannya invoice." };
  else if (mbp.status === "ditolak_klien") banner = { tone: "danger", title: "Penawaran gagal", body: "Klien menolak penawaran ini. Request-nya sudah kembali ke daftar MBP." };
  else if (mbp.status === "dibatalkan") banner = { tone: "neutral", title: "Penawaran dibatalkan", body: "Penawaran ini dibatalkan dan tidak bisa diubah lagi." };
  else if (open && !acc) banner = { title: "Harga belum di-ACC", body: "Cek & ACC harga dulu sebelum penawaran dicetak atau ditandai berhasil." };
  else banner = { title: "Sudah ada jawaban dari klien?", body: "Tandai hasilnya. Klien minta harga lain? Pakai tombol Ubah penawaran di atas. Penawaran yang berhasil bisa langsung dijadikan invoice." };

  return (
    <section className="mbpd-banner" data-tone={banner.tone} aria-label="Hasil dari klien">
      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <div className="mbpd-banner-title">{banner.title}</div>
        <div className="mbpd-banner-body">{banner.body}</div>
        {error && <div style={{ fontSize: 13, color: "var(--color-danger-800)", marginTop: 4 }}>{error}</div>}
      </div>
      <div style={{ display: "flex", gap: "var(--space-2)", flexWrap: "wrap" }}>
        {open && (
          <button type="button" className="btn btn-danger-outline" disabled={rejPending} onClick={() => run(() => rejectMbpByClient(mbp.id), startRej, `Tandai penawaran "${mbp.mbpNo}" gagal? Request-nya kembali ke daftar MBP.`)}>
            {rejPending ? "Memproses…" : "Gagal"}
          </button>
        )}
        {open && (
          <button type="button" className="btn btn-primary" disabled={wonPending || !acc} title={acc ? undefined : "Harga belum di-ACC."} onClick={() => run(() => markMbpWon(mbp.id), startWon, `Tandai penawaran "${mbp.mbpNo}" berhasil?`)}>
            {wonPending ? "Memproses…" : "Berhasil"}
          </button>
        )}
        {mbp.invoiceBjId && invoiceHref && (
          <Link className="btn btn-secondary" href={invoiceHref}>Buka Klien &amp; Tagihan</Link>
        )}
        {canPay && invoice && (
          <button type="button" className="btn btn-primary" disabled={paidPending} onClick={() => run(() => markPaid(invoice), startPaid, `Invoice ${invoice.invoiceNo} sebesar ${formatRp(invoice.total)} sudah dibayar klien? Pembayarannya langsung dicatat di Kas.`)}>
            {paidPending ? "Memproses…" : "Invoice sudah dibayar"}
          </button>
        )}
        {canConvert && (
          <button type="button" className="btn btn-primary" disabled={convPending} onClick={() => convert()}>
            {convPending ? "Memproses…" : "Jadikan invoice"}
          </button>
        )}
      </div>
    </section>
  );
}

// A draft MBP (not numbered yet) is filled in on the page itself (MbpForm);
// here it can be thrown away (its requests go back to the list).
export function MbpDraftActions({ mbp }: { mbp: MbpRow }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
      <button
        type="button"
        className="btn btn-danger-outline"
        disabled={pending}
        onClick={() => {
          if (!window.confirm("Hapus draft MBP ini? Request-nya kembali ke daftar.")) return;
          start(async () => {
            try { await deleteMbpDraft(mbp.id); } catch (err) { window.alert(formatActionError(err)); return; }
            router.push("/mbp");
          });
        }}
      >
        Hapus draft
      </button>
  );
}
