import { q1 } from "./db";
import { ApiError, forbidden } from "./http";
import type { Role } from "./types";

export type User = { id: string; name: string; email: string; phone: string | null; role: Role };

/** Demo identity: the user id travels in the x-demo-user header. */
export async function getUser(req: Request): Promise<User> {
  const id = req.headers.get("x-demo-user");
  if (!id) throw new ApiError(401, "unauthenticated", "Sign in with a demo account");
  const u = await q1<User>("SELECT id, name, email, phone, role FROM users WHERE id = $1", [id]);
  if (!u) throw new ApiError(401, "unauthenticated", "Unknown user");
  return u;
}

/** Optional identity for public pages (search, listing details). */
export async function maybeUser(req: Request): Promise<User | null> {
  return req.headers.get("x-demo-user") ? getUser(req) : null;
}

export async function authed(req: Request, ...roles: Role[]) {
  const u = await getUser(req);
  if (roles.length && !roles.includes(u.role)) throw forbidden(`This action needs one of: ${roles.join(", ")}`);
  return u;
}
