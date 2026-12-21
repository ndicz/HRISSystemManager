"use client";

// "Download PDF": the browser's print dialog, where "Save as PDF" is the
// destination. The page's print styles leave out the menu and the filters.
export function PrintButton({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <button type="button" className={className} onClick={() => window.print()}>
      {children}
    </button>
  );
}
