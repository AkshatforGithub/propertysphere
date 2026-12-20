import { route, body } from "@/lib/http";
import { authed } from "@/lib/auth";
import { createInquiry, listInquiries } from "@/lib/lifecycle";

export const GET = route(async (req) => listInquiries(await authed(req, "tenant", "owner", "broker", "admin")));
export const POST = route(async (req) => Response.json(await createInquiry(await authed(req), await body(req)), { status: 201 }));
