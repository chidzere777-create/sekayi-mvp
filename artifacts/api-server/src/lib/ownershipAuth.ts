import { createHash, randomBytes } from "node:crypto";
import type { Request, RequestHandler, Response } from "express";
import { and, eq, isNotNull } from "drizzle-orm";
import { db } from "@workspace/db";
import { buyers, orders, products, sellers } from "@workspace/db/schema";
import { isSameOriginRequest } from "./bulkPhotoAdminAuth";

export type OwnerKind = "buyer" | "seller";

const ownerCookies: Record<OwnerKind, string> = {
  buyer: "sekayi_buyer_owner",
  seller: "sekayi_seller_owner",
};

export const hashOwnerSecret = (value: string): string =>
  createHash("sha256").update(value, "utf8").digest("hex");

export function createOwnerSecrets() {
  return {
    credential: randomBytes(32).toString("base64url"),
    recoveryCode: randomBytes(24).toString("base64url"),
  };
}

export function createRecoveryCode() {
  return randomBytes(24).toString("base64url");
}

function cookieOptions(req: Request) {
  const forwardedProto = req.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" || forwardedProto === "https" || req.secure,
    sameSite: "strict" as const,
    path: "/",
    maxAge: 365 * 24 * 60 * 60 * 1000,
  };
}

export function setOwnerCookie(req: Request, res: Response, kind: OwnerKind, credential: string) {
  res.cookie(ownerCookies[kind], credential, cookieOptions(req));
}

export function clearOwnerCookie(req: Request, res: Response, kind: OwnerKind) {
  const { maxAge: _maxAge, ...options } = cookieOptions(req);
  res.clearCookie(ownerCookies[kind], options);
}

async function findOwnerId(req: Request, kind: OwnerKind): Promise<number | null> {
  const credential = req.cookies?.[ownerCookies[kind]];
  if (!credential || typeof credential !== "string" || credential.length > 128) return null;
  const table = kind === "buyer" ? buyers : sellers;
  const [owner] = await db
    .select({ id: table.id })
    .from(table)
    .where(eq(table.ownerCredentialHash, hashOwnerSecret(credential)))
    .limit(1);
  return owner?.id ?? null;
}

function unauthorized(res: Response) {
  res.status(401).json({ error: "A valid account ownership session is required." });
}

function forbidden(res: Response) {
  res.status(403).json({ error: "You do not have permission to access this record." });
}

function unavailable(req: Request, res: Response, error: unknown, message: string) {
  req.log?.error({ err: error }, message);
  res.status(503).json({ error: "Account verification is temporarily unavailable." });
}

function positiveRouteId(value: string | string[] | undefined): number | null {
  if (typeof value !== "string") return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function requireOwner(kind: OwnerKind, routeParam?: string): RequestHandler {
  return async (req, res, next) => {
    try {
      const ownerId = await findOwnerId(req, kind);
      if (!ownerId) {
        unauthorized(res);
        return;
      }
      if (routeParam) {
        const requestedId = positiveRouteId(req.params[routeParam]);
        if (requestedId !== ownerId) {
          forbidden(res);
          return;
        }
      }
      res.locals[`${kind}Id`] = ownerId;
      res.set("Cache-Control", "no-store");
      next();
    } catch (error) {
      unavailable(req, res, error, `${kind} ownership verification failed`);
    }
  };
}

export const requireBuyerOwner = requireOwner("buyer");
export const requireBuyerRouteOwner = requireOwner("buyer", "buyerId");
export const requireSellerOwner = requireOwner("seller");
export const requireSellerRouteOwner = requireOwner("seller", "sellerId");

export const requireProductSellerOwner: RequestHandler = async (req, res, next) => {
  try {
    const ownerId = await findOwnerId(req, "seller");
    if (!ownerId) {
      unauthorized(res);
      return;
    }
    const productId = positiveRouteId(req.params.productId);
    if (!productId) {
      res.status(404).json({ error: "Product not found" });
      return;
    }
    const [product] = await db
      .select({ sellerId: products.sellerId })
      .from(products)
      .where(eq(products.id, productId))
      .limit(1);
    if (!product) {
      res.status(404).json({ error: "Product not found" });
      return;
    }
    if (product.sellerId !== ownerId) {
      forbidden(res);
      return;
    }
    res.locals.sellerId = ownerId;
    res.set("Cache-Control", "no-store");
    next();
  } catch (error) {
    unavailable(req, res, error, "Product ownership verification failed");
  }
};

export const requireOrderBuyerOwner: RequestHandler = async (req, res, next) => {
  try {
    const ownerId = await findOwnerId(req, "buyer");
    if (!ownerId) {
      unauthorized(res);
      return;
    }
    const orderId = positiveRouteId(req.params.orderId);
    if (!orderId) {
      res.status(404).json({ error: "Order not found" });
      return;
    }
    const [order] = await db
      .select({ buyerId: orders.buyerId })
      .from(orders)
      .where(eq(orders.id, orderId))
      .limit(1);
    if (!order) {
      res.status(404).json({ error: "Order not found" });
      return;
    }
    if (order.buyerId !== ownerId) {
      forbidden(res);
      return;
    }
    res.locals.buyerId = ownerId;
    res.set("Cache-Control", "no-store");
    next();
  } catch (error) {
    unavailable(req, res, error, "Order ownership verification failed");
  }
};

export const requireSameOriginApiMutation: RequestHandler = (req, res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method.toUpperCase()) || isSameOriginRequest(req)) {
    next();
    return;
  }
  res.status(403).json({ error: "Cross-origin API mutations are not allowed." });
};

export async function recoverOwner(kind: OwnerKind, recoveryCode: string) {
  const table = kind === "buyer" ? buyers : sellers;
  const currentHash = hashOwnerSecret(recoveryCode);
  return db.transaction(async (tx) => {
    const [owner] = await tx
      .select()
      .from(table)
      .where(eq(table.recoveryCodeHash, currentHash))
      .limit(1)
      .for("update");
    if (!owner) return null;
    const secrets = createOwnerSecrets();
    const [updated] = await tx
      .update(table)
      .set({
        ownerCredentialHash: hashOwnerSecret(secrets.credential),
        recoveryCodeHash: hashOwnerSecret(secrets.recoveryCode),
      })
      .where(and(eq(table.id, owner.id), eq(table.recoveryCodeHash, currentHash)))
      .returning();
    return updated
      ? { owner: updated, credential: secrets.credential, recoveryCode: secrets.recoveryCode }
      : null;
  });
}

export async function issueOwnerRecoveryCode(kind: OwnerKind, ownerId: number) {
  const table = kind === "buyer" ? buyers : sellers;
  const recoveryCode = createRecoveryCode();
  const [updated] = await db
    .update(table)
    .set({ recoveryCodeHash: hashOwnerSecret(recoveryCode) })
    .where(and(eq(table.id, ownerId), isNotNull(table.ownerCredentialHash)))
    .returning({ id: table.id });
  return updated ? recoveryCode : null;
}
