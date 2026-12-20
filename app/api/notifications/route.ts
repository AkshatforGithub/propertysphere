import { route } from "@/lib/http";
import { authed } from "@/lib/auth";
import { q } from "@/lib/db";

/** Email/SMS sandbox outbox: your own messages; admins see everyone's. */
export const GET = route(async (req) => {
  const u = await authed(req);
  return u.role === "admin"
    ? q("SELECT n.*, u.name AS user_name FROM notifications n JOIN users u ON u.id = n.user_id ORDER BY n.created_at DESC, n.id DESC LIMIT 100")
    : q("SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT 50", [u.id]);
});
