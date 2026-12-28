"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { Employee, Position, Site } from "@prisma/client";
import type { Account, CashAccount, Transaction } from "@/lib/rupiah";
import { expiringContracts, formatRp, isLeaveStatus } from "@/lib/payroll";
import { monthKey, saldoKasSampai } from "@/lib/finance";

type Emp = Employee & { site: Site; position: Position };
type Tx = Transaction & { account: Account };

function monthOptions() {
  const names = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
  const year = new Date().getFullYear();
  return names.map((n, i) => ({ value: year + "-" + String(i + 1).padStart(2, "0"), label: n + " " + year }));
}

export function DashboardTabs({
  employees,
  sites,
  cashAccounts,
  transactions,
  attention,
  showFinance,
}: {
  employees: Emp[];
  sites: Site[];
  cashAccounts: CashAccount[];
  transactions: Tx[];
  attention: { href: string; text: string }[];
  showFinance: boolean;
}) {
  const [period, setPeriod] = useState(() => monthKey(new Date()));

  const totalKaryawan = employees.length;
  const totalSites = sites.length;
  const hadirCount = employees.filter((e) => e.attStatus === "Hadir").length;
  const kehadiranPct = totalKaryawan > 0 ? ((hadirCount / totalKaryawan) * 100).toFixed(1) : "0.0";

  // Transaksi Kas COA Gaji Karyawan (kode 5001) yang dicatat bayarGaji, deteksi
  // periodenya dari prefix desc "Gaji <period> —" (lihat penggajian/actions.ts).
  const gajiDibayarTx = useMemo(
    () => transactions.filter((t) => t.account.code === "5001" && t.desc.startsWith(`Gaji ${period} —`)),
    [transactions, period],
  );
  const totalGajiDibayar = gajiDibayarTx.reduce((s, t) => s + t.amount, 0);

  const openingTotal = cashAccounts.reduce((s, c) => s + c.opening, 0);
  const saldoAkhir = saldoKasSampai(openingTotal, transactions, period);

  const periodTx = useMemo(() => transactions.filter((t) => monthKey(t.date) === period), [transactions, period]);
  const sumMasuk = periodTx.filter((t) => t.type === "masuk" && !t.isTransfer).reduce((s, t) => s + t.amount, 0);
  const sumKeluar = periodTx.filter((t) => t.type === "keluar" && !t.isTransfer).reduce((s, t) => s + t.amount, 0);
  const maxArus = Math.max(sumMasuk, sumKeluar, 1);

  const siteStats = sites.map((s) => {
    const emps = employees.filter((e) => e.siteId === s.id);
    const hadir = emps.filter((e) => e.attStatus === "Hadir").length;
    const izin = emps.filter((e) => isLeaveStatus(e.attStatus)).length;
    const alpha = emps.filter((e) => e.attStatus === "Alpha").length;
    return { site: s, total: emps.length, hadir, izin, alpha, pct: emps.length > 0 ? Math.max(2, Math.round((hadir / emps.length) * 100)) : 2 };
  });

  const recentTx = transactions.slice(0, 5);
  const expiring = useMemo(() => expiringContracts(employees, 30), [employees]);

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "var(--space-4)" }}>
        <div className="field" style={{ maxWidth: 220, marginBottom: 0 }}>
          <label htmlFor="dash-period">Periode</label>
          <select className="input" id="dash-period" value={period} onChange={(e) => setPeriod(e.target.value)}>
            {monthOptions().map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
        </div>
      </div>

      <div className="grid-cols" style={{ display: "grid", gridTemplateColumns: showFinance ? "repeat(4,1fr)" : "repeat(2,1fr)", gap: "var(--space-4)", marginBottom: "var(--space-6)" }}>
        <div className="card">
          <div className="card-kicker">Total karyawan</div>
          <div className="card-title">{totalKaryawan}</div>
          <p className="card-body">Aktif di {totalSites} tempat kerja</p>
        </div>
        <div className="card">
          <div className="card-kicker">Kehadiran hari ini</div>
          <div className="card-title">{kehadiranPct}%</div>
          <p className="card-body">{hadirCount} hadir dari {totalKaryawan}</p>
        </div>
        {showFinance && <div className="card">
          <div className="card-kicker">Total gaji sudah dibayar</div>
          <div className="card-title" style={{ fontSize: 22 }}>{formatRp(totalGajiDibayar)}</div>
          <p className="card-body">{gajiDibayarTx.length} karyawan dibayar periode ini</p>
        </div>}
        {showFinance && <div className="card">
          <div className="card-kicker">Saldo kas (s.d. akhir periode)</div>
          <div className="card-title" style={{ fontSize: 22 }}>{formatRp(saldoAkhir)}</div>
          <p className="card-body">{periodTx.length} transaksi periode ini</p>
        </div>}
      </div>

      <div className="grid-cols" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "var(--space-4)", marginBottom: "var(--space-4)" }}>
        {showFinance && <div className="card">
          <div className="card-kicker" style={{ marginBottom: "var(--space-3)" }}>Arus Kas &mdash; {monthOptions().find((p) => p.value === period)?.label}</div>
          <div style={{ display: "grid", gap: 14 }}>
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 4 }}><span>Dana masuk</span><span className="text-muted">{formatRp(sumMasuk)}</span></div>
              <div style={{ height: 12, background: "var(--color-surface)", borderRadius: 6, overflow: "hidden" }}>
                <div style={{ height: "100%", borderRadius: 6, background: "var(--color-accent)", width: Math.max(2, Math.round((sumMasuk / maxArus) * 100)) + "%" }} />
              </div>
            </div>
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 4 }}><span>Dana keluar</span><span className="text-muted">{formatRp(sumKeluar)}</span></div>
              <div style={{ height: 12, background: "var(--color-surface)", borderRadius: 6, overflow: "hidden" }}>
                <div style={{ height: "100%", borderRadius: 6, background: "var(--color-neutral-800)", width: Math.max(2, Math.round((sumKeluar / maxArus) * 100)) + "%" }} />
              </div>
            </div>
          </div>
        </div>}
        <div className="card">
          <div className="card-kicker" style={{ marginBottom: "var(--space-3)" }}>Kehadiran per tempat kerja</div>
          <div style={{ display: "grid", gap: 12 }}>
            {siteStats.length === 0 ? (
              <p style={{ fontSize: 13, opacity: 0.6 }}>Belum ada tempat kerja.</p>
            ) : (
              siteStats.map((row) => (
                <div key={row.site.id}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 4, gap: 8 }}><span>{row.site.name}</span><span className="text-muted" style={{ whiteSpace: "nowrap" }}>{row.hadir}/{row.total} hadir</span></div>
                  <div style={{ height: 10, background: "var(--color-surface)", borderRadius: 5, overflow: "hidden" }}>
                    <div style={{ height: "100%", borderRadius: 5, background: "var(--color-accent)", width: row.pct + "%" }} />
                  </div>
                  {(row.izin > 0 || row.alpha > 0) && (
                    <div className="text-muted" style={{ fontSize: 11, marginTop: 3 }}>
                      {[row.izin > 0 && `${row.izin} izin/sakit/cuti`, row.alpha > 0 && `${row.alpha} alpha`].filter(Boolean).join(" · ")}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="grid-cols" style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr", gap: "var(--space-4)" }}>
        <div className="card">
          <div className="card-kicker" style={{ marginBottom: "var(--space-3)" }}>Perlu perhatian</div>
          {attention.length === 0 ? (
            <p style={{ fontSize: 13, opacity: 0.6, margin: 0 }}>Tidak ada yang menunggu. Semua beres.</p>
          ) : (
            <div style={{ display: "grid", gap: "var(--space-2)" }}>
              {attention.map((a) => (
                <Link key={a.href} href={a.href} className="attention-item">
                  <span>{a.text}</span>
                  <span aria-hidden>→</span>
                </Link>
              ))}
            </div>
          )}
        </div>
        {showFinance && <div className="card">
          <div className="card-kicker" style={{ marginBottom: "var(--space-3)" }}>Transaksi kas terbaru</div>
          {recentTx.length === 0 ? (
            <p style={{ fontSize: 13, opacity: 0.6 }}>Belum ada transaksi tercatat.</p>
          ) : (
            <div style={{ display: "grid", gap: "var(--space-3)" }}>
              {recentTx.map((t) => (
                <div key={t.id} style={{ display: "flex", justifyContent: "space-between", gap: "var(--space-2)", borderBottom: "1px solid var(--color-divider)", paddingBottom: "var(--space-2)" }}>
                  <div>
                    <div style={{ fontSize: 14 }}>{t.desc}</div>
                    <div style={{ fontSize: 12, opacity: 0.55 }}>{t.date.toLocaleDateString("id-ID")} &middot; {t.account.name}</div>
                  </div>
                  <div style={{ fontSize: 14, whiteSpace: "nowrap" }} className={t.type === "masuk" ? "text-accent" : ""}>
                    {t.type === "masuk" ? "+" : "-"}{formatRp(t.amount)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>}
      </div>

      <div className="card" style={{ marginTop: "var(--space-4)" }}>
        <div className="card-kicker" style={{ marginBottom: "var(--space-3)" }}>Kontrak akan berakhir (30 hari)</div>
        {expiring.length === 0 ? (
          <p style={{ fontSize: 13, opacity: 0.6 }}>Belum ada kontrak yang akan berakhir dalam 30 hari.</p>
        ) : (
          <div style={{ display: "grid", gap: "var(--space-3)" }}>
            {expiring.map((e) => (
              <div key={e.id} style={{ display: "flex", justifyContent: "space-between", gap: "var(--space-2)", borderBottom: "1px solid var(--color-divider)", paddingBottom: "var(--space-2)" }}>
                <div>
                  <div style={{ fontSize: 14 }}>{e.name}</div>
                  <div style={{ fontSize: 12, opacity: 0.55 }}>{e.siteName} &middot; berakhir {e.contractEnd.toLocaleDateString("id-ID")}</div>
                </div>
                <span className={e.daysRemaining <= 7 ? "tag tag-accent" : "tag tag-outline"}>
                  {e.daysRemaining < 0 ? `Lewat ${Math.abs(e.daysRemaining)} hari` : e.daysRemaining === 0 ? "Hari ini" : `${e.daysRemaining} hari lagi`}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
