import { route, body } from "@/lib/http";
import { authed } from "@/lib/auth";
import { signLease } from "@/lib/leases";
import type { Ctx } from "@/lib/ctx";

export const POST = route<Ctx>(async (req, { params }) => {
  const out = await signLease(await authed(req, "tenant"), req, (await params).id, await body(req));
  return Response.json(out, { status: out.replay ? 200 : 201 });
});
