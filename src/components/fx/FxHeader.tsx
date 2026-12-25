"use client";
// Top bar of the FelixAI-style pages: logo and the four places of the app.
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Trang chủ" },
  { href: "/practice", label: "Luyện tập" },
  { href: "/prep", label: "Soạn bài" },
  { href: "/studio", label: "Cô giáo 3D" },
];

export function FxHeader() {
  const path = usePathname();
  return (
    <header className="fx-top">
      <Link href="/" className="fx-logo">
        FelixAI
      </Link>
      <nav aria-label="Chính">
        {LINKS.map((l) => (
          <Link key={l.href} href={l.href} aria-current={path === l.href ? "page" : undefined}>
            {l.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
