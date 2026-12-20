"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DEMO_USERS } from "@/lib/demo";
import { homeFor, setDemoUser } from "@/lib/session";
import { ROLE_LABEL } from "@/lib/types";

export default function Login() {
  const router = useRouter();
  const pick = (i: number) => {
    const u = DEMO_USERS[i];
    setDemoUser(u);
    const next = new URLSearchParams(window.location.search).get("next");
    router.push(next && next.startsWith("/") ? next : homeFor(u));
  };
  return (
    <main className="flex-1 bg-paper">
      <div className="mx-auto max-w-3xl px-4 py-12">
        <Link href="/" className="inline-flex items-center gap-2 font-extrabold tracking-tight text-lg">
          <span className="h-8 w-8 rounded-lg bg-teal text-white grid place-items-center">⌂</span>PropertySphere
        </Link>
        <h1 className="text-3xl font-bold mt-8">Choose a demo account</h1>
        <p className="text-muted mt-2">Each person sees their own home screen. You can switch at any time from the top bar.</p>
        <ul className="grid sm:grid-cols-2 gap-3 mt-8">
          {DEMO_USERS.map((u, i) => (
            <li key={u.id}>
              <button onClick={() => pick(i)} className="card w-full text-left p-4 hover:border-teal hover:shadow-sm transition flex items-center gap-3">
                <span className="h-11 w-11 shrink-0 rounded-full bg-teal-soft text-teal-deep grid place-items-center font-bold">{u.name.split(" ").map((x) => x[0]).join("")}</span>
                <span className="min-w-0">
                  <span className="block font-semibold">{u.name} <span className="text-xs font-medium text-teal-deep ml-1">{ROLE_LABEL[u.role]}</span></span>
                  <span className="block text-sm text-muted truncate">{u.title}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <p className="text-sm text-muted mt-8">Just looking? <Link href="/" className="text-teal font-semibold">Browse homes without signing in</Link>.</p>
      </div>
    </main>
  );
}
