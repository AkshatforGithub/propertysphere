import { route, body } from "@/lib/http";
import { authed } from "@/lib/auth";
import { bookVisit, listVisits } from "@/lib/lifecycle";

export const GET = route(async (req) => listVisits(await authed(req, "tenant", "owner", "broker", "admin")));
export const POST = route(async (req) => Response.json(await bookVisit(await authed(req), await body(req)), { status: 201 }));
