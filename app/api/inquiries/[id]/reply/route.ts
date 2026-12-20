import { route, body } from "@/lib/http";
import { authed } from "@/lib/auth";
import { replyInquiry } from "@/lib/lifecycle";
import type { Ctx } from "@/lib/ctx";

export const POST = route<Ctx>(async (req, { params }) => replyInquiry(await authed(req, "owner", "broker", "admin"), (await params).id, await body(req)));
