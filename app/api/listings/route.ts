import { route, body, params } from "@/lib/http";
import { authed } from "@/lib/auth";
import { searchListings } from "@/lib/geo";
import { createListing } from "@/lib/properties";

export const GET = route(async (req) => searchListings(params(req)));
export const POST = route(async (req) => {
  const u = await authed(req, "owner", "broker", "admin");
  return Response.json(await createListing(u, await body(req)), { status: 201 });
});
