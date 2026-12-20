import { route } from "@/lib/http";
import { authed } from "@/lib/auth";
import { markOverdue } from "@/lib/rent";

export const POST = route(async (req) => {
  await authed(req, "admin", "owner", "broker");
  return markOverdue();
});
