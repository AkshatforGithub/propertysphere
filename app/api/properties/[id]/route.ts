import { route } from "@/lib/http";
import { authed } from "@/lib/auth";
import { getProperty } from "@/lib/properties";
import type { Ctx } from "@/lib/ctx";

export const GET = route<Ctx>(async (req, { params }) => getProperty(await authed(req, "owner", "broker", "admin"), (await params).id));
