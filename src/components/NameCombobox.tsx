"use client";

import { useEffect, useRef, useState } from "react";
import type { EmployeeOption } from "@/components/EmployeeCombobox";

// One box for a person's name: type any name, or pick an employee from the
// list that opens while typing. What's in the box is the name that's saved.
export function NameCombobox({ employees, id, value, onChange, placeholder = "Ketik nama atau pilih karyawan" }: {
  employees: EmployeeOption[];
  id?: string;
  value: string;
  onChange: (name: string) => void;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  const needle = value.trim().toLowerCase();
  const matches = (needle ? employees.filter((e) => (e.name + " " + e.empCode).toLowerCase().includes(needle)) : employees).slice(0, 50);
  const exact = employees.some((e) => e.name.toLowerCase() === needle);

  return (
    <div ref={rootRef} style={{ position: "relative" }}>
      <input
        className="input" id={id} type="text" autoComplete="off" placeholder={placeholder} value={value}
        role="combobox" aria-expanded={open} aria-autocomplete="list"
        onFocus={() => setOpen(true)} onClick={() => setOpen(true)}
        onChange={(e) => { onChange(e.target.value); setOpen(true); }}
        onKeyDown={(e) => { if (e.key === "Escape" || e.key === "Enter") setOpen(false); }}
      />
      {open && matches.length > 0 && !exact && (
        <div role="listbox" className="name-combo-list">
          {matches.map((e) => (
            <button type="button" role="option" aria-selected={false} key={e.id} onClick={() => { onChange(e.name); setOpen(false); }}>
              {e.name} <span>&middot; {e.empCode}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
