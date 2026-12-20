import { Router, type IRouter, type Request, type Response } from "express";
import { and, asc, desc, eq, or } from "drizzle-orm";
import { getAuth } from "@clerk/express";
import {
  db,
  sekayiAccounts,
  workersAuditEvents,
  workersBookings,
  workersDisputeEntries,
  workersDisputes,
  workersNotifications,
  workersProviders,
  workersServiceRequests,
} from "@workspace/db";
import { requireBulkPhotoAdmin } from "../lib/bulkPhotoAdminAuth";
import { requireWorkersTransactionsEnabled } from "../lib/workersFeatureGates";
import {
  requireSameOriginWorkersRequest,
  requireSekayiAccount,
} from "../lib/sekayiAccountAuth";
import { createWorkersRateLimiter } from "../lib/workersRateLimit";
import {
  AdminDisputeDecisionBody,
  AdminDisputeInformationRequestBody,
  AdminDisputeQueueQuery,
  AdminDisputeReopenBody,
  canOpenDispute,
  CreateDisputeBody,
  DisputeMessageBody,
  getProviderResponseDueAt,
  isDisputeTerminal,
  nextStatusAfterParticipantMessage,
  type DisputeParticipantRole,
  type DisputeStatus,
} from "../lib/workersDisputeDomain";

const router: IRouter = Router();
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

class DisputeHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function handleDisputeError(req: Request, res: Response, error: unknown) {
  if (error instanceof DisputeHttpError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  const err = error as {
    name?: string;
    issues?: Array<{ message: string }>;
    code?: string;
    cause?: { code?: string };
  };
  if (err?.name === "ZodError") {
    res.status(400).json({
      error: err.issues?.map((issue) => issue.message).join("; ") || "Please check the submitted fields.",
    });
    return;
  }
  const code = err?.code || err?.cause?.code;
  if (code === "23505") {
    res.status(409).json({ error: "A dispute already exists for this booking." });
    return;
  }
  if (code === "23503" || code === "23514") {
    res.status(400).json({ error: "The submitted reference or value is not allowed." });
    return;
  }
  req.log.error({ code }, "SekayiWorkers dispute request failed");
  res.status(503).json({ error: "Dispute management is temporarily unavailable. Please try again." });
}

function validDisputeId(value: string | string[] | undefined) {
  const id = Array.isArray(value) ? value[0] ?? "" : value ?? "";
  if (!UUID_PATTERN.test(id)) throw new DisputeHttpError(404, "Dispute not found.");
  return id;
}

async function findParticipantDispute(executor: any, disputePublicId: string, accountId: number) {
  const [row] = await executor
    .select({
      dispute: workersDisputes,
      bookingId: workersBookings.id,
      bookingPublicId: workersBookings.publicId,
      bookingStatus: workersBookings.status,
      customerAccountId: workersBookings.customerAccountId,
      providerId: workersProviders.id,
      providerOwnerAccountId: workersProviders.ownerAccountId,
      providerPublicId: workersProviders.publicId,
      providerName: workersProviders.publicName,
      requestTitle: workersServiceRequests.title,
    })
    .from(workersDisputes)
    .innerJoin(workersBookings, eq(workersDisputes.bookingId, workersBookings.id))
    .innerJoin(workersProviders, eq(workersBookings.providerId, workersProviders.id))
    .innerJoin(workersServiceRequests, eq(workersBookings.requestId, workersServiceRequests.id))
    .where(eq(workersDisputes.publicId, disputePublicId))
    .limit(1);
  if (!row) throw new DisputeHttpError(404, "Dispute not found.");

  const role: DisputeParticipantRole | null =
    row.customerAccountId === accountId
      ? "customer"
      : row.providerOwnerAccountId === accountId
        ? "provider"
        : null;
  if (!role) throw new DisputeHttpError(404, "Dispute not found.");
  return { ...row, role };
}

async function addEntry(
  executor: any,
  input: {
    disputeId: number;
    actorAccountId?: number | null;
    adminSubject?: string | null;
    actorRole: "customer" | "provider" | "admin" | "system";
    visibility?: "participants" | "admin_only";
    entryType: string;
    body?: string | null;
    metadata?: Record<string, unknown>;
  },
) {
  const [entry] = await executor
    .insert(workersDisputeEntries)
    .values({
      disputeId: input.disputeId,
      actorAccountId: input.actorAccountId ?? null,
      adminSubject: input.adminSubject ?? null,
      actorRole: input.actorRole,
      visibility: input.visibility ?? "participants",
      entryType: input.entryType,
      body: input.body ?? null,
      metadata: input.metadata ?? {},
    })
    .returning();
  return entry;
}

async function notifyAccount(
  executor: any,
  accountId: number,
  eventType: string,
  title: string,
  message: string,
) {
  await executor.insert(workersNotifications).values({
    accountId,
    eventType,
    title,
    message,
  });
}

async function auditDispute(
  executor: any,
  input: {
    disputePublicId: string;
    action: string;
    accountActorId?: number | null;
    adminSubject?: string | null;
    metadata?: Record<string, unknown>;
  },
) {
  await executor.insert(workersAuditEvents).values({
    accountActorId: input.accountActorId ?? null,
    adminSubject: input.adminSubject ?? null,
    action: input.action,
    subjectType: "workers_dispute",
    subjectId: input.disputePublicId,
    metadata: input.metadata ?? {},
  });
}

async function loadParticipantEntries(executor: any, disputeId: number) {
  return executor
    .select({
      id: workersDisputeEntries.publicId,
      actorRole: workersDisputeEntries.actorRole,
      entryType: workersDisputeEntries.entryType,
      body: workersDisputeEntries.body,
      createdAt: workersDisputeEntries.createdAt,
    })
    .from(workersDisputeEntries)
    .where(
      and(
        eq(workersDisputeEntries.disputeId, disputeId),
        eq(workersDisputeEntries.visibility, "participants"),
      ),
    )
    .orderBy(asc(workersDisputeEntries.createdAt), asc(workersDisputeEntries.id));
}

const disputeCreateLimit = createWorkersRateLimiter({
  scope: "workers-dispute-create",
  maxRequests: 3,
  windowMs: 60 * 60_000,
});
const disputeMessageLimit = createWorkersRateLimiter({
  scope: "workers-dispute-message",
  maxRequests: 20,
  windowMs: 5 * 60_000,
});

router.post(
  "/workers/me/bookings/:bookingId/disputes",
  requireWorkersTransactionsEnabled,
  requireSameOriginWorkersRequest,
  requireSekayiAccount,
  disputeCreateLimit,
  async (req, res) => {
    try {
      const account = req.sekayiAccount!;
      const bookingPublicId = validDisputeId(req.params.bookingId);
      const input = CreateDisputeBody.parse(req.body);
      const createdAt = new Date();

      const result = await db.transaction(async (tx) => {
        const [booking] = await tx
          .select()
          .from(workersBookings)
          .where(eq(workersBookings.publicId, bookingPublicId))
          .limit(1)
          .for("update");
        if (!booking || booking.customerAccountId !== account.id) {
          throw new DisputeHttpError(404, "Booking not found.");
        }
        const [existing] = await tx
          .select()
          .from(workersDisputes)
          .where(eq(workersDisputes.bookingId, booking.id))
          .limit(1);
        if (existing) {
          if (
            input.idempotencyKey &&
            existing.openedByAccountId === account.id &&
            existing.idempotencyKey === input.idempotencyKey
          ) {
            return { dispute: existing, replayed: true };
          }
          throw new DisputeHttpError(409, "A dispute already exists for this booking.");
        }
        if (!canOpenDispute(booking.status, booking.completedAt, createdAt)) {
          throw new DisputeHttpError(409, "This booking is not eligible for a new dispute.");
        }

        const [provider] = await tx
          .select({
            ownerAccountId: workersProviders.ownerAccountId,
            publicName: workersProviders.publicName,
          })
          .from(workersProviders)
          .where(eq(workersProviders.id, booking.providerId))
          .limit(1);
        if (!provider) throw new DisputeHttpError(404, "Booking not found.");

        const [dispute] = await tx
          .insert(workersDisputes)
          .values({
            bookingId: booking.id,
            openedByAccountId: account.id,
            idempotencyKey: input.idempotencyKey,
            reasonCode: input.reasonCode,
            description: input.description,
            requestedOutcome: input.requestedOutcome || null,
            previousBookingStatus: booking.status,
            status: "awaiting_provider",
            providerResponseDueAt: getProviderResponseDueAt(createdAt),
            createdAt,
            updatedAt: createdAt,
          })
          .returning();

        const [updatedBooking] = await tx
          .update(workersBookings)
          .set({ status: "disputed", updatedAt: createdAt })
          .where(
            and(
              eq(workersBookings.id, booking.id),
              eq(workersBookings.status, booking.status),
            ),
          )
          .returning({ id: workersBookings.id });
        if (!updatedBooking) {
          throw new DisputeHttpError(409, "The booking changed while the dispute was being opened.");
        }

        await addEntry(tx, {
          disputeId: dispute.id,
          actorAccountId: account.id,
          actorRole: "customer",
          entryType: "opened",
          metadata: { reasonCode: input.reasonCode },
        });
        await notifyAccount(
          tx,
          provider.ownerAccountId,
          "dispute.opened",
          "A customer opened a dispute",
          "A customer opened a dispute about a booking. Review the case in your provider account.",
        );
        await notifyAccount(
          tx,
          account.id,
          "dispute.opened",
          "Your dispute was submitted",
          "Your case is open. You can follow its status in your account.",
        );
        await auditDispute(tx, {
          disputePublicId: dispute.publicId,
          action: "dispute.opened",
          accountActorId: account.id,
          metadata: { reasonCode: input.reasonCode, previousBookingStatus: booking.status },
        });
        return { dispute, replayed: false };
      });

      res.status(result.replayed ? 200 : 201).json({
        id: result.dispute.publicId,
        status: result.dispute.status,
        createdAt: result.dispute.createdAt,
        providerResponseDueAt: result.dispute.providerResponseDueAt,
        replayed: result.replayed,
      });
    } catch (error) {
      handleDisputeError(req, res, error);
    }
  },
);

router.get("/workers/me/disputes", requireSekayiAccount, async (req, res) => {
  try {
    const account = req.sekayiAccount!;
    const disputes = await db
      .select({
        id: workersDisputes.publicId,
        status: workersDisputes.status,
        reasonCode: workersDisputes.reasonCode,
        createdAt: workersDisputes.createdAt,
        updatedAt: workersDisputes.updatedAt,
        bookingId: workersBookings.publicId,
        requestTitle: workersServiceRequests.title,
        providerName: workersProviders.publicName,
      })
      .from(workersDisputes)
      .innerJoin(workersBookings, eq(workersDisputes.bookingId, workersBookings.id))
      .innerJoin(workersProviders, eq(workersBookings.providerId, workersProviders.id))
      .innerJoin(workersServiceRequests, eq(workersBookings.requestId, workersServiceRequests.id))
      .where(
        or(
          eq(workersBookings.customerAccountId, account.id),
          eq(workersProviders.ownerAccountId, account.id),
        ),
      )
      .orderBy(desc(workersDisputes.updatedAt), desc(workersDisputes.id))
      .limit(100);
    res.json({ disputes });
  } catch (error) {
    handleDisputeError(req, res, error);
  }
});

router.get("/workers/me/disputes/:disputeId", requireSekayiAccount, async (req, res) => {
  try {
    const account = req.sekayiAccount!;
    const disputePublicId = validDisputeId(req.params.disputeId);
    const item = await findParticipantDispute(db, disputePublicId, account.id);
    const entries = await loadParticipantEntries(db, item.dispute.id);
    res.json({
      id: item.dispute.publicId,
      bookingId: item.bookingPublicId,
      bookingStatus: item.bookingStatus,
      requestTitle: item.requestTitle,
      providerName: item.providerName,
      participantRole: item.role,
      reasonCode: item.dispute.reasonCode,
      description: item.dispute.description,
      requestedOutcome: item.dispute.requestedOutcome,
      status: item.dispute.status,
      providerResponseDueAt: item.dispute.providerResponseDueAt,
      resolutionCode: item.dispute.resolutionCode,
      resolutionSummary: item.dispute.resolutionSummary,
      createdAt: item.dispute.createdAt,
      updatedAt: item.dispute.updatedAt,
      resolvedAt: item.dispute.resolvedAt,
      entries,
    });
  } catch (error) {
    handleDisputeError(req, res, error);
  }
});

router.post(
  "/workers/me/disputes/:disputeId/messages",
  requireSameOriginWorkersRequest,
  requireSekayiAccount,
  disputeMessageLimit,
  async (req, res) => {
    try {
      const account = req.sekayiAccount!;
      const disputePublicId = validDisputeId(req.params.disputeId);
      const { body } = DisputeMessageBody.parse(req.body);
      const result = await db.transaction(async (tx) => {
        const item = await findParticipantDispute(tx, disputePublicId, account.id);
        const [current] = await tx
          .select()
          .from(workersDisputes)
          .where(eq(workersDisputes.id, item.dispute.id))
          .limit(1)
          .for("update");
        if (!current) throw new DisputeHttpError(404, "Dispute not found.");
        if (isDisputeTerminal(current.status as DisputeStatus)) {
          throw new DisputeHttpError(409, "This dispute is closed.");
        }

        const nextStatus = nextStatusAfterParticipantMessage(
          current.status as DisputeStatus,
          item.role,
        );
        const [updated] = await tx
          .update(workersDisputes)
          .set({
            status: nextStatus,
            version: current.version + 1,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(workersDisputes.id, current.id),
              eq(workersDisputes.version, current.version),
            ),
          )
          .returning({ status: workersDisputes.status });
        if (!updated) throw new DisputeHttpError(409, "The dispute changed. Reload and try again.");

        const entry = await addEntry(tx, {
          disputeId: current.id,
          actorAccountId: account.id,
          actorRole: item.role,
          entryType: item.role === "provider" && current.status === "awaiting_provider"
            ? "provider_response"
            : "message",
          body,
        });
        const otherAccountId = item.role === "customer"
          ? item.providerOwnerAccountId
          : item.customerAccountId;
        await notifyAccount(
          tx,
          otherAccountId,
          item.role === "provider" ? "dispute.provider_responded" : "dispute.customer_responded",
          "New dispute response",
          "A participant added information to your dispute. Open your account to review it.",
        );
        await auditDispute(tx, {
          disputePublicId,
          action: "dispute.participant_message",
          accountActorId: account.id,
          metadata: { actorRole: item.role, status: updated.status },
        });
        return { entry, status: updated.status };
      });
      res.status(201).json({
        id: result.entry.publicId,
        status: result.status,
        createdAt: result.entry.createdAt,
      });
    } catch (error) {
      handleDisputeError(req, res, error);
    }
  },
);

export async function loadAdminDisputeQueue(query: {
  status?: DisputeStatus;
  limit: number;
  offset: number;
}) {
  const base = db
    .select({
      id: workersDisputes.publicId,
      status: workersBookings.status,
      disputeStatus: workersDisputes.status,
      reasonCode: workersDisputes.reasonCode,
      createdAt: workersBookings.createdAt,
      updatedAt: workersBookings.updatedAt,
      providerResponseDueAt: workersDisputes.providerResponseDueAt,
      bookingId: workersBookings.publicId,
      requestId: workersServiceRequests.publicId,
      previousBookingStatus: workersDisputes.previousBookingStatus,
      requestTitle: workersServiceRequests.title,
      providerId: workersProviders.publicId,
      providerName: workersProviders.publicName,
      customerId: sekayiAccounts.publicId,
    })
    .from(workersDisputes)
    .innerJoin(workersBookings, eq(workersDisputes.bookingId, workersBookings.id))
    .innerJoin(workersProviders, eq(workersBookings.providerId, workersProviders.id))
    .innerJoin(workersServiceRequests, eq(workersBookings.requestId, workersServiceRequests.id))
    .innerJoin(sekayiAccounts, eq(workersBookings.customerAccountId, sekayiAccounts.id));
  const rows = query.status
    ? await base
        .where(eq(workersDisputes.status, query.status))
        .orderBy(asc(workersBookings.updatedAt), asc(workersBookings.id))
        .limit(query.limit)
        .offset(query.offset)
    : await base
        .orderBy(asc(workersBookings.updatedAt), asc(workersBookings.id))
        .limit(query.limit)
        .offset(query.offset);
  const now = Date.now();
  return rows.map((row) => {
    const responseOverdue =
      row.disputeStatus === "awaiting_provider" &&
      row.providerResponseDueAt.getTime() < now;
    return {
      ...row,
      responseOverdue,
      needsAdminAttention: responseOverdue,
    };
  });
}

router.get(
  "/workers/admin/disputes",
  requireBulkPhotoAdmin,
  async (req, res) => {
    try {
      const query = AdminDisputeQueueQuery.parse(req.query);
      res.json({ disputes: await loadAdminDisputeQueue(query), limit: query.limit, offset: query.offset });
    } catch (error) {
      handleDisputeError(req, res, error);
    }
  },
);

router.get(
  "/workers/admin/disputes/:disputeId",
  requireBulkPhotoAdmin,
  async (req, res) => {
    try {
      const disputePublicId = validDisputeId(req.params.disputeId);
      const [item] = await db
        .select({
          dispute: workersDisputes,
          bookingId: workersBookings.publicId,
          bookingStatus: workersBookings.status,
          customerId: sekayiAccounts.publicId,
          requestTitle: workersServiceRequests.title,
          requestDescription: workersServiceRequests.description,
          providerId: workersProviders.publicId,
          providerName: workersProviders.publicName,
        })
        .from(workersDisputes)
        .innerJoin(workersBookings, eq(workersDisputes.bookingId, workersBookings.id))
        .innerJoin(workersProviders, eq(workersBookings.providerId, workersProviders.id))
        .innerJoin(workersServiceRequests, eq(workersBookings.requestId, workersServiceRequests.id))
        .innerJoin(sekayiAccounts, eq(workersBookings.customerAccountId, sekayiAccounts.id))
        .where(eq(workersDisputes.publicId, disputePublicId))
        .limit(1);
      if (!item) throw new DisputeHttpError(404, "Dispute not found.");
      const entries = await db
        .select({
          id: workersDisputeEntries.publicId,
          actorAccountId: workersDisputeEntries.actorAccountId,
          adminSubject: workersDisputeEntries.adminSubject,
          actorRole: workersDisputeEntries.actorRole,
          visibility: workersDisputeEntries.visibility,
          entryType: workersDisputeEntries.entryType,
          body: workersDisputeEntries.body,
          createdAt: workersDisputeEntries.createdAt,
        })
        .from(workersDisputeEntries)
        .where(eq(workersDisputeEntries.disputeId, item.dispute.id))
        .orderBy(asc(workersDisputeEntries.createdAt), asc(workersDisputeEntries.id));
      res.json({
        id: item.dispute.publicId,
        bookingId: item.bookingId,
        bookingStatus: item.bookingStatus,
        customerId: item.customerId,
        providerId: item.providerId,
        providerName: item.providerName,
        requestTitle: item.requestTitle,
        requestDescription: item.requestDescription,
        reasonCode: item.dispute.reasonCode,
        description: item.dispute.description,
        requestedOutcome: item.dispute.requestedOutcome,
        previousBookingStatus: item.dispute.previousBookingStatus,
        status: item.dispute.status,
        providerResponseDueAt: item.dispute.providerResponseDueAt,
        assignedAdminSubject: item.dispute.assignedAdminSubject,
        resolutionCode: item.dispute.resolutionCode,
        resolutionSummary: item.dispute.resolutionSummary,
        createdAt: item.dispute.createdAt,
        updatedAt: item.dispute.updatedAt,
        resolvedAt: item.dispute.resolvedAt,
        entries,
      });
    } catch (error) {
      handleDisputeError(req, res, error);
    }
  },
);

router.post(
  "/workers/admin/disputes/:disputeId/assign",
  requireBulkPhotoAdmin,
  requireSameOriginWorkersRequest,
  async (req, res) => {
    try {
      const disputePublicId = validDisputeId(req.params.disputeId);
      const adminSubject = getAuth(req).userId;
      if (!adminSubject) throw new DisputeHttpError(401, "Administrator sign-in is required.");
      const updated = await db.transaction(async (tx) => {
        const [current] = await tx
          .select()
          .from(workersDisputes)
          .where(eq(workersDisputes.publicId, disputePublicId))
          .limit(1)
          .for("update");
        if (!current) throw new DisputeHttpError(404, "Dispute not found.");
        const [row] = await tx
          .update(workersDisputes)
          .set({
            assignedAdminSubject: adminSubject,
            version: current.version + 1,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(workersDisputes.id, current.id),
              eq(workersDisputes.version, current.version),
            ),
          )
          .returning();
        if (!row) throw new DisputeHttpError(409, "The dispute changed. Reload and try again.");
        await addEntry(tx, {
          disputeId: current.id,
          adminSubject,
          actorRole: "admin",
          visibility: "admin_only",
          entryType: "assigned",
          metadata: { assignedAdminSubject: adminSubject },
        });
        await auditDispute(tx, {
          disputePublicId,
          adminSubject,
          action: "dispute.assigned",
          metadata: { from: current.assignedAdminSubject, to: adminSubject },
        });
        return row;
      });
      res.json({ id: updated.publicId, assignedAdminSubject: updated.assignedAdminSubject });
    } catch (error) {
      handleDisputeError(req, res, error);
    }
  },
);

router.post(
  "/workers/admin/disputes/:disputeId/notes",
  requireBulkPhotoAdmin,
  requireSameOriginWorkersRequest,
  async (req, res) => {
    try {
      const disputePublicId = validDisputeId(req.params.disputeId);
      const adminSubject = getAuth(req).userId;
      if (!adminSubject) throw new DisputeHttpError(401, "Administrator sign-in is required.");
      const { body } = DisputeMessageBody.parse(req.body);
      const entry = await db.transaction(async (tx) => {
        const [current] = await tx
          .select()
          .from(workersDisputes)
          .where(eq(workersDisputes.publicId, disputePublicId))
          .limit(1)
          .for("update");
        if (!current) throw new DisputeHttpError(404, "Dispute not found.");
        const [updated] = await tx
          .update(workersDisputes)
          .set({ version: current.version + 1, updatedAt: new Date() })
          .where(
            and(
              eq(workersDisputes.id, current.id),
              eq(workersDisputes.version, current.version),
            ),
          )
          .returning({ publicId: workersDisputes.publicId });
        if (!updated) throw new DisputeHttpError(409, "The dispute changed. Reload and try again.");
        const note = await addEntry(tx, {
          disputeId: current.id,
          adminSubject,
          actorRole: "admin",
          visibility: "admin_only",
          entryType: "message",
          body,
        });
        await auditDispute(tx, {
          disputePublicId,
          adminSubject,
          action: "dispute.admin_note_added",
          metadata: { entryId: note.publicId },
        });
        return note;
      });
      res.status(201).json({ id: entry.publicId, createdAt: entry.createdAt });
    } catch (error) {
      handleDisputeError(req, res, error);
    }
  },
);

router.post(
  "/workers/admin/disputes/:disputeId/request-information",
  requireBulkPhotoAdmin,
  requireSameOriginWorkersRequest,
  async (req, res) => {
    try {
      const disputePublicId = validDisputeId(req.params.disputeId);
      const adminSubject = getAuth(req).userId;
      if (!adminSubject) throw new DisputeHttpError(401, "Administrator sign-in is required.");
      const input = AdminDisputeInformationRequestBody.parse(req.body);
      const result = await db.transaction(async (tx) => {
        const [current] = await tx
          .select({
            dispute: workersDisputes,
            customerAccountId: workersBookings.customerAccountId,
            providerOwnerAccountId: workersProviders.ownerAccountId,
          })
          .from(workersDisputes)
          .innerJoin(workersBookings, eq(workersDisputes.bookingId, workersBookings.id))
          .innerJoin(workersProviders, eq(workersBookings.providerId, workersProviders.id))
          .where(eq(workersDisputes.publicId, disputePublicId))
          .limit(1)
          .for("update");
        if (!current) throw new DisputeHttpError(404, "Dispute not found.");
        if (isDisputeTerminal(current.dispute.status as DisputeStatus)) {
          throw new DisputeHttpError(409, "Reopen the dispute before requesting information.");
        }
        const targetAccountId = input.target === "customer"
          ? current.customerAccountId
          : current.providerOwnerAccountId;
        const nextStatus = input.target === "customer" ? "awaiting_customer" : "awaiting_provider";
        const now = new Date();
        const [updated] = await tx
          .update(workersDisputes)
          .set({
            status: nextStatus,
            ...(input.target === "provider"
              ? { providerResponseDueAt: getProviderResponseDueAt(now) }
              : {}),
            version: current.dispute.version + 1,
            updatedAt: now,
          })
          .where(
            and(
              eq(workersDisputes.id, current.dispute.id),
              eq(workersDisputes.version, current.dispute.version),
            ),
          )
          .returning();
        if (!updated) throw new DisputeHttpError(409, "The dispute changed. Reload and try again.");
        await addEntry(tx, {
          disputeId: current.dispute.id,
          adminSubject,
          actorRole: "admin",
          entryType: "information_requested",
          body: input.message,
          metadata: { target: input.target },
        });
        await notifyAccount(
          tx,
          targetAccountId,
          "dispute.information_requested",
          "More information requested",
          "An administrator asked for more information about your dispute. Open your account to respond.",
        );
        await auditDispute(tx, {
          disputePublicId,
          adminSubject,
          action: "dispute.information_requested",
          metadata: { target: input.target, from: current.dispute.status, to: nextStatus },
        });
        return updated;
      });
      res.json({ id: result.publicId, status: result.status });
    } catch (error) {
      handleDisputeError(req, res, error);
    }
  },
);

router.post(
  "/workers/admin/disputes/:disputeId/decision",
  requireBulkPhotoAdmin,
  requireSameOriginWorkersRequest,
  async (req, res) => {
    try {
      const disputePublicId = validDisputeId(req.params.disputeId);
      const adminSubject = getAuth(req).userId;
      if (!adminSubject) throw new DisputeHttpError(401, "Administrator sign-in is required.");
      const input = AdminDisputeDecisionBody.parse(req.body);
      const result = await db.transaction(async (tx) => {
        const [current] = await tx
          .select({
            dispute: workersDisputes,
            customerAccountId: workersBookings.customerAccountId,
            providerOwnerAccountId: workersProviders.ownerAccountId,
          })
          .from(workersDisputes)
          .innerJoin(workersBookings, eq(workersDisputes.bookingId, workersBookings.id))
          .innerJoin(workersProviders, eq(workersBookings.providerId, workersProviders.id))
          .where(eq(workersDisputes.publicId, disputePublicId))
          .limit(1)
          .for("update");
        if (!current) throw new DisputeHttpError(404, "Dispute not found.");
        if (isDisputeTerminal(current.dispute.status as DisputeStatus)) {
          throw new DisputeHttpError(409, "This dispute is already closed.");
        }
        const now = new Date();
        const [updated] = await tx
          .update(workersDisputes)
          .set({
            status: input.status,
            resolutionCode: input.resolutionCode,
            resolutionSummary: input.summary,
            resolvedAt: now,
            version: current.dispute.version + 1,
            updatedAt: now,
          })
          .where(
            and(
              eq(workersDisputes.id, current.dispute.id),
              eq(workersDisputes.version, current.dispute.version),
            ),
          )
          .returning();
        if (!updated) throw new DisputeHttpError(409, "The dispute changed. Reload and try again.");
        await addEntry(tx, {
          disputeId: current.dispute.id,
          adminSubject,
          actorRole: "admin",
          entryType: "decision",
          body: input.summary,
          metadata: { status: input.status, resolutionCode: input.resolutionCode },
        });
        const message = "An administrator recorded an outcome for your dispute. Open your account to review it.";
        await notifyAccount(tx, current.customerAccountId, "dispute.resolved", "Dispute outcome recorded", message);
        await notifyAccount(tx, current.providerOwnerAccountId, "dispute.resolved", "Dispute outcome recorded", message);
        await auditDispute(tx, {
          disputePublicId,
          adminSubject,
          action: "dispute.decided",
          metadata: {
            from: current.dispute.status,
            to: input.status,
            resolutionCode: input.resolutionCode,
          },
        });
        return updated;
      });
      res.json({
        id: result.publicId,
        status: result.status,
        resolutionCode: result.resolutionCode,
        resolvedAt: result.resolvedAt,
      });
    } catch (error) {
      handleDisputeError(req, res, error);
    }
  },
);

router.post(
  "/workers/admin/disputes/:disputeId/reopen",
  requireBulkPhotoAdmin,
  requireSameOriginWorkersRequest,
  async (req, res) => {
    try {
      const disputePublicId = validDisputeId(req.params.disputeId);
      const adminSubject = getAuth(req).userId;
      if (!adminSubject) throw new DisputeHttpError(401, "Administrator sign-in is required.");
      const { reason } = AdminDisputeReopenBody.parse(req.body);
      const result = await db.transaction(async (tx) => {
        const [current] = await tx
          .select({
            dispute: workersDisputes,
            customerAccountId: workersBookings.customerAccountId,
            providerOwnerAccountId: workersProviders.ownerAccountId,
          })
          .from(workersDisputes)
          .innerJoin(workersBookings, eq(workersDisputes.bookingId, workersBookings.id))
          .innerJoin(workersProviders, eq(workersBookings.providerId, workersProviders.id))
          .where(eq(workersDisputes.publicId, disputePublicId))
          .limit(1)
          .for("update");
        if (!current) throw new DisputeHttpError(404, "Dispute not found.");
        if (!isDisputeTerminal(current.dispute.status as DisputeStatus)) {
          throw new DisputeHttpError(409, "Only a closed dispute can be reopened.");
        }
        const [updated] = await tx
          .update(workersDisputes)
          .set({
            status: "under_review",
            resolutionCode: null,
            resolutionSummary: null,
            resolvedAt: null,
            version: current.dispute.version + 1,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(workersDisputes.id, current.dispute.id),
              eq(workersDisputes.version, current.dispute.version),
            ),
          )
          .returning();
        if (!updated) throw new DisputeHttpError(409, "The dispute changed. Reload and try again.");
        await addEntry(tx, {
          disputeId: current.dispute.id,
          adminSubject,
          actorRole: "admin",
          entryType: "reopened",
          body: reason,
        });
        const message = "An administrator reopened your dispute for further review.";
        await notifyAccount(tx, current.customerAccountId, "dispute.reopened", "Dispute reopened", message);
        await notifyAccount(tx, current.providerOwnerAccountId, "dispute.reopened", "Dispute reopened", message);
        await auditDispute(tx, {
          disputePublicId,
          adminSubject,
          action: "dispute.reopened",
          metadata: { from: current.dispute.status, to: "under_review" },
        });
        return updated;
      });
      res.json({ id: result.publicId, status: result.status });
    } catch (error) {
      handleDisputeError(req, res, error);
    }
  },
);

export default router;
