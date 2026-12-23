import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import "./felix.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata: Metadata = {
  title: "Giáo viên AI · AI Virtual Teacher",
  description: "An AI instructor that teaches from a textbook and a slide deck, supervised by a human coordinator.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi" className={inter.variable}>
      <body className="font-sans text-slate-200 antialiased">{children}</body>
    </html>
  );
}
