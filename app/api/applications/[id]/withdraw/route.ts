import { route } from "@/lib/http";
import { authed } from "@/lib/auth";
import { withdraw } from "@/lib/lifecycle";
import type { Ctx } from "@/lib/ctx";

export const POST = route<Ctx>(async (req, { params }) => withdraw(await authed(req, "tenant"), (await params).id));
