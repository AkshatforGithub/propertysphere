import { route } from "@/lib/http";
import { maybeUser } from "@/lib/auth";
import { getListing } from "@/lib/properties";
import type { Ctx } from "@/lib/ctx";

export const GET = route<Ctx>(async (req, { params }) => getListing(await maybeUser(req), (await params).id));
