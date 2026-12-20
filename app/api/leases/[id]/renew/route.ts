import { route, body } from "@/lib/http";
import { authed } from "@/lib/auth";
import { renewLease } from "@/lib/leases";
import type { Ctx } from "@/lib/ctx";

export const POST = route<Ctx>(async (req, { params }) => renewLease(await authed(req, "owner", "broker", "admin"), (await params).id, await body(req)));
