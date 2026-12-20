import { route, body } from "@/lib/http";
import { authed } from "@/lib/auth";
import { setVisitStatus } from "@/lib/lifecycle";
import type { Ctx } from "@/lib/ctx";

export const POST = route<Ctx>(async (req, { params }) => setVisitStatus(await authed(req), (await params).id, await body(req)));
