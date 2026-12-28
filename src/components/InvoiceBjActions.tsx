"use client";

import { useState, useTransition } from "react";
import { advanceInvoiceBjStatus, deleteInvoiceBj, cancelInvoiceBj } from "@/app/(app)/klien/actions";
import { formatActionError } from "@/lib/errors";

const LABEL: Record<string, string> = { draft: "Kirim tagihan", terkirim: "Tandai lunas", lunas: "Lunas", dibatalkan: "Dibatalkan" };

export function InvoiceBjActions({ id, status, invoiceNo }: { id: string; status: string; invoiceNo: string }) {
  const [pending, startTransition] = useTransition();
  const [delPending, startDelTransition] = useTransition();
  const [cancelPending, startCancelTransition] = useTransition();
  const [error, setError] = useState("");

  function handleDelete() {
    if (!window.confirm(`Hapus invoice "${invoiceNo}"? Aksi ini tidak bisa dibatalkan.`)) return;
    setError("");
    startDelTransition(async () => {
      try {
        await deleteInvoiceBj(id);
      } catch (err) {
        setError(formatActionError(err));
      }
    });
  }

  function handleCancel() {
    if (!window.confirm(`Batalkan invoice "${invoiceNo}" yang sudah lunas? Kalau pembayarannya tercatat di Kas, transaksi keluar dengan jumlah yang sama akan dibuat otomatis.`)) return;
    setError("");
    startCancelTransition(async () => {
      try {
        await cancelInvoiceBj(id);
      } catch (err) {
        setError(formatActionError(err));
      }
    });
  }

  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: "var(--space-2)" }}>
      <button
        type="button"
        className="btn btn-ghost"
        disabled={status === "lunas" || status === "dibatalkan" || pending}
        onClick={() => { setError(""); startTransition(async () => { try { await advanceInvoiceBjStatus(id, status); } catch (err) { setError(formatActionError(err)); } }); }}
      >
        {LABEL[status]}
      </button>
      {(status === "draft" || status === "terkirim") && (
        <button type="button" className="btn btn-ghost" disabled={delPending} onClick={handleDelete}>
          Hapus
        </button>
      )}
      {status === "lunas" && (
        <button type="button" className="btn btn-ghost" disabled={cancelPending} onClick={handleCancel}>
          Batalkan
        </button>
      )}
      {error && <span style={{ fontSize: 12, color: "var(--color-danger)" }}>{error}</span>}
    </span>
  );
}
