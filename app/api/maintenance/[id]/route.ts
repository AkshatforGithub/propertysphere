import { route, body } from "@/lib/http";
import { authed } from "@/lib/auth";
import { updateRequest } from "@/lib/maintenance";
import type { Ctx } from "@/lib/ctx";

export const POST = route<Ctx>(async (req, { params }) => updateRequest(await authed(req), (await params).id, await body(req)));
