"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { PayrollEntry, OvertimeDay } from "@prisma/client";
import { formatRp, computeMonthlyPayroll } from "@/lib/payroll";
import { updateBpjsOverride, updatePayrollAmounts } from "@/app/(app)/penggajian/actions";
import { PayrollEntryPanel } from "@/components/PayrollEntryPanel";
import { AttendanceRecapPanel } from "@/components/AttendanceRecapPanel";
import { PayGajiButton } from "@/components/PayGajiButton";
import { RupiahInput } from "@/components/RupiahInput";
import { BASE_PATH } from "@/lib/basePath";
import { formatActionError } from "@/lib/errors";

type Payroll = ReturnType<typeof computeMonthlyPayroll>;
type Tab = "ringkasan" | "lembur" | "absensi";

// Everything that used to be spread across ~15 columns in the Gaji Bulanan
// table, consolidated into ONE dialog with internal tabs — full breakdown,
// BPJS edit, lembur/potongan overrides, attendance recap, and payment.
// Lembur & Rekap dulu masing-masing dialog TERPISAH yang dibuka dari sini,
// menghasilkan dialog-di-dalam-dialog yang numpuk; sekarang isinya
// ditempel langsung sebagai tab di dialog yang sama.
export function PayrollDetailDialog({
  employeeId,
  employeeName,
  period,
  p,
  entry,
  overtimeDays,
  bpjsKesehatanOverride,
  bpjsKetenagakerjaanOverride,
}: {
  employeeId: string;
  employeeName: string;
  period: string;
  p: Payroll;
  entry: PayrollEntry | null;
  overtimeDays: OvertimeDay[];
  bpjsKesehatanOverride: number | null;
  bpjsKetenagakerjaanOverride: number | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("ringkasan");
  const [bpjsKes, setBpjsKes] = useState(bpjsKesehatanOverride ?? 0);
  const [bpjsTk, setBpjsTk] = useState(bpjsKetenagakerjaanOverride ?? 0);

  // This component (the "Detail" button + its dialog) stays mounted for as
  // long as its table row does, across whatever page navigations happen
  // while it's closed — e.g. going to Karyawan to edit BPJS, then back to
  // Penggajian. useState's initializer only runs once, at first mount, so
  // the states below wouldn't otherwise notice that the props they were
  // seeded from have since moved on to fresher server data (even though
  // router.refresh() elsewhere did fetch it) — the dialog would silently
  // keep showing whatever was current the first time it was ever opened.
  // Re-seeding every field from the latest props right as the dialog opens
  // closes that gap without needing this component to remount.
  function openDialog() {
    setBpjsKes(bpjsKesehatanOverride ?? 0);
    setBpjsTk(bpjsKetenagakerjaanOverride ?? 0);
    setPotonganAbsensi(entry?.potonganAbsensiOverride ?? 0);
    setPenugasanTambahan(entry?.penugasanTambahanOverride ?? 0);
    setKasbon(entry?.kasbonOverride ?? 0);
    setAmountsSaved(false);
    setAmountsError("");
    setOpen(true);
  }

  // Once "Bayar gaji" has been clicked, nothing here should still be
  // editable — the payment already went out for whatever these numbers
  // were at that moment, so changing them afterward would just make the
  // screen lie about what was actually paid.
  const locked = entry?.paid ?? false;

  // Direct inline edits for the amounts that had no override anywhere else
  // (potongan absensi, penugasan tambahan, kasbon, dua BPJS) — 0 doubles as
  // "no override" the same way RupiahInput itself treats a blank field as
  // 0. BPJS used to be its own separate box with its own save button below
  // this table; folded in here so editing any of these is one field + one
  // "Simpan jumlah" click, not two different save actions in two different
  // places for the same table. Gaji pokok itself is deliberately NOT
  // editable here — it's the one number people are least likely to mean to
  // touch, so there's no input for it to be accidentally changed through.
  const [potonganAbsensi, setPotonganAbsensi] = useState(entry?.potonganAbsensiOverride ?? 0);
  const [penugasanTambahan, setPenugasanTambahan] = useState(entry?.penugasanTambahanOverride ?? 0);
  const [kasbon, setKasbon] = useState(entry?.kasbonOverride ?? 0);
  const [amountsPending, setAmountsPending] = useState(false);
  const [amountsError, setAmountsError] = useState("");
  const [amountsSaved, setAmountsSaved] = useState(false);

  function toOverride(v: number): number | null {
    return v > 0 ? v : null;
  }

  async function saveAmounts() {
    setAmountsError("");
    setAmountsPending(true);
    setAmountsSaved(false);
    try {
      await Promise.all([
        updatePayrollAmounts(employeeId, period, {
          gajiPokokOverride: entry?.gajiPokokOverride ?? null,
          potonganAbsensiOverride: toOverride(potonganAbsensi),
          penugasanTambahanOverride: toOverride(penugasanTambahan),
          kasbonOverride: toOverride(kasbon),
        }),
        updateBpjsOverride(employeeId, toOverride(bpjsKes), toOverride(bpjsTk)),
      ]);
      setAmountsSaved(true);
      router.refresh();
    } catch (err) {
      setAmountsError(formatActionError(err));
    } finally {
      setAmountsPending(false);
    }
  }

  function close() {
    setOpen(false);
    setTab("ringkasan");
  }

  type Row = { key: string; label: string; amount: number; editable?: { value: number; onChange: (v: number) => void } };

  const potonganAbsensiEdit = locked ? undefined : { value: potonganAbsensi, onChange: (v: number) => { setPotonganAbsensi(v); setAmountsSaved(false); } };
  const penugasanTambahanEdit = locked ? undefined : { value: penugasanTambahan, onChange: (v: number) => { setPenugasanTambahan(v); setAmountsSaved(false); } };
  const kasbonEdit = locked ? undefined : { value: kasbon, onChange: (v: number) => { setKasbon(v); setAmountsSaved(false); } };
  const bpjsKesEdit = locked ? undefined : { value: bpjsKes, onChange: (v: number) => { setBpjsKes(v); setAmountsSaved(false); } };
  const bpjsTkEdit = locked ? undefined : { value: bpjsTk, onChange: (v: number) => { setBpjsTk(v); setAmountsSaved(false); } };

  const rows: Row[] = p.usesFlatRate
    ? [
        { key: "gajiPokok", label: "Gaji pokok", amount: p.gajiPokok },
        { key: "izin", label: "Potongan izin", amount: -p.potonganIzin },
        { key: "alfa", label: "Potongan alfa", amount: -p.potonganAlpha },
        { key: "terlambat", label: "Potongan terlambat", amount: -p.potonganTerlambat },
        { key: "lemburReguler", label: "Lembur reguler", amount: p.lemburReguler },
        { key: "lemburMerah", label: "Lembur merah", amount: p.lemburMerah },
        ...(p.lembur - p.lemburReguler - p.lemburMerah !== 0 ? [{ key: "lemburManual", label: "Lembur (penyesuaian manual)", amount: p.lembur - p.lemburReguler - p.lemburMerah }] : []),
        { key: "allowance", label: "Bonus", amount: p.allowance },
      ]
    : [
        { key: "gajiPokok", label: "Gaji pokok", amount: p.gajiPokok },
        { key: "potonganAbsensi", label: "Potongan absensi", amount: -p.potonganAbsensi, editable: potonganAbsensiEdit },
        // Manual izin/alfa/terlambat from "Lembur & Potongan" — shown only
        // when set, since without a flat rate there's no automatic figure.
        ...(p.potonganIzin ? [{ key: "izin", label: "Potongan izin (manual)", amount: -p.potonganIzin }] : []),
        ...(p.potonganAlpha ? [{ key: "alfa", label: "Potongan alfa (manual)", amount: -p.potonganAlpha }] : []),
        ...(p.potonganTerlambat ? [{ key: "terlambat", label: "Potongan terlambat (manual)", amount: -p.potonganTerlambat }] : []),
        { key: "lembur", label: "Lembur", amount: p.lembur },
        { key: "allowance", label: "Bonus", amount: p.allowance },
      ];
  if (p.potonganMasaKerja > 0) rows.push({ key: "masaKerja", label: "Potongan masa kerja (masuk/keluar di tengah periode)", amount: -p.potonganMasaKerja });
  rows.push(
    { key: "penugasan", label: "Penugasan tambahan", amount: p.penugasanTambahan, editable: penugasanTambahanEdit },
    { key: "bpjsKes", label: "Potongan BPJS Kesehatan", amount: -p.bpjsKesehatan, editable: bpjsKesEdit },
    { key: "bpjsTk", label: "Potongan BPJS Ketenagakerjaan", amount: -p.bpjsKetenagakerjaan, editable: bpjsTkEdit },
    { key: "kasbon", label: "Potongan kasbon", amount: -p.kasbonBulanIni, editable: kasbonEdit },
  );

  return (
    <>
      <button type="button" className="btn btn-ghost" onClick={openDialog}>
        Detail
      </button>
      {open && (
        <div className="dialog-backdrop" onClick={close}>
          <div className="dialog" style={{ maxWidth: 760, width: "94vw" }} onClick={(e) => e.stopPropagation()}>
            <div className="dialog-title">Detail Gaji &mdash; {employeeName}</div>

            <div className="seg" role="radiogroup" style={{ width: "fit-content", marginBottom: "var(--space-4)" }}>
              <label className="seg-opt"><input type="radio" checked={tab === "ringkasan"} onChange={() => setTab("ringkasan")} /> Ringkasan</label>
              <label className="seg-opt"><input type="radio" checked={tab === "lembur"} onChange={() => setTab("lembur")} /> Lembur &amp; Potongan</label>
              <label className="seg-opt"><input type="radio" checked={tab === "absensi"} onChange={() => setTab("absensi")} /> Rekap Absensi</label>
            </div>

            <div className="dialog-body" style={{ maxHeight: "62vh", overflowY: "auto" }}>
              {tab === "ringkasan" && (
                <>
                  <p style={{ fontSize: 12, opacity: 0.6, marginTop: 0, marginBottom: "var(--space-2)" }}>
                    {locked
                      ? "Gaji ini sudah dibayar — komponennya tidak bisa diubah lagi."
                      : "Kolom yang bisa diedit: kosongkan = pakai jumlah otomatis (ditampilkan sebagai placeholder). Gaji pokok tidak bisa diubah di sini."}
                  </p>
                  <table className="table table-nested" style={{ marginBottom: "var(--space-2)" }}>
                    <thead><tr><th>Komponen</th><th>Jumlah</th></tr></thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.key}>
                          <td>{r.label}</td>
                          <td style={r.editable ? { background: "color-mix(in srgb, var(--color-accent) 7%, transparent)" } : undefined}>
                            {r.editable ? (
                              <RupiahInput
                                name={r.key}
                                defaultValue={r.editable.value}
                                placeholder={formatRp(Math.abs(r.amount))}
                                onValueChange={r.editable.onChange}
                                style={{ maxWidth: 180, minHeight: 30, fontSize: 13, borderColor: "color-mix(in srgb, var(--color-accent) 45%, var(--color-divider))" }}
                              />
                            ) : formatRp(r.amount)}
                          </td>
                        </tr>
                      ))}
                      <tr style={{ fontWeight: 700 }}><td>Total diterima</td><td>{formatRp(p.total)}</td></tr>
                    </tbody>
                  </table>
                  {!locked && (
                    <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: "var(--space-2)", marginBottom: "var(--space-4)" }}>
                      {amountsError && <span style={{ fontSize: 12, color: "var(--color-danger)" }}>{amountsError}</span>}
                      {amountsSaved && !amountsPending && <span style={{ fontSize: 12, color: "var(--color-accent)" }}>Tersimpan.</span>}
                      <button type="button" className="btn btn-secondary" disabled={amountsPending} onClick={saveAmounts}>
                        {amountsPending ? "Menyimpan…" : "Simpan jumlah"}
                      </button>
                    </div>
                  )}
                </>
              )}

              {tab === "lembur" && (
                <PayrollEntryPanel employeeId={employeeId} period={period} entry={entry} overtimeDays={overtimeDays} locked={locked} />
              )}

              {tab === "absensi" && (
                <AttendanceRecapPanel employeeId={employeeId} employeeName={employeeName} mode="payroll" initialPeriod={period} />
              )}
            </div>

            <div className="dialog-actions">
              {entry?.paid ? (
                <span className="tag tag-accent" style={{ marginRight: "auto" }}>✓ Sudah dibayar</span>
              ) : (
                <PayGajiButton employeeIds={[employeeId]} period={period} totalAmount={p.total} label="Bayar gaji" variant="primary" />
              )}
              {entry?.paid ? (
                <a href={`${BASE_PATH}/print/slip/${employeeId}?period=${period}`} target="_blank" rel="noopener noreferrer" className="btn btn-secondary">
                  Cetak slip
                </a>
              ) : (
                <button type="button" className="btn btn-secondary" disabled title="Bayar gaji dulu sebelum cetak slip">
                  Cetak slip
                </button>
              )}
              <button type="button" className="btn btn-secondary" onClick={close}>
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
