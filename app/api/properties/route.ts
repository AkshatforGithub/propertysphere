import { route, body } from "@/lib/http";
import { authed } from "@/lib/auth";
import { createProperty, listProperties } from "@/lib/properties";

export const GET = route(async (req) => listProperties(await authed(req, "owner", "broker", "admin")));
export const POST = route(async (req) =>
  Response.json(await createProperty(await authed(req, "owner", "admin"), await body(req)), { status: 201 }));
