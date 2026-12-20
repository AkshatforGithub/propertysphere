import { route } from "@/lib/http";
import { authed } from "@/lib/auth";
import { listLeases } from "@/lib/leases";

export const GET = route(async (req) => listLeases(await authed(req, "tenant", "owner", "broker", "admin")));
