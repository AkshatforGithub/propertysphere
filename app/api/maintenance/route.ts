import { route, body } from "@/lib/http";
import { authed } from "@/lib/auth";
import { createRequest, listRequests } from "@/lib/maintenance";

export const GET = route(async (req) => listRequests(await authed(req)));
export const POST = route(async (req) => Response.json(await createRequest(await authed(req), await body(req)), { status: 201 }));
