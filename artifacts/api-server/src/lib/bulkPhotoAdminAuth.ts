import { clerkClient, getAuth } from "@clerk/express";
import type { RequestHandler } from "express";

const VERIFIED_EMAIL_CACHE_MS = 60_000;
const verifiedEmailCache = new Map<string, { emails: string[]; expiresAt: number }>();

function configuredAdminEmails(): Set<string> {
  return new Set(
    (process.env.SEKAYI_ADMIN_EMAILS ?? "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  );
}

export const requireBulkPhotoAdmin: RequestHandler = async (req, res, next) => {
  let userId: string | null;
  try {
    userId = getAuth(req).userId;
  } catch {
    res.status(401).json({ error: "Administrator sign-in is required." });
    return;
  }

  if (!userId) {
    res.status(401).json({ error: "Administrator sign-in is required." });
    return;
  }

  const allowedEmails = configuredAdminEmails();
  if (!allowedEmails.size) {
    res.status(403).json({ error: "This account is not authorized for administration." });
    return;
  }

  try {
    const now = Date.now();
    let verifiedEmails = verifiedEmailCache.get(userId);
    if (!verifiedEmails || verifiedEmails.expiresAt <= now) {
      const user = await clerkClient.users.getUser(userId);
      verifiedEmails = {
        emails: user.emailAddresses
          .filter((email) => email.verification?.status === "verified")
          .map((email) => email.emailAddress.trim().toLowerCase()),
        expiresAt: now + VERIFIED_EMAIL_CACHE_MS,
      };
      verifiedEmailCache.set(userId, verifiedEmails);
    }

    if (!verifiedEmails.emails.some((email) => allowedEmails.has(email))) {
      res.status(403).json({ error: "This account is not authorized for administration." });
      return;
    }

    next();
  } catch (error) {
    req.log.error({ err: error }, "Unable to verify bulk photo administrator");
    res.status(503).json({ error: "Administrator verification is temporarily unavailable." });
  }
};

export function isSameOriginRequest(req: Parameters<RequestHandler>[0]): boolean {
  const origin = req.get("origin");
  const forwardedHost = req.get("x-forwarded-host")?.split(",")[0]?.trim();
  const expectedHost = (forwardedHost || req.get("host") || "").toLowerCase();
  const forwardedProto = req.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const expectedProtocol = `${(forwardedProto || req.protocol).toLowerCase()}:`;
  if (!origin || !expectedHost) return false;

  try {
    const parsed = new URL(origin);
    return parsed.host.toLowerCase() === expectedHost &&
      parsed.protocol.toLowerCase() === expectedProtocol;
  } catch {
    return false;
  }
}

export const requireSameOriginBulkPublish: RequestHandler = (req, res, next) => {
  if (!isSameOriginRequest(req)) {
    res.status(403).json({ error: "Cross-origin publishing requests are not allowed." });
    return;
  }
  next();
};
