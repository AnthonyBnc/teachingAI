"use client";
// The felixai.vn app frame: a narrow icon rail on the left (logo, the parts of the app), the page
// to its right on a light, lightly speckled background.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Cat, CircleHelp, LayoutGrid, NotebookPen, UserRound } from "lucide-react";

const LINKS = [
  { href: "/", label: "Trang chủ", Icon: LayoutGrid },
  { href: "/prep", label: "Soạn bài", Icon: NotebookPen },
  { href: "/practice", label: "Luyện tập với mèo", Icon: Cat },
  { href: "/studio", label: "Cô giáo 3D", Icon: UserRound },
];

/** bare: the page fills the space beside the rail itself (practice room, full-screen tools). */
export function FxaShell({ children, bare = false }: { children: React.ReactNode; bare?: boolean }) {
  const path = usePathname();
  return (
    <div className="fx fxa min-h-[100dvh]">
      <nav className="fxa-rail" aria-label="Chính">
        <Link href="/" aria-label="FelixAI" className="!h-auto !w-auto !rounded-none hover:!bg-transparent">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/mascot/talk.webp" alt="" className="h-11 w-11 object-contain" />
        </Link>
        <hr />
        {LINKS.map(({ href, label, Icon }, i) => (
          <span key={href} className="contents">
            <Link href={href} aria-label={label} title={label} aria-current={path === href ? "page" : undefined}>
              <Icon className="h-6 w-6" strokeWidth={1.6} />
            </Link>
            {i === 1 && <hr />}
          </span>
        ))}
        <div className="flex-1 max-sm:hidden" />
        <Link href="/" aria-label="Trợ giúp" title="Trợ giúp" className="max-sm:!hidden">
          <CircleHelp className="h-6 w-6" strokeWidth={1.6} />
        </Link>
      </nav>
      <main className={bare ? "fxa-main ml-[94px]" : "fxa-main ml-[94px] px-[clamp(16px,2.6vw,30px)] pb-16 pt-4"}>{children}</main>
    </div>
  );
}

/** The line at the top of a page: where you are on the left, a note on the right. */
export function FxaTop({ children }: { children: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-sm">
      <div className="flex flex-wrap items-center gap-1 font-semibold text-[#60706d]">{children}</div>
      <span className="text-[13px] text-[var(--mut)]">FelixAI · bản chạy trên máy</span>
    </div>
  );
}
