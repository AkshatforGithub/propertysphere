import { route, body } from "@/lib/http";
import { authed } from "@/lib/auth";
import { apply, listApplications } from "@/lib/lifecycle";

export const GET = route(async (req) => listApplications(await authed(req, "tenant", "owner", "broker", "admin")));
export const POST = route(async (req) => Response.json(await apply(await authed(req), await body(req)), { status: 201 }));
