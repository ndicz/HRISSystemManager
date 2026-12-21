// The office runs several companies; a penawaran goes out under one of them
// (chosen at its first ACC, then fixed). Each has its own letterhead image
// in /public. `address` is printed under the letterhead when known.
export type CompanyKey = "wsp" | "samudra_genuine" | "sarana_wana_samudra";

export const COMPANIES: Record<CompanyKey, { name: string; kop: string; kopMaxHeight?: number; address?: string }> = {
  wsp: {
    name: "PT Wana Samudra Persada",
    kop: "/kop-surat-wsp.jpg",
    address: "Jl. Kawaluyaan Indah XVII No.33, Jatisari, Kec. Buahbatu, Kota Bandung, Jawa Barat 40286",
  },
  samudra_genuine: { name: "Samudra Genuine", kop: "/kop-samudra-genuine.png", kopMaxHeight: 96 },
  sarana_wana_samudra: { name: "Sarana Wana Samudra", kop: "/kop-sarana-wana-samudra.png", kopMaxHeight: 96 },
};

export const COMPANY_KEYS = Object.keys(COMPANIES) as CompanyKey[];
export const companyOf = (key: string | null | undefined) => COMPANIES[(key ?? "wsp") as CompanyKey] ?? COMPANIES.wsp;
