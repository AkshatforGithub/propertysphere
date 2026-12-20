import { route } from "@/lib/http";
import { authed } from "@/lib/auth";
import { portfolio } from "@/lib/analytics";

export const GET = route(async (req) => portfolio(await authed(req, "owner", "broker", "admin")));
