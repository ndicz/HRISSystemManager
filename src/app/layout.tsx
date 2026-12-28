import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

// One family for headings and text: clear at small sizes, readable numbers,
// and it is loaded with the app instead of depending on what is installed.
// Bundled with the app (not fetched from Google): the office network can't
// reach fonts.googleapis.com, which left every page on the Arial fallback.
const font = localFont({
  src: "./fonts/plus-jakarta-sans-latin-wght-normal.woff2",
  weight: "200 800",
  variable: "--font-app",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Industri.HR",
  description: "HR & Payroll Outsourcing — PT Wana Samudra Persada",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id" className={font.variable}>
      <body>{children}</body>
    </html>
  );
}
