import { route, body } from "@/lib/http";
import { authed } from "@/lib/auth";
import { setListingStatus } from "@/lib/properties";
import type { Ctx } from "@/lib/ctx";

export const POST = route<Ctx>(async (req, { params }) =>
  setListingStatus(await authed(req, "owner", "broker", "admin"), (await params).id, await body(req)));
