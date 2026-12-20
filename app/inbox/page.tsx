"use client";
import { Shell } from "@/components/shell";
import { Empty, ErrorBox, Loading } from "@/components/ui";
import { useData } from "@/lib/api";
import { when } from "@/lib/format";

type Msg = { id: number; channel: string; subject: string; body: string; created_at: string; user_name?: string };

export default function Inbox() {
  const { data, error, loading, reload } = useData<Msg[]>("/api/notifications");
  return (
    <Shell roles={["tenant", "owner", "broker", "facility", "admin"]}>
      <h1 className="text-2xl sm:text-3xl font-bold">Inbox</h1>
      <p className="text-muted mt-1">Emails and texts the platform sent you (test outbox, nothing leaves the app).</p>
      <div className="mt-6">
        {error ? <ErrorBox text={error} retry={reload} /> : loading ? <Loading /> : !data?.length ? <Empty title="No messages yet" /> : (
          <ul className="card divide-y divide-line">
            {data.map((m) => (
              <li key={m.id} className="p-4">
                <div className="flex justify-between gap-3"><p className="font-semibold">{m.subject}</p><span className="text-xs text-muted whitespace-nowrap">{m.channel === "sms" ? "SMS · " : ""}{when(m.created_at)}</span></div>
                <p className="text-sm text-muted mt-0.5">{m.user_name ? `To ${m.user_name}: ` : ""}{m.body}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Shell>
  );
}
