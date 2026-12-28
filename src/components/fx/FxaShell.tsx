"use client";
// The felixai.vn app frame: a sidebar that folds to an icon rail (logo, the app's sections as on
// felixai.vn, the teacher at the bottom), and the page beside it on a light, speckled background.
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, BookOpenCheck, Cat, CircleHelp, ClipboardCheck, FileSearch, LayoutGrid, Library, NotebookPen, PanelLeftClose, PanelLeftOpen, UserRound, Users, type LucideIcon } from "lucide-react";

interface NavItem {
  href: string;
  label: string;
  Icon: LucideIcon;
  /** On felixai.vn only, not in this app yet. */
  soon?: boolean;
}

const NAV: { group?: string; items: NavItem[] }[] = [
  { items: [{ href: "/", label: "Tổng quan", Icon: LayoutGrid }] },
  { group: "Soạn bài", items: [{ href: "/prep", label: "Soạn bài với FelixAI", Icon: NotebookPen }] },
  {
    group: "Học liệu của tôi",
    items: [
      { href: "/library", label: "Kho học liệu", Icon: Library },
      { href: "#", label: "Kho văn bản", Icon: FileSearch, soon: true },
    ],
  },
  {
    group: "Lớp học",
    items: [
      { href: "/?plan=pro", label: "Lên lớp với cô giáo AI", Icon: BookOpenCheck },
      { href: "/practice", label: "Luyện tập với mèo", Icon: Cat },
      { href: "/studio", label: "Cô giáo 3D", Icon: UserRound },
      { href: "#", label: "Quản lý lớp học", Icon: Users, soon: true },
    ],
  },
  { group: "Nhiệm vụ", items: [{ href: "#", label: "Nhiệm vụ của tôi", Icon: ClipboardCheck, soon: true }] },
];

const KEY = "fxa-sidebar-open";

/**
 * bare: the page fills the space beside the sidebar itself (practice room).
 * at: the section to mark, for a page whose address doesn't say (the class app is "/?…").
 */
export function FxaShell({ children, bare = false, at }: { children: React.ReactNode; bare?: boolean; at?: string }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      setOpen(localStorage.getItem(KEY) === "1");
    } catch {}
  }, []);
  const toggle = () => {
    setOpen((o) => {
      try {
        localStorage.setItem(KEY, o ? "0" : "1");
      } catch {}
      return !o;
    });
  };
  const w = open ? "w-[312px]" : "w-[94px]";
  return (
    <div className="fx fxa min-h-[100dvh]">
      <nav className={`fxa-side ${w}`} aria-label="Chính" data-open={open}>
        <div className={`relative flex ${open ? "flex-col items-center px-6 pb-3 pt-5" : "flex-col items-center gap-3 pb-2 pt-3.5"}`}>
          <Link href="/" aria-label="FelixAI" className="grid justify-items-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/mascot/talk.webp" alt="" className={open ? "h-[104px] w-[104px] object-contain" : "h-11 w-11 object-contain"} />
            {open ? <span className="mt-1 text-[22px] font-extrabold text-[var(--tl)]">FelixAI</span> : <span className="-mt-0.5 text-[9px] font-bold text-[var(--tl)]">FelixAI</span>}
          </Link>
          <button onClick={toggle} aria-label={open ? "Thu gọn thanh bên" : "Mở rộng thanh bên"} className={open ? "absolute right-5 top-5 rounded-md p-1 hover:bg-[var(--soft)]" : "rounded-md p-1 hover:bg-[var(--soft)]"}>
            {open ? <PanelLeftClose className="h-6 w-6" strokeWidth={1.6} /> : <PanelLeftOpen className="h-6 w-6" strokeWidth={1.6} />}
          </button>
        </div>
        <div className={`scroll-thin flex-1 overflow-y-auto ${open ? "px-6" : "px-0"}`}>
          {NAV.map((g, gi) => (
            <div key={gi} className={open ? "" : "border-t border-[#ececec] py-2 first:border-t-0"}>
              {open && g.group && <p className="mb-2 mt-5 text-[21px] font-semibold text-[var(--ink)]">{g.group}</p>}
              {open && !g.group && <div className="mb-2 border-t border-[#ececec]" />}
              {g.items.map(({ href, label, Icon, soon }) => {
                const current = at ? href === at : href === "/" ? path === "/" : href !== "#" && !href.includes("?") && path.startsWith(href);
                const cls = open
                  ? `flex h-14 items-center gap-4 rounded-r-lg px-5 text-[17px] ${current ? "border-l-[3px] border-[var(--tl)] bg-[var(--soft)] font-medium" : "hover:bg-[#f6f8f7]"} ${soon ? "opacity-45" : ""}`
                  : `mx-auto my-1 grid h-[52px] w-[52px] place-items-center rounded-xl ${current ? "bg-[var(--soft)] text-[var(--tl)]" : "hover:bg-[var(--soft)]"} ${soon ? "opacity-40" : ""}`;
                const body = (
                  <>
                    <Icon className="h-[26px] w-[26px] shrink-0" strokeWidth={1.5} />
                    {open && <span className="truncate">{label}</span>}
                    {open && soon && <span className="ml-auto text-[11px] text-[var(--mut)]">felixai.vn</span>}
                  </>
                );
                return soon ? (
                  <span key={label} className={cls} title={`${label} (có trên felixai.vn)`} aria-disabled>
                    {body}
                  </span>
                ) : (
                  <Link key={label} href={href} className={cls} title={label} aria-label={open ? undefined : label} aria-current={current ? "page" : undefined}>
                    {body}
                  </Link>
                );
              })}
            </div>
          ))}
        </div>
        <div className={`border-t border-[#ececec] ${open ? "flex items-center gap-3 px-6 py-4" : "grid justify-items-center gap-2.5 py-3"}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/teacher/pose-rest.webp" alt="" className="h-12 w-12 rounded-full border border-[var(--line)] bg-[#f3f0ea] object-cover object-top" />
          {open && (
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block text-[17px] font-semibold">Giáo viên</span>
              <span className="text-[15px] text-[var(--mut)]">Giáo viên</span>
            </span>
          )}
          <span className="grid h-11 w-11 place-items-center rounded-full border border-[var(--ink)]" title="Trợ giúp">
            <CircleHelp className="h-5 w-5" strokeWidth={1.6} />
          </span>
          <span className="grid h-11 w-11 place-items-center rounded-full border border-[var(--ink)]" title="Thông báo">
            <Bell className="h-5 w-5" strokeWidth={1.6} />
          </span>
        </div>
      </nav>
      <main className={`fxa-main transition-[margin] ${open ? "ml-[312px]" : "ml-[94px]"} ${bare ? "" : "px-[clamp(16px,2.6vw,30px)] pb-16 pt-4"}`}>{children}</main>
    </div>
  );
}

/** The line at the top of a page: where you are on the left, the school on the right. */
export function FxaTop({ children }: { children: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-[15px]">
      <div className="flex flex-wrap items-center gap-1 font-semibold text-[#3f5b55]">{children}</div>
      <span className="text-[14px] text-[var(--mut)]">FelixAI · bản chạy trên máy</span>
    </div>
  );
}
