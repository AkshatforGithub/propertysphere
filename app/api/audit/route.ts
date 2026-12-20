import { route, params } from "@/lib/http";
import { authed } from "@/lib/auth";
import { auditTrail } from "@/lib/ops";

export const GET = route(async (req) => {
  await authed(req, "admin");
  return auditTrail(params(req));
});
