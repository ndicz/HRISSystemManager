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

// All changes to a created MBP / penawaran live on its detail page:
// cek & ACC harga, print, berhasil / gagal, jadikan invoice.
export function MbpDetailActions({ mbp, onChanged }: { mbp: MbpRow; onChanged?: () => void }) {
  const router = useRouter();
  const [advPending, startAdv] = useTransition();
  const [rejPending, startRej] = useTransition();
  const [convPending, startConv] = useTransition();
  const [error, setError] = useState("");

  // Penawaran steps kept short: print it, then mark it berhasil or gagal;
  // a successful one can then (optionally) become an invoice.
  const open = mbp.status === "draft" || mbp.status === "terkirim";
  // a penawaran is only printed / marked berhasil once Marketing ACC'd the prices
  const acc = !!mbp.priceAccAt;
  const canConvert = mbp.status === "disetujui_klien" && !mbp.invoiceBjId;
  // Matches updateMbp's own guard server-side — once cancelled or already
  // converted to an invoice, the figures are locked.
  const canEdit = mbp.status !== "dibatalkan" && !mbp.invoiceBjId;

  function run(action: () => Promise<void>, start: typeof startAdv, confirmMsg?: string) {
    if (confirmMsg && !window.confirm(confirmMsg)) return;
    setError("");
    start(async () => {
      try {
        await action();
        if (onChanged) onChanged(); else router.refresh();
      } catch (err) {
        setError(formatActionError(err));
      }
    });
  }

  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: "var(--space-2)", flexWrap: "wrap" }}>
      {/* no separate Edit — "Cek & ACC harga" is where a created MBP is changed */}
      {canEdit && <MbpPriceDialog mbp={mbp} onSuccess={onChanged} />}
      <a className="btn btn-ghost" href={`${BASE_PATH}/print/mbp-budget/${mbp.id}`} target="_blank" rel="noopener noreferrer">Cetak MBP</a>
      {acc ? (
        <a className="btn btn-ghost" href={`${BASE_PATH}/print/mbp/${mbp.id}`} target="_blank" rel="noopener noreferrer">Cetak penawaran</a>
      ) : (
        <button type="button" className="btn btn-ghost" disabled title="Harga belum di-ACC — klik &quot;Cek & ACC harga&quot; dulu.">Cetak penawaran</button>
      )}
      {open && (
        <button type="button" className="btn btn-ghost" disabled={advPending || !acc} title={acc ? undefined : "Harga belum di-ACC."} onClick={() => run(() => markMbpWon(mbp.id), startAdv, `Tandai penawaran "${mbp.mbpNo}" berhasil?`)}>
          Berhasil
        </button>
      )}
      {open && (
        <button type="button" className="btn btn-ghost" disabled={rejPending} onClick={() => run(() => rejectMbpByClient(mbp.id), startRej, `Tandai penawaran "${mbp.mbpNo}" gagal? Request-nya kembali ke daftar MBP.`)}>
          Gagal
        </button>
      )}
      {canConvert && (
        <button type="button" className="btn btn-primary" disabled={convPending} onClick={() => run(() => convertMbpToInvoice(mbp.id), startConv, "Jadikan invoice?")}>
          {convPending ? "Memproses…" : "Jadikan invoice"}
        </button>
      )}
      {mbp.invoiceBjId && <span className="tag tag-accent">Sudah jadi invoice</span>}
      {error && <span style={{ fontSize: 12, color: "var(--color-danger)" }}>{error}</span>}
    </span>
  );
}

// A draft MBP (not numbered yet): continue it, or throw it away (its
// requests go back to the list).
export function MbpDraftActions({ mbp, clients, siteNames }: { mbp: MbpRow; clients: ClientOption[]; siteNames: string[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: "var(--space-2)", flexWrap: "wrap" }}>
      <CreateMbpDialog clients={clients} siteNames={siteNames} pendingRequests={[]} draft={mbp} triggerLabel="Lanjutkan draft" />
      <button
        type="button"
        className="btn btn-ghost"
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
    </span>
  );
}
