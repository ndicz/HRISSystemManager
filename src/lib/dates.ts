// Dates as they are in Indonesia (WIB). The server may run on UTC, where it is
// still yesterday until 07:00 WIB, so nothing here depends on its own clock zone.
const WIB_MS = 7 * 3_600_000;

// "2026-12-21"
export const ymdWib = (d: Date) => new Date(d.getTime() + WIB_MS).toISOString().slice(0, 10);

// year and month for document numbers: { yyyy: "2026", mm: "12" }
export function monthWib(d: Date) {
  const [yyyy, mm] = ymdWib(d).split("-");
  return { yyyy, mm };
}

// "21/12/2026", or as described by `opts`
export const dateWib = (d: Date, opts: Intl.DateTimeFormatOptions = {}) => d.toLocaleDateString("id-ID", { ...opts, timeZone: "Asia/Jakarta" });
