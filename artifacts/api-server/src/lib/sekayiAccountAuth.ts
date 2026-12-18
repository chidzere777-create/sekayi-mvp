import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, lt } from "drizzle-orm";
import type { Request, RequestHandler, Response } from "express";
import {
  db,
  sekayiAccountRoles,
  sekayiAccounts,
  sekayiAccountSessions,
} from "@workspace/db";

const SESSION_COOKIE = "sekayi_account_session";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface SekayiAccountContext {
  id: number;
  publicId: string;
  roles: string[];
}

declare global {
  namespace Express {
    interface Request {
      sekayiAccount?: SekayiAccountContext;
    }
  }
}

const hashSecret = (value: string) =>
  createHash("sha256").update(value, "utf8").digest("hex");

function readCookie(header: string | undefined, name: string) {
  if (!header) return null;
  const prefix = `${name}=`;
  for (const part of header.split(";")) {
    const value = part.trim();
    if (value.startsWith(prefix)) return value.slice(prefix.length);
  }
  return null;
}

function isSecureRequest(req?: Request) {
  if (!req) return process.env.NODE_ENV === "production";
  const forwardedProto = req.get("x-forwarded-proto")?.split(",")[0]?.trim();
  return req.secure || forwardedProto === "https" || process.env.NODE_ENV === "production";
}

function setSessionCookie(response: Response, token: string, req?: Request) {
  response.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isSecureRequest(req),
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_MS,
  });
}

export function clearSessionCookie(response: Response, req?: Request) {
  response.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    secure: isSecureRequest(req),
    sameSite: "lax",
    path: "/",
  });
}

export const requireSameOriginWorkersRequest: RequestHandler = (req, res, next) => {
  const origin = req.get("origin") || req.get("referer");
  const host = req.get("x-forwarded-host")?.split(",")[0]?.trim() || req.get("host");
  const proto = req.get("x-forwarded-proto")?.split(",")[0]?.trim() || req.protocol;
  const fetchSite = req.get("sec-fetch-site")?.toLowerCase();
  if (fetchSite === "cross-site") {
    res.status(403).json({ error: "A same-origin request is required." });
    return;
  }
  if (!origin || !host) {
    res.status(403).json({ error: "A same-origin request is required." });
    return;
  }
  try {
    const parsed = new URL(origin);
    if (
      parsed.host.toLowerCase() !== host.toLowerCase() ||
      parsed.protocol !== `${proto}:`
    ) {
      res.status(403).json({ error: "A same-origin request is required." });
      return;
    }
  } catch {
    res.status(403).json({ error: "A same-origin request is required." });
    return;
  }
  next();
};

export async function createAccountSession(
  accountId: number,
  response: Response,
  req?: Request,
) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.insert(sekayiAccountSessions).values({
    accountId,
    tokenHash: hashSecret(token),
    expiresAt,
  });
  setSessionCookie(response, token, req);
  return expiresAt;
}

export function generateRecoveryCode() {
  return randomBytes(32).toString("base64url");
}

export const hashRecoveryCode = hashSecret;

export const hashSessionToken = hashSecret;

export const requireSekayiAccount: RequestHandler = async (req, res, next) => {
  const token = readCookie(req.headers.cookie, SESSION_COOKIE);
  if (!token) {
    res.status(401).json({ error: "A Sekayi account session is required." });
    return;
  }

  try {
    const now = new Date();
    const [session] = await db
      .select({
        sessionId: sekayiAccountSessions.id,
        id: sekayiAccounts.id,
        publicId: sekayiAccounts.publicId,
      })
      .from(sekayiAccountSessions)
      .innerJoin(
        sekayiAccounts,
        eq(sekayiAccountSessions.accountId, sekayiAccounts.id),
      )
      .where(
        and(
          eq(sekayiAccountSessions.tokenHash, hashSecret(token)),
          isNull(sekayiAccountSessions.revokedAt),
          gt(sekayiAccountSessions.expiresAt, now),
          eq(sekayiAccounts.status, "active"),
        ),
      )
      .limit(1);

    if (!session) {
      res.status(401).json({ error: "The Sekayi account session has expired." });
      return;
    }

    // Avoid a write on every request while still keeping recent activity useful.
    await db
      .update(sekayiAccountSessions)
      .set({ lastUsedAt: now })
      .where(
        and(
          eq(sekayiAccountSessions.id, session.sessionId),
          lt(sekayiAccountSessions.lastUsedAt, new Date(now.getTime() - 5 * 60_000)),
        ),
      );

    const roles = await db
      .select({ role: sekayiAccountRoles.role })
      .from(sekayiAccountRoles)
      .where(
        and(
          eq(sekayiAccountRoles.accountId, session.id),
          eq(sekayiAccountRoles.status, "active"),
        ),
      );
    req.sekayiAccount = {
      id: session.id,
      publicId: session.publicId,
      roles: roles.map((item) => item.role),
    };
    next();
  } catch (error) {
    req.log.error({ err: error }, "Unable to validate Sekayi account session");
    res.status(503).json({ error: "Account validation is temporarily unavailable." });
  }
};

export function sessionTokenFromRequest(req: Request) {
  return readCookie(req.headers.cookie, SESSION_COOKIE);
}
