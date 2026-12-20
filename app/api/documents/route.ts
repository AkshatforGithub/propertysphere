import { route, params } from "@/lib/http";
import { authed, maybeUser } from "@/lib/auth";
import { listDocuments, upload } from "@/lib/documents";

export const GET = route(async (req) => listDocuments(await maybeUser(req), params(req)));
export const POST = route(async (req) => Response.json(await upload(await authed(req), await req.formData()), { status: 201 }));
