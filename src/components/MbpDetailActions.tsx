"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { markMbpWon, rejectMbpByClient, convertMbpToInvoice, deleteMbpDraft } from "@/app/(app)/mbp/actions";
import { CreateMbpDialog } from "@/components/CreateMbpDialog";
import type { ClientOption } from "@/components/ClientCombobox";
import { BASE_PATH } from "@/lib/basePath";
import { MbpPriceDialog } from "@/components/MbpPriceDialog";
import { formatActionError } from "@/lib/errors";
import type { MbpRow } from "@/components/MbpTable";
import type { MbpSide } from "@/lib/rbac";
import Link from "next/link";

// All changes to a created MBP / penawaran live on its detail page. They are
// split in two groups: the tools in the header (cek & ACC / ubah harga,
// cetak) and the client's outcome in the decision banner (berhasil / gagal,
// then jadikan invoice).

function PrintIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /><path d="M6 14h12v8H6z" />
    </svg>
  );
}

// Admin MBP (side "mbp") only prints the MBP; the penawaran tools are
// Marketing's (the server actions enforce the same split).
export function MbpToolActions({ mbp, side }: { mbp: MbpRow; side: MbpSide }) {
  const acc = !!mbp.priceAccAt;
  // Matches updateMbp's own guard server-side — once cancelled or already
  // converted to an invoice, the figures are locked.
  const canEdit = mbp.status !== "dibatalkan" && !mbp.invoiceBjId;
  return (
    <>
      <a className="btn btn-secondary" href={`${BASE_PATH}/print/mbp-budget/${mbp.id}`} target="_blank" rel="noopener noreferrer"><PrintIcon />Cetak MBP</a>
      {side === "mbp" ? null : acc ? (
        <a className="btn btn-secondary" href={`${BASE_PATH}/print/mbp/${mbp.id}`} target="_blank" rel="noopener noreferrer"><PrintIcon />Cetak penawaran</a>
      ) : (
        <button type="button" className="btn btn-secondary" disabled title="Harga belum di-ACC — klik &quot;Cek & ACC harga&quot; dulu."><PrintIcon />Cetak penawaran</button>
      )}
      {/* no separate Edit — "Cek & ACC harga" is where a created MBP is changed */}
      {canEdit && side !== "mbp" && <MbpPriceDialog mbp={mbp} />}
    </>
  );
}

type Banner = { tone?: "success" | "danger" | "neutral"; title: string; body: string };

export function MbpDecisionBanner({ mbp, invoice, invoiceHref }: { mbp: MbpRow; invoice: { invoiceNo: string; status: string } | null; invoiceHref?: string }) {
  const router = useRouter();
  const [wonPending, startWon] = useTransition();
  const [rejPending, startRej] = useTransition();
  const [convPending, startConv] = useTransition();
  const [error, setError] = useState("");

  const open = mbp.status === "draft" || mbp.status === "terkirim";
  // a penawaran is only marked berhasil once Marketing ACC'd the prices
  const acc = !!mbp.priceAccAt;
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

  let banner: Banner;
  if (mbp.invoiceBjId && invoice?.status === "lunas") banner = { tone: "success", title: "Selesai, invoice lunas", body: `Pembayaran invoice ${invoice.invoiceNo} sudah dikonfirmasi.` };
  else if (mbp.invoiceBjId) banner = { title: "Invoice dikirim, belum dibayar", body: `Invoice ${invoice?.invoiceNo ?? ""} menunggu pembayaran klien. Konfirmasi lunas dilakukan di Klien & Tagihan.` };
  else if (canConvert) banner = { tone: "success", title: "Penawaran berhasil", body: "Klien menyetujui penawaran ini. Lanjutkan dengan menjadikannya invoice." };
  else if (mbp.status === "ditolak_klien") banner = { tone: "danger", title: "Penawaran gagal", body: "Klien menolak penawaran ini. Request-nya sudah kembali ke daftar MBP." };
  else if (mbp.status === "dibatalkan") banner = { tone: "neutral", title: "Penawaran dibatalkan", body: "Penawaran ini dibatalkan dan tidak bisa diubah lagi." };
  else if (open && !acc) banner = { title: "Harga belum di-ACC", body: "Cek & ACC harga dulu sebelum penawaran dicetak atau ditandai berhasil." };
  else banner = { title: "Sudah ada jawaban dari klien?", body: "Tandai hasilnya. Penawaran yang berhasil bisa langsung dijadikan invoice." };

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
        {canConvert && (
          <button type="button" className="btn btn-primary" disabled={convPending} onClick={() => run(() => convertMbpToInvoice(mbp.id), startConv, "Jadikan invoice?")}>
            {convPending ? "Memproses…" : "Jadikan invoice"}
          </button>
        )}
      </div>
    </section>
  );
}

// A draft MBP (not numbered yet): continue it, or throw it away (its
// requests go back to the list).
export function MbpDraftActions({ mbp, clients, siteNames }: { mbp: MbpRow; clients: ClientOption[]; siteNames: string[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <>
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
      <CreateMbpDialog clients={clients} siteNames={siteNames} pendingRequests={[]} draft={mbp} triggerLabel="Lanjutkan draft" />
    </>
  );
}
