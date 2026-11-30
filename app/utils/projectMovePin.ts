import { jobDeliveryPrismaData, resolveJobDelivery } from "./jobDelivery";

type JobShip = {
  deliveryMode: string | null;
  fulfillmentMethod: string | null;
  shipAddress1: string | null;
  shipCity: string | null;
  shipProvince: string | null;
  shipPostal: string | null;
  shipCountry: string | null;
};

type ProjectShip = {
  receiveMode: string | null;
  shipAddress1: string | null;
  shipAddress2?: string | null;
  shipCity: string | null;
  shipProvince: string | null;
  shipPostal: string | null;
  shipCountry: string | null;
};

/**
 * When an order moves between projects: orders that take their delivery method/address from
 * the project would silently show the new project's. Returns the Job fields that pin it to what
 * it resolved to under the old project, or null when the move changes nothing for it.
 */
export function deliveryPinForMove(
  job: JobShip,
  from: ProjectShip,
  to: ProjectShip,
): ReturnType<typeof jobDeliveryPrismaData> | null {
  const before = resolveJobDelivery(job, from);
  const after = resolveJobDelivery(job, to);
  if (before.method === after.method && before.addressLine === after.addressLine) return null;
  if (before.method === "pickup") return jobDeliveryPrismaData("pickup", {});
  const ship = before.usesJobAddress ? job : from;
  return jobDeliveryPrismaData("delivery", {
    shipAddress1: ship.shipAddress1,
    shipCity: ship.shipCity,
    shipProvince: ship.shipProvince,
    shipPostal: ship.shipPostal,
    shipCountry: ship.shipCountry,
  });
}
