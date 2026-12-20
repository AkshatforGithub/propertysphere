export type Role = "owner" | "broker" | "tenant" | "facility" | "admin";
export type DemoUser = { id: string; name: string; role: Role; title: string };
export const ROLE_LABEL: Record<Role, string> = {
  owner: "Property owner",
  broker: "Broker",
  tenant: "Tenant",
  facility: "Facility manager",
  admin: "Administrator",
};
