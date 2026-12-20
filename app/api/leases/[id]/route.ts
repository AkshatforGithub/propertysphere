import { route } from "@/lib/http";
import { authed } from "@/lib/auth";
import { getLease } from "@/lib/leases";
import type { Ctx } from "@/lib/ctx";

export const GET = route<Ctx>(async (req, { params }) => getLease(await authed(req), (await params).id));
