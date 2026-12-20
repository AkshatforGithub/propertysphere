import type { DemoUser } from "./types";

/** Demo accounts shown on the login page. They match the users table seed. */
export const DEMO_USERS: DemoUser[] = [
  { id: "u-sam", name: "Sam Torres", role: "tenant", title: "Renting in Austin, one rent payment due" },
  { id: "u-lena", name: "Lena Fischer", role: "tenant", title: "Applied for a 1-bed, waiting on a decision" },
  { id: "u-jay", name: "Jay Park", role: "tenant", title: "House hunting, has a viewing booked" },
  { id: "u-olivia", name: "Olivia Grant", role: "owner", title: "Owns two Austin buildings" },
  { id: "u-marcus", name: "Marcus Bell", role: "owner", title: "Owns two Denver buildings" },
  { id: "u-priya", name: "Priya Shah", role: "broker", title: "Lets and manages three buildings" },
  { id: "u-carlos", name: "Carlos Ruiz", role: "facility", title: "Repairs and maintenance" },
  { id: "u-admin", name: "Aisha Bello", role: "admin", title: "Reporting and incident checks" },
];
