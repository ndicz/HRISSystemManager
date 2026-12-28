// Personal details (KTP, bank, address...) of an employee. Pages that don't need
// them blank them before the data goes to the browser, which can read all of it.
export function withoutPersonal<T extends object>(e: T): T {
  return { ...e, ktpNumber: null, phone: null, bankName: null, bankAccount: null, birthPlace: null, birthDate: null, address: null, education: null, contractNumber: null, gender: null, religion: null };
}
