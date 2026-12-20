import { route, body } from "@/lib/http";
import { authed } from "@/lib/auth";
import { createUnit } from "@/lib/properties";
import type { Ctx } from "@/lib/ctx";

export const POST = route<Ctx>(async (req, { params }) =>
  Response.json(await createUnit(await authed(req, "owner", "broker", "admin"), (await params).id, await body(req)), { status: 201 }));
