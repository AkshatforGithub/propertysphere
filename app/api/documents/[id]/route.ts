import { route } from "@/lib/http";
import { maybeUser } from "@/lib/auth";
import { download } from "@/lib/documents";
import type { Ctx } from "@/lib/ctx";

export const GET = route<Ctx>(async (req, { params }) => download(await maybeUser(req), (await params).id));
