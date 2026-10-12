import { Router, type IRouter } from "express";
import { createHash } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { db, riders } from "@workspace/db";
import {
  CreateRiderBody, CreateRiderResponse, ListRidersResponse,
  UpdateRiderBody, UpdateRiderParams, UpdateRiderResponse,
  DeleteRiderBody, DeleteRiderParams,
} from "@workspace/api-zod";

const router: IRouter = Router();
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const directoryFields = {
  id: riders.id, name: riders.name, whatsapp: riders.whatsapp,
  location: riders.location, vehicle: riders.vehicle,
};
class ValidationError extends Error {}

export function normalizeRiderDetails(input: {
  name: string; whatsapp: string; location: string; vehicle: string;
}) {
  const details = {
    name: input.name.trim(), location: input.location.trim(),
    vehicle: input.vehicle.trim(), whatsapp: input.whatsapp.trim(),
  };
  if (!details.name || !details.location || !details.vehicle) {
    throw new ValidationError("Please complete all rider fields.");
  }
  if (!/^\+?[\d ()-]+$/.test(details.whatsapp)) {
    throw new ValidationError("Enter a valid WhatsApp number.");
  }
  const digits = details.whatsapp.replace(/\D/g, "");
  if (digits.startsWith("0") && (details.whatsapp.startsWith("+") || !/^0[1-9]\d{8}$/.test(digits))) {
    throw new ValidationError("Use a valid local number or include its country code.");
  }
  details.whatsapp = digits.startsWith("0") ? `263${digits.slice(1)}` : digits;
  if (!/^[1-9]\d{7,14}$/.test(details.whatsapp)) {
    throw new ValidationError("Enter a valid WhatsApp number with country code.");
  }
  return details;
}

function handleError(req: any, res: any, error: any) {
  if (error?.name === "ZodError" || error instanceof ValidationError) {
    res.status(400).json({ error: error instanceof ValidationError ? error.message : "Please check the rider fields." });
  } else if (error?.code === "23505" || error?.cause?.code === "23505") {
    res.status(409).json({ error: "This WhatsApp number is already registered. Manage it from its registration device." });
  } else {
    // Do not log contact details or the management credential.
    req.log.error({ code: error?.code || error?.cause?.code }, "Rider database request failed");
    res.status(503).json({ error: "Rider service is unavailable. Your form has not been cleared. Please try again." });
  }
}

router.get("/riders", async (req, res): Promise<void> => {
  try {
    res.set("Cache-Control", "no-store");
    res.json(ListRidersResponse.parse(await db.select(directoryFields).from(riders).orderBy(asc(riders.name), asc(riders.id))));
  } catch (error) { handleError(req, res, error); }
});

router.post("/riders", async (req, res): Promise<void> => {
  try {
    const input = CreateRiderBody.parse(req.body);
    const details = normalizeRiderDetails(input);
    const managementTokenHash = hashToken(input.managementToken);
    // The unique number and atomic conflict handling also protect concurrent retries.
    const [created] = await db.insert(riders).values({ ...details, managementTokenHash })
      .onConflictDoNothing({ target: riders.whatsapp }).returning();
    const existing = created || (await db.select().from(riders).where(eq(riders.whatsapp, details.whatsapp)).limit(1))[0];
    if (!existing || existing.managementTokenHash !== managementTokenHash) {
      res.status(409).json({ error: "This WhatsApp number is already registered. Manage it from its registration device." });
      return;
    }
    res.status(201).json(CreateRiderResponse.parse(existing));
  } catch (error) { handleError(req, res, error); }
});

router.patch("/riders/:riderId", async (req, res): Promise<void> => {
  try {
    const { riderId } = UpdateRiderParams.parse(req.params);
    const input = UpdateRiderBody.parse(req.body);
    const [updated] = await db.update(riders)
      .set({ ...normalizeRiderDetails(input), updatedAt: new Date() })
      .where(and(eq(riders.id, riderId), eq(riders.managementTokenHash, hashToken(input.managementToken))))
      .returning();
    if (!updated) { res.status(403).json({ error: "Only the registration device can manage this rider." }); return; }
    res.json(UpdateRiderResponse.parse(updated));
  } catch (error) { handleError(req, res, error); }
});

router.delete("/riders/:riderId", async (req, res): Promise<void> => {
  try {
    const { riderId } = DeleteRiderParams.parse(req.params);
    const { managementToken } = DeleteRiderBody.parse(req.body);
    const [removed] = await db.delete(riders)
      .where(and(eq(riders.id, riderId), eq(riders.managementTokenHash, hashToken(managementToken))))
      .returning({ id: riders.id });
    if (!removed) { res.status(403).json({ error: "Only the registration device can manage this rider." }); return; }
    res.sendStatus(204);
  } catch (error) { handleError(req, res, error); }
});
export default router;
