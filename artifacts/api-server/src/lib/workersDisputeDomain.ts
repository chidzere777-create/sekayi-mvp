import { z } from "zod";

export const DISPUTE_REASON_CODES = [
  "incomplete_work",
  "poor_workmanship",
  "property_damage",
  "missed_appointment",
  "price_scope_dispute",
  "communication_issue",
  "other",
] as const;

export const DISPUTE_RESOLUTION_CODES = [
  "customer_supported",
  "provider_supported",
  "mutual_agreement",
  "inconclusive",
  "out_of_scope",
] as const;

export const DISPUTE_STATUSES = [
  "awaiting_provider",
  "awaiting_customer",
  "under_review",
  "resolved",
  "dismissed",
] as const;

export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];
export type DisputeParticipantRole = "customer" | "provider";

export const DISPUTE_SUBMISSION_WINDOW_DAYS = 30;
export const DISPUTE_PROVIDER_RESPONSE_DAYS = 7;

export const CreateDisputeBody = z.object({
  reasonCode: z.enum(DISPUTE_REASON_CODES),
  description: z.string().trim().min(10).max(3000),
  requestedOutcome: z.string().trim().max(500).optional().nullable(),
  idempotencyKey: z.string().uuid().optional(),
});

export const DisputeMessageBody = z.object({
  body: z.string().trim().min(1).max(3000),
});

export const AdminDisputeQueueQuery = z.object({
  status: z.enum(DISPUTE_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const AdminDisputeInformationRequestBody = z.object({
  target: z.enum(["customer", "provider"]),
  message: z.string().trim().min(5).max(1500),
});

export const AdminDisputeDecisionBody = z.object({
  status: z.enum(["resolved", "dismissed"]),
  resolutionCode: z.enum(DISPUTE_RESOLUTION_CODES),
  summary: z.string().trim().min(10).max(2000),
});

export const AdminDisputeReopenBody = z.object({
  reason: z.string().trim().min(10).max(1000),
});

export function canOpenDispute(
  bookingStatus: string,
  completedAt: Date | null,
  now = new Date(),
) {
  if (bookingStatus === "confirmed" || bookingStatus === "in_progress") return true;
  if (bookingStatus !== "completed" || !completedAt) return false;
  const completedTime = completedAt.getTime();
  const nowTime = now.getTime();
  const windowEnd = completedTime + DISPUTE_SUBMISSION_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  return completedTime <= nowTime && nowTime <= windowEnd;
}

export function getProviderResponseDueAt(createdAt: Date) {
  return new Date(
    createdAt.getTime() + DISPUTE_PROVIDER_RESPONSE_DAYS * 24 * 60 * 60 * 1000,
  );
}

export function nextStatusAfterParticipantMessage(
  currentStatus: DisputeStatus,
  actorRole: DisputeParticipantRole,
): DisputeStatus {
  if (
    (currentStatus === "awaiting_provider" && actorRole === "provider") ||
    (currentStatus === "awaiting_customer" && actorRole === "customer")
  ) {
    return "under_review";
  }
  return currentStatus;
}

export function isDisputeTerminal(status: DisputeStatus) {
  return status === "resolved" || status === "dismissed";
}
