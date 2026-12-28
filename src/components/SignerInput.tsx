import type { SignerOption } from "@/lib/signers";

// Penanda tangan: pick an employee from the suggestions or type any name.
export function SignerInput({ id, options, defaultValue, required }: { id: string; options: SignerOption[]; defaultValue?: string | null; required?: boolean }) {
  return (
    <>
      <input className="input" id={id} name="signerName" list={`${id}-list`} autoComplete="off" required={required} defaultValue={defaultValue ?? ""} placeholder="Pilih karyawan atau ketik nama" />
      <datalist id={`${id}-list`}>
        {options.map((o, k) => <option key={k} value={o.name}>{o.position}</option>)}
      </datalist>
    </>
  );
}
