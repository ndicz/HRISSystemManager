import type { Assignment, AttendanceRecord, Employee, OvertimeDay, PayrollEntry, PayrollRate, SalaryComponent, Site } from "@prisma/client";
import { monthKey } from "@/lib/finance";
import { ymdWib } from "@/lib/dates";

export function formatRp(n: number) {
  const r = Math.round(n);
  return (r < 0 ? "-Rp" : "Rp") + Math.abs(r).toLocaleString("id-ID");
}

// An override of exactly 0 rupiah is, in practice, always leftover data
// (an old bulk import, or someone once saving a blank field) rather than a
// real "deduct nothing" decision — BPJS isn't optional, so nobody actually
// means to zero it out on purpose. RupiahInput itself already treats 0 the
// same as unset everywhere it's used (shows blank, not "0"), so there is no
// way to even tell 0 and "no override" apart in the UI — meaning a stray 0
// here is invisible and permanently outranks site/posisi/formula through
// plain `??`, which only skips null/undefined. Routing every BPJS override
// through this first keeps the resolution chain consistent with what the
// UI already shows.
function orAuto(v: number | null | undefined): number | null {
  return v ? v : null;
}

export function baseSalary(components: SalaryComponent[]): number {
  return components.reduce((sum, c) => sum + c.amount, 0);
}

// A kasbon (salary advance) can be repaid over several months instead of
// deducted in full at once — kasbonCicilan is how many months to spread it
// across (1 = the whole balance comes out immediately, the old behavior).
// How much of a payroll period (21st–20th) someone was actually employed:
// from the later of the period start and their hire date, to the earlier of
// the period end and their last day. 1 = the whole period.
export function activeFraction(period: string, hireDate: Date, lastDay: Date | null): number {
  const [y, m] = period.split("-").map(Number);
  const day = (d: Date) => Date.UTC(...(ymdWib(d).split("-").map(Number) as [number, number, number]).map((v, i) => (i === 1 ? v - 1 : v)) as [number, number, number]) / 86400000;
  const start = Date.UTC(y, m - 2, PAYROLL_CUTOFF_DAY) / 86400000;
  const end = Date.UTC(y, m - 1, PAYROLL_CUTOFF_DAY - 1) / 86400000;
  const from = Math.max(start, day(hireDate));
  const to = Math.min(end, lastDay ? day(lastDay) : end);
  return Math.min(1, Math.max(0, to - from + 1) / (end - start + 1));
}

export function kasbonPerBulan(kasbon: number, kasbonCicilan: number): number {
  return kasbonCicilan > 1 ? Math.ceil(kasbon / kasbonCicilan) : kasbon;
}

export function computePayroll(
  emp: Pick<
    Employee,
    "workDays" | "presentDays" | "leaveDays" | "overtimeHours" | "kasbon" | "kasbonCicilan"
    | "bpjsKesehatanOverride" | "bpjsKetenagakerjaanOverride"
  >,
  components: SalaryComponent[],
) {
  const base = baseSalary(components);
  const paidDays = emp.presentDays + emp.leaveDays;
  const effective = emp.workDays > 0 ? Math.round((base * paidDays) / emp.workDays) : base;
  const potonganAbsensi = base - effective;
  const lemburRate = Math.round(base / 173 * 1.5);
  const lembur = emp.overtimeHours * lemburRate;
  // BPJS is only deducted when an amount has actually been set (here, or on
  // the tempat kerja / posisi in computeMonthlyPayrollLive). Not every
  // employee is enrolled through payroll, so a formula figure deducted by
  // default took money the company never paid to BPJS.
  const bpjsKesehatan = orAuto(emp.bpjsKesehatanOverride) ?? 0;
  const bpjsKetenagakerjaan = orAuto(emp.bpjsKetenagakerjaanOverride) ?? 0;
  const bpjs = bpjsKesehatan + bpjsKetenagakerjaan;
  const kasbonBulanIni = kasbonPerBulan(emp.kasbon, emp.kasbonCicilan);
  const potongan = potonganAbsensi + bpjs + kasbonBulanIni;
  const total = base - potongan + lembur;
  return { gajiPokok: base, potonganAbsensi, bpjs, bpjsKesehatan, bpjsKetenagakerjaan, kasbonBulanIni, lembur, potongan, total };
}

// Tallies a specific month's presentDays/leaveDays/workDays straight from
// day-level AttendanceRecord rows (which carry real dates), instead of the
// Employee's live aggregate columns — those only ever reflect whichever
// month currently has the most imported records, so they can't answer
// "what did October look like" once November's import has landed.

// "Izin", "Sakit", and "Cuti" are all paid/no-deduction days — same
// treatment in the payroll math, just recorded under their own label so a
// day's actual reason shows correctly in the attendance table rather than
// everything getting flattened into a generic "Izin". Shared here so
// absensi/actions.ts and attendanceReport.ts can't drift out of sync with
// what payroll actually treats as a paid leave day.
export function isLeaveStatus(status: string): boolean {
  return status === "Izin" || status === "Sakit" || status === "Cuti";
}

export function monthlyAttendanceTally(records: Pick<AttendanceRecord, "date" | "status" | "lateMin">[], period: string) {
  const monthRecords = records.filter((r) => monthKey(r.date) === period);
  const presentDays = monthRecords.filter((r) => r.status === "Hadir").length;
  const leaveDays = monthRecords.filter((r) => isLeaveStatus(r.status)).length;
  const alphaDays = monthRecords.filter((r) => r.status === "Alpha").length;
  const lateCount = monthRecords.filter((r) => r.lateMin > 0).length;
  return { presentDays, leaveDays, alphaDays, lateCount, workDays: presentDays + leaveDays + alphaDays };
}

// Default for a period picker: the latest month that actually has
// attendance data (up to the current month), instead of today's calendar
// month, which is usually still empty right after an import.
export function bestAttendanceMonth(records: Pick<AttendanceRecord, "date">[]): string | null {
  if (records.length === 0) return null;
  // The most recent month that has data, not the one with the most rows —
  // that kept landing on whichever month had the biggest import. Months
  // after the current one (mistyped future dates) are ignored.
  const now = monthKey(new Date());
  let best: string | null = null;
  for (const r of records) {
    const key = monthKey(r.date);
    if (key <= now && (best === null || key > best)) best = key;
  }
  return best;
}

// Payroll runs on a 21st–20th cycle, not the calendar month — set by
// request once the client's actual attendance cutoff moved to the 20th.
// This is deliberately scoped to payroll only: Kas/laporan keuangan and
// the general Absensi page keep using plain calendar months (monthKey)
// throughout this file and elsewhere, since those still close on the 1st.
const PAYROLL_CUTOFF_DAY = 21;

// The period label a date falls into — day 21 of a month through day 20
// of the next rolls into *that* next month's label (e.g. Aug 21–Sep 20 is
// period "Y-09"), mirroring how the client already talks about "periode
// September" for that same span.
export function payrollPeriodKey(d: Date): string {
  const [y, m, day] = ymdWib(d).split("-").map(Number); // Indonesian date, on any server
  const shifted = new Date(Date.UTC(y, m - 1 + (day >= PAYROLL_CUTOFF_DAY ? 1 : 0), 1));
  return shifted.getUTCFullYear() + "-" + String(shifted.getUTCMonth() + 1).padStart(2, "0");
}

// Inverse of payrollPeriodKey: the actual [start, end] calendar dates a
// period label covers. JS Date normalizes an out-of-range month index
// (e.g. month -1 for a January period's December start) into the correct
// adjacent year on its own.
export function payrollPeriodRange(period: string): { start: Date; end: Date } {
  const [y, m] = period.split("-").map(Number); // m is 1-indexed
  const start = new Date(y, m - 2, PAYROLL_CUTOFF_DAY, 0, 0, 0, 0);
  const end = new Date(y, m - 1, PAYROLL_CUTOFF_DAY - 1, 23, 59, 59, 999);
  return { start, end };
}

const PAYROLL_MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

// "21 Agu – 20 Sep 2026" — used anywhere a payroll period used to just show
// "September 2026" (period picker, slip gaji).
export function payrollPeriodLabel(period: string): string {
  const { start, end } = payrollPeriodRange(period);
  const startLabel = `${start.getDate()} ${PAYROLL_MONTH_ABBR[start.getMonth()]}`;
  const endLabel = `${end.getDate()} ${PAYROLL_MONTH_ABBR[end.getMonth()]} ${end.getFullYear()}`;
  return `${startLabel} – ${endLabel}`;
}

// A period picker's option list — rolling window relative to today instead
// of a year hardcoded into the option values, so the picker keeps working
// (and keeps offering the current period) without a code change every
// January. monthsBack/monthsForward count calendar months from now, not
// payroll periods, which is all that matters for how wide the window is.
export function payrollPeriodOptions(monthsBack = 12, monthsForward = 3): { value: string; label: string }[] {
  const now = new Date();
  const options = [];
  for (let i = -monthsBack; i <= monthsForward; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
    const value = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
    options.push({ value, label: payrollPeriodLabel(value) });
  }
  return options;
}

// Same shape as monthlyAttendanceTally, but scoped to the payroll period's
// actual 21–20 date range instead of a calendar month.
export function payrollAttendanceTally(records: Pick<AttendanceRecord, "date" | "status" | "lateMin">[], period: string) {
  const { start, end } = payrollPeriodRange(period);
  const periodRecords = records.filter((r) => r.date >= start && r.date <= end);
  const presentDays = periodRecords.filter((r) => r.status === "Hadir").length;
  const leaveDays = periodRecords.filter((r) => isLeaveStatus(r.status)).length;
  // Only plain "Izin" is billed at izinRate in flat-rate mode — Sakit and
  // Cuti sit in leaveDays (paid days) but never carry a per-day deduction.
  const izinDays = periodRecords.filter((r) => r.status === "Izin").length;
  const alphaDays = periodRecords.filter((r) => r.status === "Alpha").length;
  const lateCount = periodRecords.filter((r) => r.lateMin > 0).length;
  return { presentDays, leaveDays, izinDays, alphaDays, lateCount, workDays: presentDays + leaveDays + alphaDays };
}

// Same idea as bestAttendanceMonth, grouped by payroll period instead of
// calendar month — used to default the Penggajian period picker.
export function bestPayrollPeriod(records: Pick<AttendanceRecord, "date">[]): string | null {
  if (records.length === 0) return null;
  // The most recent month that has data, not the one with the most rows —
  // that kept landing on whichever month had the biggest import. Months
  // after the current one (mistyped future dates) are ignored.
  const now = payrollPeriodKey(new Date());
  let best: string | null = null;
  for (const r of records) {
    const key = payrollPeriodKey(r.date);
    if (key <= now && (best === null || key > best)) best = key;
  }
  return best;
}

// A lateness deduction table row: minMinutes–maxMinutes (maxMinutes null =
// no upper bound) maps to a flat Rp amount for that one late occurrence.
// scope narrows who it applies to; ties are broken most-specific-wins.
export type LatenessBracketLike = {
  scope: string; // "global" | "site" | "position" | "employee"
  siteId: string | null;
  positionId: string | null;
  employeeId: string | null;
  minMinutes: number;
  maxMinutes: number | null;
  amount: number;
};

// Employee-specific brackets win outright over position, which wins over
// site, which wins over the global default — never merged across scopes,
// so exactly one table applies to any given employee. Within that table,
// the first bracket whose range contains lateMin is used.
export function resolveLatenessAmount(
  brackets: LatenessBracketLike[],
  lateMin: number,
  ctx: { employeeId: string; positionId: string; siteId: string },
): number {
  if (lateMin <= 0) return 0;
  const byEmployee = brackets.filter((b) => b.scope === "employee" && b.employeeId === ctx.employeeId);
  const byPosition = brackets.filter((b) => b.scope === "position" && b.positionId === ctx.positionId);
  const bySite = brackets.filter((b) => b.scope === "site" && b.siteId === ctx.siteId);
  const byGlobal = brackets.filter((b) => b.scope === "global");
  const scoped = byEmployee.length > 0 ? byEmployee : byPosition.length > 0 ? byPosition : bySite.length > 0 ? bySite : byGlobal;
  const match = scoped.find((b) => lateMin >= b.minMinutes && (b.maxMinutes === null || lateMin <= b.maxMinutes));
  return match?.amount ?? 0;
}

// computePayroll scoped to one specific month's actual attendance, rather
// than the employee's live/current aggregate — overtimeHours and kasbon
// aren't tracked per month in this schema, so those still come from the
// employee's current values.
//
// When opts.rate is provided (a PayrollRate has been configured for the
// period), Izin/Alpha/Terlambat deductions and overtime/allowance are
// computed from flat per-occurrence rates instead of computePayroll's
// proportional-to-salary math — matching how the client's real payroll
// spreadsheet works. Without a configured rate, behavior is unchanged.
function computeMonthlyPayrollLive(
  emp: Pick<Employee, "id" | "positionId" | "siteId" | "hireDate" | "resignDate" | "overtimeHours" | "kasbon" | "kasbonCicilan" | "bpjsKesehatanOverride" | "bpjsKetenagakerjaanOverride">,
  components: SalaryComponent[],
  records: Pick<AttendanceRecord, "date" | "status" | "lateMin">[],
  period: string,
  opts?: {
    rate?: PayrollRate | null;
    entry?: PayrollEntry | null;
    overtimeDays?: Pick<OvertimeDay, "type">[];
    assignments?: Pick<Assignment, "cost">[];
    latenessBrackets?: LatenessBracketLike[];
    site?: { bpjsKesehatanOverride: number | null; bpjsKetenagakerjaanOverride: number | null };
    position?: { bpjsKesehatanOverride: number | null; bpjsKetenagakerjaanOverride: number | null };
  },
) {
  const tally = payrollAttendanceTally(records, period);
  const base = computePayroll(
    {
      ...tally,
      overtimeHours: emp.overtimeHours,
      kasbon: emp.kasbon,
      kasbonCicilan: emp.kasbonCicilan,
      bpjsKesehatanOverride: emp.bpjsKesehatanOverride,
      bpjsKetenagakerjaanOverride: emp.bpjsKetenagakerjaanOverride,
    },
    components,
  );
  // Tempat kerja and posisi can each fix BPJS for everyone under them at
  // once — but a personal override (already folded into base.bpjs* above)
  // always wins over both, and tempat kerja wins over posisi (a site-wide
  // arrangement is the more specific, real-world reason BPJS would differ,
  // vs. posisi being more of a fallback grouping).
  if (opts?.site || opts?.position) {
    base.bpjsKesehatan = orAuto(emp.bpjsKesehatanOverride) ?? orAuto(opts?.site?.bpjsKesehatanOverride) ?? orAuto(opts?.position?.bpjsKesehatanOverride) ?? base.bpjsKesehatan;
    base.bpjsKetenagakerjaan = orAuto(emp.bpjsKetenagakerjaanOverride) ?? orAuto(opts?.site?.bpjsKetenagakerjaanOverride) ?? orAuto(opts?.position?.bpjsKetenagakerjaanOverride) ?? base.bpjsKetenagakerjaan;
    base.bpjs = base.bpjsKesehatan + base.bpjsKetenagakerjaan;
  }
  const entry = opts?.entry;

  // Completed Penugasan Tambahan for this period — earned pay on top of
  // the regular run, independent of whether a flat PayrollRate is set. A
  // manual override replaces the assignments-sum figure entirely, same
  // swap-before-total semantics as the other override fields below.
  const autoPenugasanTambahan = (opts?.assignments ?? []).reduce((s, a) => s + a.cost, 0);
  const penugasanTambahan = entry?.penugasanTambahanOverride ?? autoPenugasanTambahan;

  // Gaji pokok and kasbon deduction both default to the formula-derived
  // figure but can be corrected by hand — same override pattern as
  // lembur/potongan below. These only replace the number shown/paid; they
  // don't cascade into other computed lines (e.g. an overridden gaji pokok
  // doesn't retroactively change potongan absensi), keeping each override
  // a simple, predictable substitution.
  const gajiPokok = entry?.gajiPokokOverride ?? base.gajiPokok;
  // never more than what is still owed
  const kasbonBulanIni = Math.min(entry?.kasbonOverride ?? base.kasbonBulanIni, emp.kasbon);
  // joined or left in the middle of the period: only the days employed are paid
  const potonganMasaKerja = Math.round(gajiPokok * (1 - activeFraction(period, emp.hireDate, emp.resignDate)));

  // Counted from the specific dates HR recorded (via "tanggal lembur"), not
  // a manually typed total — the dates are the source of truth either way,
  // with or without a PayrollRate configured for the period.
  const overtimeDays = opts?.overtimeDays ?? [];
  const lemburRegulerCount = overtimeDays.filter((d) => d.type === "reguler").length;
  const lemburMerahCount = overtimeDays.filter((d) => d.type === "merah").length;

  if (!opts?.rate) {
    // No flat PayrollRate for this period — lembur used to silently come
    // from Employee.overtimeHours (a stale field completely disconnected
    // from OvertimeDay, so entering overtime dates had zero effect on the
    // total). Now it's derived from those same recorded dates instead,
    // priced at this employee's own proportional hourly rate (8h/day,
    // tanggal merah at 2x — the standard holiday-overtime premium) so it
    // always reflects what was actually entered. A manual override (rates
    // genuinely differ per person) replaces this figure entirely.
    const lemburRatePerJam = Math.round(base.gajiPokok / 173 * 1.5);
    const autoLembur = lemburRegulerCount * 8 * lemburRatePerJam + lemburMerahCount * 8 * lemburRatePerJam * 2;
    const lembur = entry?.lemburOverride ?? autoLembur;
    const potonganAbsensi = entry?.potonganAbsensiOverride ?? base.potonganAbsensi;
    // Without a flat rate there is no per-occurrence "otomatis" figure for
    // izin/alfa/terlambat, but HR can still type one in "Lembur & Potongan"
    // — those used to be saved and then silently left out of the total.
    // They're deducted on top of the proportional potongan absensi.
    const potonganIzin = entry?.potonganIzinOverride ?? 0;
    const potonganAlpha = entry?.potonganAlphaOverride ?? 0;
    const potonganTerlambat = entry?.potonganTerlambatOverride ?? 0;
    const potongan = potonganAbsensi + potonganIzin + potonganAlpha + potonganTerlambat + base.bpjs + kasbonBulanIni + potonganMasaKerja;
    // Bonus (PayrollEntry.allowance) folds into the monthly total the same
    // way here as in the flat-rate branch below — previously hardcoded to
    // 0, so a bonus entered for an employee/period without a configured
    // PayrollRate silently never actually paid out.
    const allowance = entry?.allowance ?? 0;
    const total = gajiPokok - potongan + lembur + allowance + penugasanTambahan;
    return {
      ...base,
      gajiPokok, potonganAbsensi, kasbonBulanIni, potongan, potonganMasaKerja,
      lembur, allowance, total,
      potonganIzin, potonganAlpha, potonganTerlambat,
      lemburReguler: 0, lemburMerah: 0, penugasanTambahan,
      usesFlatRate: false as const,
    };
  }

  const { rate } = opts;
  // A per-employee-per-period override (set via the "Lembur & Allowance"
  // dialog) replaces the attendance×rate calculation entirely for that one
  // category, for cases HR needs to correct by hand.
  const potonganIzin = entry?.potonganIzinOverride ?? tally.izinDays * rate.izinRate;
  const potonganAlpha = entry?.potonganAlphaOverride ?? tally.alphaDays * rate.alphaRate;
  // A configured bracket table (minutes late -> Rp) takes over from the
  // flat per-occurrence terlambatRate entirely once any bracket exists
  // anywhere — resolveLatenessAmount itself picks the most specific table
  // (this employee, then their jabatan, then their tempat kerja, then the
  // global default) and prices each late day by its actual lateMin instead
  // of a single flat number per occurrence.
  const { start: periodStart, end: periodEnd } = payrollPeriodRange(period);
  const lateRecordsInPeriod = records.filter((r) => r.date >= periodStart && r.date <= periodEnd && r.lateMin > 0);
  const brackets = opts?.latenessBrackets ?? [];
  const potonganTerlambatAuto = brackets.length > 0
    ? lateRecordsInPeriod.reduce((sum, r) => sum + resolveLatenessAmount(brackets, r.lateMin, { employeeId: emp.id, positionId: emp.positionId, siteId: emp.siteId }), 0)
    : tally.lateCount * rate.terlambatRate;
  const potonganTerlambat = entry?.potonganTerlambatOverride ?? potonganTerlambatAuto;
  const lemburReguler = lemburRegulerCount * rate.lemburRegulerRate;
  const lemburMerah = lemburMerahCount * rate.lemburMerahRate;
  const allowance = entry?.allowance ?? 0;
  // Rates genuinely differ per person in practice — a manual override (Rp)
  // replaces the reguler+merah×rate figure entirely when HR sets one.
  const lembur = entry?.lemburOverride ?? (lemburReguler + lemburMerah);
  const potongan = potonganIzin + potonganAlpha + potonganTerlambat + base.bpjs + kasbonBulanIni + potonganMasaKerja;
  const total = gajiPokok - potongan + lembur + allowance + penugasanTambahan;

  return {
    gajiPokok,
    potonganAbsensi: 0,
    potonganIzin, potonganAlpha, potonganTerlambat,
    bpjs: base.bpjs,
    bpjsKesehatan: base.bpjsKesehatan,
    bpjsKetenagakerjaan: base.bpjsKetenagakerjaan,
    kasbonBulanIni, potonganMasaKerja,
    lembur, lemburReguler, lemburMerah, allowance, penugasanTambahan,
    potongan, total,
    usesFlatRate: true as const,
  };
}

// A paid period is frozen: its numbers come from the snapshot bayarGaji
// stored, never from today's data (see PayrollEntry.paidSnapshot). Entries
// paid before snapshots existed fall back to recomputing, as before.
export function computeMonthlyPayroll(...args: Parameters<typeof computeMonthlyPayrollLive>): ReturnType<typeof computeMonthlyPayrollLive> {
  const entry = args[4]?.entry;
  if (entry?.paid && entry.paidSnapshot && typeof entry.paidSnapshot === "object") {
    return entry.paidSnapshot as unknown as ReturnType<typeof computeMonthlyPayrollLive>;
  }
  return computeMonthlyPayrollLive(...args);
}

// Rate resolution: a per-site override for the period wins; otherwise the
// period's default (siteId null) rate; otherwise no rate is configured.
export function resolvePayrollRate(rates: PayrollRate[], period: string, siteId: string): PayrollRate | null {
  return rates.find((r) => r.period === period && r.siteId === siteId)
    ?? rates.find((r) => r.period === period && r.siteId === null)
    ?? null;
}

export function resolvePayrollEntry(entries: PayrollEntry[], period: string): PayrollEntry | null {
  return entries.find((e) => e.period === period) ?? null;
}

export function resolveOvertimeDays(days: OvertimeDay[], period: string): OvertimeDay[] {
  return days.filter((d) => d.period === period);
}

// Only "selesai" (completed) assignments count — same rule Kas already
// follows (completeAssignment only posts a Transaction on completion), so
// a still-"berjalan" assignment shouldn't show up as earned pay yet.
export function resolveAssignments<T extends Pick<Assignment, "cost" | "status" | "period">>(assignments: T[], period: string): T[] {
  return assignments.filter((a) => a.period === period && a.status === "selesai");
}

// Final settlement for a departing employee: prorates pay to the actual
// resignDate within that month (not a full month), and deducts the FULL
// outstanding kasbon (kasbonCicilan: 1 forces kasbonPerBulan to return the
// whole balance) instead of just this month's installment, since there's
// no future paycheck left to keep collecting it from.
export function computeFinalSettlement(
  emp: Pick<Employee, "hireDate" | "overtimeHours" | "kasbon" | "kasbonCicilan" | "bpjsKesehatanOverride" | "bpjsKetenagakerjaanOverride">,
  components: SalaryComponent[],
  records: Pick<AttendanceRecord, "date" | "status" | "lateMin">[],
  resignDate: Date,
) {
  const period = payrollPeriodKey(resignDate);
  const filtered = records.filter((r) => payrollPeriodKey(r.date) === period && r.date <= resignDate);
  const tally = payrollAttendanceTally(filtered, period);
  const result = computePayroll(
    {
      ...tally,
      overtimeHours: emp.overtimeHours,
      kasbon: emp.kasbon,
      kasbonCicilan: 1,
      bpjsKesehatanOverride: emp.bpjsKesehatanOverride,
      bpjsKetenagakerjaanOverride: emp.bpjsKetenagakerjaanOverride,
    },
    components,
  );
  // only the days up to the last day are paid
  const potonganMasaKerja = Math.round(result.gajiPokok * (1 - activeFraction(period, emp.hireDate, resignDate)));
  return { ...result, potonganMasaKerja, potongan: result.potongan + potonganMasaKerja, total: result.total - potonganMasaKerja, period };
}

// Employees whose PKWT contract ends within `days` days from now (or has
// already passed), soonest/most-overdue first — for a dashboard reminder,
// since there's no email/SMS notification infra in this app.
export function expiringContracts(
  employees: (Pick<Employee, "id" | "name" | "contractEnd"> & { site: Pick<Site, "name"> })[],
  days = 30,
  ref: Date = new Date(),
) {
  return employees
    .filter((e): e is typeof e & { contractEnd: Date } => e.contractEnd != null)
    .map((e) => ({
      id: e.id,
      name: e.name,
      siteName: e.site.name,
      contractEnd: e.contractEnd,
      daysRemaining: Math.ceil((e.contractEnd.getTime() - ref.getTime()) / 86400000),
    }))
    .filter((e) => e.daysRemaining <= days)
    .sort((a, b) => a.daysRemaining - b.daysRemaining);
}

export function tenureMonths(hireDate: Date, ref: Date = new Date()): number {
  const [hy, hm, hd] = ymdWib(hireDate).split("-").map(Number);
  const [ry, rm, rd] = ymdWib(ref).split("-").map(Number);
  // a month counts once the day of the month has come round again
  return Math.max(0, (ry - hy) * 12 + (rm - hm) - (rd < hd ? 1 : 0));
}

export function computeThr(
  emp: Pick<Employee, "hireDate" | "thrOverride">,
  components: SalaryComponent[],
) {
  if (emp.thrOverride != null) return { thr: emp.thrOverride, months: tenureMonths(emp.hireDate) };
  const base = baseSalary(components);
  const months = tenureMonths(emp.hireDate);
  const thr = months >= 12 ? base : Math.round((base * months) / 12);
  return { thr, months };
}

// PPh 21 — UU HPP progressive brackets, PTKP TK/0 assumption.
export function pph21Annual(pkp: number): number {
  const brackets: [number, number][] = [
    [60000000, 0.05],
    [190000000, 0.15],
    [250000000, 0.25],
    [4500000000, 0.3],
    [Infinity, 0.35],
  ];
  let tax = 0;
  let remaining = pkp;
  for (const [size, rate] of brackets) {
    if (remaining <= 0) break;
    const taxable = Math.min(remaining, size);
    tax += taxable * rate;
    remaining -= taxable;
  }
  return tax;
}

export function computeTax(gajiPokok: number, lembur: number) {
  const brutoBulan = gajiPokok + lembur;
  const brutoTahun = brutoBulan * 12;
  const biayaJabatan = Math.min(brutoTahun * 0.05, 6000000);
  const ptkp = 54000000;
  const pkp = Math.max(0, brutoTahun - biayaJabatan - ptkp);
  const pph21Bulan = pph21Annual(pkp) / 12;
  return { brutoBulan, pkp, pph21Bulan };
}

export function computeUmr(gajiPokok: number, umr: number) {
  const compliant = gajiPokok >= umr;
  const bpjsTk = gajiPokok * 0.0854;
  return { compliant, bpjsTk };
}

export function computeBpjsKesehatan(gajiPokok: number) {
  const base = Math.min(gajiPokok, 12000000);
  return { perusahaan: Math.round(base * 0.04), karyawan: Math.round(base * 0.01) };
}

// Employee-side BPJS Ketenagakerjaan: JHT 2% + JP 1%, uncapped (same
// simplification level as computeUmr's uncapped 8.54% company-side figure).
export function computeBpjsKetenagakerjaanKaryawan(gajiPokok: number): number {
  return Math.round(gajiPokok * 0.03);
}
