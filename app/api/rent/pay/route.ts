import { route, body } from "@/lib/http";
import { authed } from "@/lib/auth";
import { payRent } from "@/lib/rent";

export const POST = route(async (req) => {
  const out = await payRent(await authed(req, "tenant"), req, await body(req));
  return Response.json(out, { status: out.replay ? 200 : 201 });
});
