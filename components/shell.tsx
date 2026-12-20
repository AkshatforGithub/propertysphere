"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { setDemoUser, useDemoUser, homeFor } from "@/lib/session";
import { ROLE_LABEL, type Role } from "@/lib/types";

type NavItem = { href: string; label: string; icon: string };
const NAV: Record<Role | "guest", NavItem[]> = {
  guest: [{ href: "/", label: "Search", icon: "⌕" }],
  tenant: [{ href: "/", label: "Search", icon: "⌕" }, { href: "/home", label: "My home", icon: "⌂" }, { href: "/inbox", label: "Inbox", icon: "✉" }],
  owner: [{ href: "/portfolio", label: "Portfolio", icon: "▦" }, { href: "/pipeline", label: "Pipeline", icon: "⇄" }, { href: "/leases", label: "Leases", icon: "✎" }, { href: "/jobs", label: "Repairs", icon: "⚒" }, { href: "/inbox", label: "Inbox", icon: "✉" }],
  broker: [{ href: "/pipeline", label: "Pipeline", icon: "⇄" }, { href: "/portfolio", label: "Portfolio", icon: "▦" }, { href: "/leases", label: "Leases", icon: "✎" }, { href: "/jobs", label: "Repairs", icon: "⚒" }, { href: "/inbox", label: "Inbox", icon: "✉" }],
  facility: [{ href: "/jobs", label: "Jobs", icon: "⚒" }, { href: "/inbox", label: "Inbox", icon: "✉" }],
  admin: [{ href: "/admin", label: "Overview", icon: "◎" }, { href: "/portfolio", label: "Portfolio", icon: "▦" }, { href: "/pipeline", label: "Pipeline", icon: "⇄" }, { href: "/jobs", label: "Repairs", icon: "⚒" }, { href: "/inbox", label: "Inbox", icon: "✉" }],
};

export function Shell({ children, roles, wide }: { children: React.ReactNode; roles?: Role[]; wide?: boolean }) {
  const user = useDemoUser();
  const path = usePathname();
  const router = useRouter();
  const blocked = !!roles && user !== undefined && (!user || !roles.includes(user.role));
  useEffect(() => {
    if (blocked) router.replace(user ? homeFor(user) : `/login?next=${encodeURIComponent(path)}`);
  }, [blocked, user, router, path]);

  const nav = NAV[user ? user.role : "guest"];
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  return (
    <div className="flex-1 flex flex-col pb-16 sm:pb-0">
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur border-b border-line">
        <div className={`mx-auto ${wide ? "max-w-6xl" : "max-w-5xl"} px-4 h-14 flex items-center gap-6`}>
          <Link href={user ? homeFor(user) : "/"} className="flex items-center gap-2 font-extrabold tracking-tight">
            <span className="h-7 w-7 rounded-lg bg-teal text-white grid place-items-center text-sm">⌂</span>PropertySphere
          </Link>
          <nav className="hidden sm:flex items-center gap-1 text-sm" aria-label="Main">
            {nav.map((n) => (
              <Link key={n.href} href={n.href} aria-current={active(n.href) ? "page" : undefined}
                className={`px-3 py-1.5 rounded-lg font-medium ${active(n.href) ? "bg-teal-soft text-teal-deep" : "text-muted hover:text-ink"}`}>{n.label}</Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm">
            {user ? (
              <>
                <span className="hidden md:block text-right leading-tight"><span className="font-semibold block">{user.name}</span><span className="text-xs text-muted">{ROLE_LABEL[user.role]}</span></span>
                <button className="btn !py-1.5" onClick={() => { setDemoUser(null); router.push("/login"); }}>Switch</button>
              </>
            ) : user === null ? <Link href="/login" className="btn btn-primary !py-1.5">Sign in</Link> : null}
          </div>
        </div>
      </header>
      <main className={`flex-1 w-full mx-auto ${wide ? "max-w-6xl" : "max-w-5xl"} px-4 py-6 sm:py-8`}>
        {blocked || (roles && user === undefined) ? null : children}
      </main>
      <nav aria-label="Main" className="sm:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-line flex">
        {(user ? nav : [...nav, { href: "/login", label: "Sign in", icon: "→" }]).map((n) => (
          <Link key={n.href} href={n.href} aria-current={active(n.href) ? "page" : undefined}
            className={`flex-1 py-2 flex flex-col items-center text-[11px] font-medium ${active(n.href) ? "text-teal" : "text-muted"}`}>
            <span className="text-lg leading-none">{n.icon}</span>{n.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
