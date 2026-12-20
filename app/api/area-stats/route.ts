import { route, params } from "@/lib/http";
import { areaStats } from "@/lib/geo";

export const GET = route(async (req) => areaStats(params(req)));
