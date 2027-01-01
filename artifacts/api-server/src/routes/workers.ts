import { Router, type IRouter, type Request, type RequestHandler, type Response } from "express";
import { and, asc, count, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { getAuth } from "@clerk/express";
import {
  db,
  sekayiAccountRecoveryCodes,
  sekayiAccountRoles,
  sekayiAccounts,
  sekayiAccountSessions,
  workersAuditEvents,
  workersBookings,
  workersCategories,
  workersLocations,
  workersNotifications,
  workersProviders,
  workersProviderServiceAreas,
  workersProviderSkills,
  workersQuoteItems,
  workersQuotes,
  workersRequestRecipients,
  workersReviews,
  workersServiceRequests,
  workersSubcategories,
  workersVerificationCases,
  workersVerificationEvidence,
} from "@workspace/db";
import { requireBulkPhotoAdmin } from "../lib/bulkPhotoAdminAuth";
import { requireWorkersTransactionsEnabled } from "../lib/workersFeatureGates";
import {
  clearSessionCookie,
  createAccountSession,
  generateRecoveryCode,
  hashRecoveryCode,
  hashSessionToken,
  requireSameOriginWorkersRequest,
  requireSekayiAccount,
  sessionTokenFromRequest,
} from "../lib/sekayiAccountAuth";
import { ensureWorkersReferenceData } from "../lib/workersReferenceData";
import { createWorkersRateLimiter } from "../lib/workersRateLimit";
import {
  AcceptQuoteBody,
  AdminProviderStatusBody,
  AdminReviewModerationBody,
  AdminVerificationDecisionBody,
  BOOKING_CUSTOMER_TRANSITIONS,
  BOOKING_PROVIDER_TRANSITIONS,
  CreateProviderBody,
  CreateQuoteBody,
  CreateReviewBody,
  CreateServiceRequestBody,
  CreateVerificationCaseBody,
  formatPublicProvider,
  ListProvidersQuery,
  matchesPublicProviderSearch,
  MAX_REQUEST_RECIPIENTS,
  PROVIDER_ADMIN_TRANSITIONS,
  PROVIDER_OWNER_TRANSITIONS,
  RecoverAccountBody,
  ReplaceServiceAreasBody,
  ReplaceSkillsBody,
  UpdateBookingStatusBody,
  UpdateProviderBody,
} from "../lib/workersDomain";

const router: IRouter = Router();

class WorkersHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function paramString(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function normalizeZimbabweContact(value: string | null | undefined): string | null {
  if (!value?.trim()) return null;
  const compact = value.trim().replace(/[\s()-]/g, "");
  if (/^\+263\d{8,10}$/.test(compact)) return compact;
  if (/^0\d{8,10}$/.test(compact)) return `+263${compact.slice(1)}`;
  throw new WorkersHttpError(400, "Use a Zimbabwe number beginning with +263 or 0.");
}

function handleWorkersError(req: Request, res: Response, error: unknown) {
  if (error instanceof WorkersHttpError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  const err = error as { name?: string; issues?: Array<{ message: string }>; code?: string; cause?: { code?: string } };
  if (err?.name === "ZodError") {
    res.status(400).json({
      error: err.issues?.map((issue) => issue.message).join("; ") || "Please check the submitted fields.",
    });
    return;
  }
  const pgCode = err?.code || err?.cause?.code;
  if (pgCode === "23505") {
    res.status(409).json({ error: "This action conflicts with an existing record." });
    return;
  }
  if (pgCode === "23503" || pgCode === "23514") {
    res.status(400).json({ error: "The submitted reference or value is not allowed." });
    return;
  }
  req.log.error({ code: pgCode }, "SekayiWorkers request failed");
  res.status(503).json({ error: "SekayiWorkers is temporarily unavailable. Please try again." });
}

// Feature-flag / safe rollback guard: disabling Workers never touches Market or drops tables.
router.use("/workers", (_req, res, next) => {
  if (process.env.SEKAYI_WORKERS_DISABLED === "true") {
    res.status(503).json({ error: "SekayiWorkers is currently disabled." });
    return;
  }
  res.set("Cache-Control", "no-store");
  next();
});

// Stage 3D routes stay in place but remain unavailable until explicitly enabled.
router.use("/workers/service-requests", requireWorkersTransactionsEnabled);
router.use("/workers/me/service-requests", requireWorkersTransactionsEnabled);
router.use("/workers/me/provider/requests", requireWorkersTransactionsEnabled);
router.use("/workers/me/bookings", requireWorkersTransactionsEnabled);
router.use("/workers/me/provider/bookings", requireWorkersTransactionsEnabled);
router.use("/workers/bookings", requireWorkersTransactionsEnabled);
router.use("/workers/admin/reviews", requireWorkersTransactionsEnabled);
router.use("/workers/admin/disputes", requireWorkersTransactionsEnabled);
router.use("/workers/me/disputes", requireWorkersTransactionsEnabled);

const requireVerificationWorkflowApproval: RequestHandler = (_req, res) => {
  res.status(503).json({
    error: "Provider verification is unavailable until secure evidence handling is approved.",
  });
};
router.use("/workers/me/provider/verification-cases", requireVerificationWorkflowApproval);
router.use("/workers/admin/verification-cases", requireVerificationWorkflowApproval);

const accountCreateLimit = createWorkersRateLimiter({
  scope: "workers-account-create",
  maxRequests: 20,
  windowMs: 60_000,
});
const accountRecoverLimit = createWorkersRateLimiter({
  scope: "workers-account-recover",
  maxRequests: 10,
  windowMs: 60_000,
});
const requestCreateLimit = createWorkersRateLimiter({
  scope: "workers-request-create",
  maxRequests: 20,
  windowMs: 60_000,
});
const quoteCreateLimit = createWorkersRateLimiter({
  scope: "workers-quote-create",
  maxRequests: 30,
  windowMs: 60_000,
});
const reviewCreateLimit = createWorkersRateLimiter({
  scope: "workers-review-create",
  maxRequests: 15,
  windowMs: 60_000,
});
const providerProfileWriteLimit = createWorkersRateLimiter({
  scope: "workers-provider-profile-write",
  maxRequests: 30,
  windowMs: 60_000,
});
const providerApplicationCreateLimit = createWorkersRateLimiter({
  scope: "workers-provider-application-create",
  maxRequests: 3,
  windowMs: 15 * 60_000,
  keyByIp: true,
});
const providerSkillsWriteLimit = createWorkersRateLimiter({
  scope: "workers-provider-skills-write",
  maxRequests: 20,
  windowMs: 60_000,
});
const providerAreasWriteLimit = createWorkersRateLimiter({
  scope: "workers-provider-areas-write",
  maxRequests: 20,
  windowMs: 60_000,
});
const providerVerificationWriteLimit = createWorkersRateLimiter({
  scope: "workers-provider-verification-write",
  maxRequests: 10,
  windowMs: 60_000,
});

router.get("/workers/config", (_req, res) => {
  res.json({
    transactionsEnabled: process.env.SEKAYI_WORKERS_TRANSACTIONS_ENABLED === "true",
  });
});

async function resolveCategoryId(input: { categoryId?: number; categorySlug?: string }) {
  if (input.categoryId) {
    const [row] = await db
      .select({ id: workersCategories.id })
      .from(workersCategories)
      .where(and(eq(workersCategories.id, input.categoryId), eq(workersCategories.active, true)))
      .limit(1);
    if (!row) throw new WorkersHttpError(400, "Select a valid service category.");
    return row.id;
  }
  if (input.categorySlug) {
    const [row] = await db
      .select({ id: workersCategories.id })
      .from(workersCategories)
      .where(and(eq(workersCategories.slug, input.categorySlug), eq(workersCategories.active, true)))
      .limit(1);
    if (!row) throw new WorkersHttpError(400, "Select a valid service category.");
    return row.id;
  }
  throw new WorkersHttpError(400, "Select a service category.");
}

async function resolveLocationId(input: { locationId?: number; locationSlug?: string }) {
  if (input.locationId) {
    const [row] = await db
      .select({ id: workersLocations.id })
      .from(workersLocations)
      .where(and(eq(workersLocations.id, input.locationId), eq(workersLocations.active, true)))
      .limit(1);
    if (!row) throw new WorkersHttpError(400, "Select a valid service location.");
    return row.id;
  }
  if (input.locationSlug) {
    const [row] = await db
      .select({ id: workersLocations.id })
      .from(workersLocations)
      .where(and(eq(workersLocations.slug, input.locationSlug), eq(workersLocations.active, true)))
      .limit(1);
    if (!row) throw new WorkersHttpError(400, "Select a valid service location.");
    return row.id;
  }
  throw new WorkersHttpError(400, "Select a service location.");
}

async function findProviderByIdentifier(identifier: string) {
  if (UUID_PATTERN.test(identifier)) {
    const [row] = await db
      .select()
      .from(workersProviders)
      .where(eq(workersProviders.publicId, identifier))
      .limit(1);
    return row ?? null;
  }
  const numericId = Number(identifier);
  if (Number.isInteger(numericId) && numericId > 0) {
    const [row] = await db
      .select()
      .from(workersProviders)
      .where(eq(workersProviders.id, numericId))
      .limit(1);
    return row ?? null;
  }
  return null;
}

async function getOwnedProviderOrThrow(accountId: number) {
  const [provider] = await db
    .select()
    .from(workersProviders)
    .where(eq(workersProviders.ownerAccountId, accountId))
    .limit(1);
  if (!provider) {
    throw new WorkersHttpError(404, "Create a provider profile before managing provider tools.");
  }
  return provider;
}

async function hydratePublicProviders(
  providerRows: Array<typeof workersProviders.$inferSelect>,
  options: { includeSkillSubcategoryIds?: boolean } = {},
) {
  if (!providerRows.length) return [];
  const providerIds = providerRows.map((row) => row.id);

  const [skillRows, areaRows, reviewRows, allLocations] = await Promise.all([
    db
      .select({
        providerId: workersProviderSkills.providerId,
        skillName: workersProviderSkills.skillName,
        experienceYears: workersProviderSkills.experienceYears,
        subcategoryId: workersProviderSkills.subcategoryId,
        categorySlug: workersCategories.slug,
        categoryName: workersCategories.name,
        subcategoryName: workersSubcategories.name,
      })
      .from(workersProviderSkills)
      .innerJoin(workersCategories, eq(workersProviderSkills.categoryId, workersCategories.id))
      .leftJoin(workersSubcategories, eq(workersProviderSkills.subcategoryId, workersSubcategories.id))
      .where(inArray(workersProviderSkills.providerId, providerIds))
      .orderBy(asc(workersCategories.displayOrder), asc(workersProviderSkills.skillName)),
    db
      .select({
        providerId: workersProviderServiceAreas.providerId,
        locationId: workersLocations.id,
        slug: workersLocations.slug,
        name: workersLocations.name,
        coverageType: workersProviderServiceAreas.coverageType,
      })
      .from(workersProviderServiceAreas)
      .innerJoin(workersLocations, eq(workersProviderServiceAreas.locationId, workersLocations.id))
      .where(inArray(workersProviderServiceAreas.providerId, providerIds))
      .orderBy(asc(workersLocations.name)),
    process.env.SEKAYI_WORKERS_TRANSACTIONS_ENABLED === "true"
      ? db
          .select({
            providerId: workersReviews.providerId,
            rating: workersReviews.rating,
          })
          .from(workersReviews)
          .where(
            and(
              inArray(workersReviews.providerId, providerIds),
              eq(workersReviews.status, "published"),
            ),
          )
      : Promise.resolve([]),
    db.select({ id: workersLocations.id, name: workersLocations.name }).from(workersLocations),
  ]);
  const verificationRows: Array<{ providerId: number; checkType: string }> = [];

  const locationById = new Map(allLocations.map((loc) => [loc.id, loc.name]));
  const skillsByProvider = new Map<number, typeof skillRows>();
  for (const row of skillRows) {
    const list = skillsByProvider.get(row.providerId) ?? [];
    list.push(row);
    skillsByProvider.set(row.providerId, list);
  }

  const areasByProvider = new Map<number, typeof areaRows>();
  for (const row of areaRows) {
    const list = areasByProvider.get(row.providerId) ?? [];
    list.push(row);
    areasByProvider.set(row.providerId, list);
  }

  const verifiedByProvider = new Map<number, string[]>();
  for (const row of verificationRows) {
    const list = verifiedByProvider.get(row.providerId) ?? [];
    list.push(row.checkType);
    verifiedByProvider.set(row.providerId, list);
  }

  const reviewsByProvider = new Map<number, number[]>();
  for (const row of reviewRows) {
    const list = reviewsByProvider.get(row.providerId) ?? [];
    list.push(row.rating);
    reviewsByProvider.set(row.providerId, list);
  }

  return providerRows.map((provider) => {
    const ratings = reviewsByProvider.get(provider.id) ?? [];
    const providerSkills = skillsByProvider.get(provider.id) ?? [];
    const averageRating = ratings.length
      ? Number((ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length).toFixed(2))
      : null;

    const publicProvider = formatPublicProvider({
      provider,
      generalLocationName: provider.generalLocationId
        ? locationById.get(provider.generalLocationId) ?? null
        : null,
      skills: providerSkills.map((skill) => ({
        categoryId: skill.categorySlug,
        categoryName: skill.categoryName,
        subcategory: skill.subcategoryName ?? null,
        serviceName: skill.skillName,
        experienceYears: skill.experienceYears,
      })),
      serviceAreas: (areasByProvider.get(provider.id) ?? []).map((area) => ({
        locationId: area.locationId,
        slug: area.slug,
        name: area.name,
        coverageType: area.coverageType,
      })),
      verifiedCheckTypes: verifiedByProvider.get(provider.id) ?? [],
      reviewSummary: {
        count: ratings.length,
        averageRating,
      },
    });
    if (!options.includeSkillSubcategoryIds) return publicProvider;
    return {
      ...publicProvider,
      skills: publicProvider.skills.map((skill, index) => ({
        ...skill,
        subcategoryId: providerSkills[index]?.subcategoryId ?? null,
      })),
    };
  });
}

// ---------------------------------------------------------------------------
// 1. Shared Sekayi Account Foundation (non-Clerk, server-verified sessions)
// ---------------------------------------------------------------------------

router.post(
  "/workers/account",
  requireSameOriginWorkersRequest,
  accountCreateLimit,
  async (req, res) => {
    try {
      const recoveryCode = generateRecoveryCode();
      const recoveryHash = hashRecoveryCode(recoveryCode);

      const created = await db.transaction(async (tx) => {
        const [account] = await tx.insert(sekayiAccounts).values({ status: "active" }).returning();
        await tx.insert(sekayiAccountRoles).values({
          accountId: account.id,
          role: "customer",
          status: "active",
        });
        await tx.insert(sekayiAccountRecoveryCodes).values({
          accountId: account.id,
          codeHash: recoveryHash,
        });
        await tx.insert(workersAuditEvents).values({
          accountActorId: account.id,
          action: "account.created",
          subjectType: "sekayi_account",
          subjectId: account.publicId,
          metadata: { initialRole: "customer" },
        });
        return account;
      });

      const expiresAt = await createAccountSession(created.id, res, req);
      res.status(201).json({
        account: {
          publicId: created.publicId,
          roles: ["customer"],
          hasProviderProfile: false,
          providerStatus: null,
        },
        recoveryCode,
        sessionExpiresAt: expiresAt.toISOString(),
      });
    } catch (error) {
      handleWorkersError(req, res, error);
    }
  },
);

router.get(
  "/workers/account/me",
  (req, res, next) => {
    // This is a session-discovery endpoint used by the guest directory. An
    // anonymous visitor is a valid guest, not an authorization failure.
    if (!sessionTokenFromRequest(req)) {
      res.json({ account: null });
      return;
    }
    return requireSekayiAccount(req, res, next);
  },
  async (req, res) => {
  try {
    const account = req.sekayiAccount!;
    const [provider] = await db
      .select({
        publicId: workersProviders.publicId,
        publicName: workersProviders.publicName,
        status: workersProviders.status,
      })
      .from(workersProviders)
      .where(eq(workersProviders.ownerAccountId, account.id))
      .limit(1);

    res.json({
      account: {
        publicId: account.publicId,
        roles: account.roles,
        hasProviderProfile: Boolean(provider),
        providerPublicId: provider?.publicId ?? null,
        providerName: provider?.publicName ?? null,
        providerStatus: provider?.status ?? null,
      },
    });
  } catch (error) {
    handleWorkersError(req, res, error);
  }
  },
);

router.post(
  "/workers/account/recover",
  requireSameOriginWorkersRequest,
  accountRecoverLimit,
  async (req, res) => {
    try {
      const { recoveryCode } = RecoverAccountBody.parse(req.body);
      const nextRecoveryCode = generateRecoveryCode();
      const nextRecoveryHash = hashRecoveryCode(nextRecoveryCode);

      const recovered = await db.transaction(async (tx) => {
        const [consumed] = await tx
          .update(sekayiAccountRecoveryCodes)
          .set({ consumedAt: new Date() })
          .where(
            and(
              eq(sekayiAccountRecoveryCodes.codeHash, hashRecoveryCode(recoveryCode)),
              isNull(sekayiAccountRecoveryCodes.consumedAt),
            ),
          )
          .returning({ accountId: sekayiAccountRecoveryCodes.accountId });

        if (!consumed) {
          throw new WorkersHttpError(401, "This recovery code is invalid or has already been used.");
        }

        const [account] = await tx
          .select()
          .from(sekayiAccounts)
          .where(
            and(
              eq(sekayiAccounts.id, consumed.accountId),
              eq(sekayiAccounts.status, "active"),
            ),
          )
          .limit(1);

        if (!account) {
          throw new WorkersHttpError(401, "This account is not available for recovery.");
        }

        // Revoke previous sessions and issue a fresh single-use recovery code.
        await tx
          .update(sekayiAccountSessions)
          .set({ revokedAt: new Date() })
          .where(
            and(
              eq(sekayiAccountSessions.accountId, account.id),
              isNull(sekayiAccountSessions.revokedAt),
            ),
          );

        await tx.insert(sekayiAccountRecoveryCodes).values({
          accountId: account.id,
          codeHash: nextRecoveryHash,
        });

        const roles = await tx
          .select({ role: sekayiAccountRoles.role })
          .from(sekayiAccountRoles)
          .where(
            and(
              eq(sekayiAccountRoles.accountId, account.id),
              eq(sekayiAccountRoles.status, "active"),
            ),
          );

        await tx.insert(workersAuditEvents).values({
          accountActorId: account.id,
          action: "account.recovered",
          subjectType: "sekayi_account",
          subjectId: account.publicId,
          metadata: {},
        });

        return { account, roles: roles.map((item) => item.role) };
      });

      const expiresAt = await createAccountSession(recovered.account.id, res, req);
      res.json({
        account: {
          publicId: recovered.account.publicId,
          roles: recovered.roles,
        },
        recoveryCode: nextRecoveryCode,
        sessionExpiresAt: expiresAt.toISOString(),
      });
    } catch (error) {
      handleWorkersError(req, res, error);
    }
  },
);

router.post(
  "/workers/account/logout",
  requireSameOriginWorkersRequest,
  async (req, res) => {
    try {
      const token = sessionTokenFromRequest(req);
      if (token) {
        await db
          .update(sekayiAccountSessions)
          .set({ revokedAt: new Date() })
          .where(
            and(
              eq(sekayiAccountSessions.tokenHash, hashSessionToken(token)),
              isNull(sekayiAccountSessions.revokedAt),
            ),
          );
      }
      clearSessionCookie(res, req);
      res.sendStatus(204);
    } catch (error) {
      handleWorkersError(req, res, error);
    }
  },
);

// ---------------------------------------------------------------------------
// 2. Public Discovery (strictly published providers & public fields only)
// ---------------------------------------------------------------------------

router.get("/workers/categories", async (req, res) => {
  try {
    await ensureWorkersReferenceData();
    const [categories, subcategories] = await Promise.all([
      db
        .select()
        .from(workersCategories)
        .where(eq(workersCategories.active, true))
        .orderBy(asc(workersCategories.displayOrder)),
      db
        .select()
        .from(workersSubcategories)
        .where(eq(workersSubcategories.active, true))
        .orderBy(asc(workersSubcategories.displayOrder), asc(workersSubcategories.name)),
    ]);

    const subsByCategory = new Map<number, typeof subcategories>();
    for (const sub of subcategories) {
      const list = subsByCategory.get(sub.categoryId) ?? [];
      list.push(sub);
      subsByCategory.set(sub.categoryId, list);
    }

    res.json(
      categories.map((category) => ({
        id: category.slug,
        numericId: category.id,
        name: category.name,
        displayOrder: category.displayOrder,
        subcategories: (subsByCategory.get(category.id) ?? []).map((sub) => ({
          id: sub.id,
          slug: sub.slug,
          name: sub.name,
        })),
      })),
    );
  } catch (error) {
    handleWorkersError(req, res, error);
  }
});

router.get("/workers/locations", async (req, res) => {
  try {
    await ensureWorkersReferenceData();
    const rows = await db
      .select()
      .from(workersLocations)
      .where(eq(workersLocations.active, true))
      .orderBy(asc(workersLocations.id));

    res.json(
      rows.map((loc) => ({
        id: loc.id,
        parentId: loc.parentId,
        slug: loc.slug,
        name: loc.name,
        locationType: loc.locationType,
        countryCode: loc.countryCode,
      })),
    );
  } catch (error) {
    handleWorkersError(req, res, error);
  }
});

router.get("/workers/providers", async (req, res) => {
  try {
    await ensureWorkersReferenceData();
    const query = ListProvidersQuery.parse(req.query);
    const categoryFilter = query.categoryId?.toLowerCase() || "";
    let matchingCategoryIds: number[] | null = null;
    if (categoryFilter) {
      const categories = await db
        .select({
          id: workersCategories.id,
          slug: workersCategories.slug,
          name: workersCategories.name,
        })
        .from(workersCategories);
      matchingCategoryIds = categories
        .filter(
          (category) =>
            category.slug.toLowerCase() === categoryFilter ||
            category.name.toLowerCase() === categoryFilter,
        )
        .map((category) => category.id);
      if (!matchingCategoryIds.length) {
        res.set("X-Total-Count", "0");
        res.json([]);
        return;
      }
    }

    const providerConditions = [eq(workersProviders.status, "published")];
    if (matchingCategoryIds) {
      providerConditions.push(
        inArray(
          workersProviders.id,
          db
            .selectDistinct({ providerId: workersProviderSkills.providerId })
            .from(workersProviderSkills)
            .where(inArray(workersProviderSkills.categoryId, matchingCategoryIds)),
        ),
      );
    }
    if (query.subcategoryId !== undefined) {
      const subcategoryConditions = [
        eq(workersSubcategories.id, query.subcategoryId),
        eq(workersSubcategories.active, true),
        eq(workersProviderSkills.categoryId, workersSubcategories.categoryId),
      ];
      if (matchingCategoryIds) {
        subcategoryConditions.push(
          inArray(workersSubcategories.categoryId, matchingCategoryIds),
        );
      }
      providerConditions.push(
        inArray(
          workersProviders.id,
          db
            .selectDistinct({ providerId: workersProviderSkills.providerId })
            .from(workersProviderSkills)
            .innerJoin(
              workersSubcategories,
              eq(workersProviderSkills.subcategoryId, workersSubcategories.id),
            )
            .where(and(...subcategoryConditions)),
        ),
      );
    }
    const providerWhere = and(...providerConditions);

    // With no filters, the database can safely count and page the published
    // directory before related public data is hydrated. Category IDs are also
    // safely narrowed in SQL; text and location filters stay in application
    // code because their exact matching depends on hydrated values and
    // JavaScript substring semantics.
    if (!query.search && !query.location) {
      const [countRows, providerRows] = await Promise.all([
        db
          .select({ total: count() })
          .from(workersProviders)
          .where(providerWhere),
        db
          .select()
          .from(workersProviders)
          .where(providerWhere)
          .orderBy(desc(workersProviders.updatedAt), desc(workersProviders.id))
          .limit(query.limit)
          .offset(query.offset),
      ]);
      const hydratedPage = await hydratePublicProviders(providerRows);
      res.set("X-Total-Count", String(Number(countRows[0]?.total ?? 0)));
      res.json(hydratedPage);
      return;
    }

    const publishedProviders = await db
      .select()
      .from(workersProviders)
      .where(providerWhere)
      .orderBy(desc(workersProviders.updatedAt), desc(workersProviders.id));

    const hydrated = await hydratePublicProviders(publishedProviders);

    // Resolve location hierarchy descendants when filtering by location (e.g. Harare matches suburbs)
    let allowedLocationNames: Set<string> | null = null;
    if (query.location) {
      const allLocations = await db
        .select()
        .from(workersLocations)
        .where(eq(workersLocations.active, true));
      const term = query.location.toLowerCase();
      const matched = allLocations.filter(
        (loc) =>
          loc.slug.toLowerCase() === term ||
          loc.name.toLowerCase() === term ||
          loc.name.toLowerCase().includes(term),
      );
      if (matched.length) {
        const ids = new Set<number>(matched.map((loc) => loc.id));
        let expanded = true;
        while (expanded) {
          expanded = false;
          for (const loc of allLocations) {
            if (loc.parentId && ids.has(loc.parentId) && !ids.has(loc.id)) {
              ids.add(loc.id);
              expanded = true;
            }
          }
        }
        allowedLocationNames = new Set(
          allLocations.filter((loc) => ids.has(loc.id)).map((loc) => loc.name.toLowerCase()),
        );
      } else {
        allowedLocationNames = new Set([term]);
      }
    }

    const searchTerm = query.search || "";

    const filtered = hydrated.filter((provider) => {
      if (categoryFilter) {
        const hasCat = provider.skills.some(
          (skill) =>
            skill.categoryId.toLowerCase() === categoryFilter ||
            skill.categoryName.toLowerCase() === categoryFilter,
        );
        if (!hasCat) return false;
      }

      if (allowedLocationNames) {
        const providerLocs = [
          provider.generalLocation,
          provider.primaryLocation,
          ...provider.serviceAreas,
        ]
          .filter(Boolean)
          .map((value) => value.toLowerCase());
        const matchesLoc = providerLocs.some(
          (loc) =>
            allowedLocationNames!.has(loc) ||
            Array.from(allowedLocationNames!).some((allowed) => loc.includes(allowed)),
        );
        if (!matchesLoc) return false;
      }

      if (!matchesPublicProviderSearch(provider, searchTerm)) return false;

      return true;
    });

    const total = filtered.length;
    const page = filtered.slice(query.offset, query.offset + query.limit);
    res.set("X-Total-Count", String(total));
    res.json(page);
  } catch (error) {
    handleWorkersError(req, res, error);
  }
});

router.get("/workers/providers/:providerId", async (req, res) => {
  try {
    const providerId = paramString(req.params.providerId);
    if (!UUID_PATTERN.test(providerId)) {
      res.status(404).json({ error: "Provider profile not found." });
      return;
    }
    await ensureWorkersReferenceData();
    const [provider] = await db
      .select()
      .from(workersProviders)
      .where(eq(workersProviders.publicId, providerId))
      .limit(1);
    if (!provider || provider.status !== "published") {
      res.status(404).json({ error: "Provider profile not found." });
      return;
    }

    const [publicProfile] = await hydratePublicProviders([provider]);
    const publishedReviews = process.env.SEKAYI_WORKERS_TRANSACTIONS_ENABLED === "true"
      ? await db
          .select({
            id: workersReviews.id,
            rating: workersReviews.rating,
            comment: workersReviews.comment,
            createdAt: workersReviews.createdAt,
          })
          .from(workersReviews)
          .where(
            and(
              eq(workersReviews.providerId, provider.id),
              eq(workersReviews.status, "published"),
            ),
          )
          .orderBy(desc(workersReviews.createdAt))
          .limit(20)
      : [];

    res.json({
      ...publicProfile,
      reviews: publishedReviews,
    });
  } catch (error) {
    handleWorkersError(req, res, error);
  }
});

// ---------------------------------------------------------------------------
// 3. Provider Ownership, Profile, Skills, Coverage & Verification
// ---------------------------------------------------------------------------

router.get("/workers/me/provider", requireSekayiAccount, async (req, res) => {
  try {
    await ensureWorkersReferenceData();
    const account = req.sekayiAccount!;
    const [provider] = await db
      .select()
      .from(workersProviders)
      .where(eq(workersProviders.ownerAccountId, account.id))
      .limit(1);

    if (!provider) {
      res.status(404).json({ error: "No provider profile exists for this account yet." });
      return;
    }

    const [publicView] = await hydratePublicProviders([provider], {
      includeSkillSubcategoryIds: true,
    });
    const [generalLoc] = provider.generalLocationId
      ? await db
          .select({ slug: workersLocations.slug })
          .from(workersLocations)
          .where(eq(workersLocations.id, provider.generalLocationId))
          .limit(1)
      : [undefined];
    res.json({
      ...publicView,
      status: provider.status,
      submittedAt: provider.submittedAt,
      reviewedAt: provider.reviewedAt,
      generalLocationId: provider.generalLocationId,
      generalLocationSlug: generalLoc?.slug ?? null,
      privatePhone: provider.privatePhone,
      privateEmail: provider.privateEmail,
      publicPhone: provider.publicPhone,
      publicWhatsApp: provider.publicWhatsApp,
      publicContactOptIn: provider.publicContactOptIn,
      publicContactPendingReview: provider.publicContactPendingReview,
      verificationCases: [],
    });
  } catch (error) {
    handleWorkersError(req, res, error);
  }
});

router.post(
  "/workers/me/provider",
  requireSameOriginWorkersRequest,
  requireSekayiAccount,
  providerApplicationCreateLimit,
  async (req, res) => {
    try {
      await ensureWorkersReferenceData();
      const account = req.sekayiAccount!;
      const input = CreateProviderBody.parse(req.body);
      if (input.providerType === "business" && !input.businessName?.trim()) {
        throw new WorkersHttpError(400, "Business name is required for business provider profiles.");
      }
      const publicContactOptIn = input.publicContactOptIn === true;
      const publicPhone = publicContactOptIn
        ? normalizeZimbabweContact(input.publicPhone)
        : null;
      const publicWhatsApp = publicContactOptIn
        ? normalizeZimbabweContact(input.publicWhatsApp)
        : null;
      if (publicContactOptIn && !publicPhone && !publicWhatsApp) {
        throw new WorkersHttpError(400, "Add a phone or WhatsApp number before publishing contact details.");
      }

      const generalLocationId =
        input.generalLocationId || input.generalLocationSlug
          ? await resolveLocationId({
              locationId: input.generalLocationId,
              locationSlug: input.generalLocationSlug,
            })
          : null;

      const creation = await db.transaction(async (tx) => {
        await tx
          .insert(sekayiAccountRoles)
          .values({
            accountId: account.id,
            role: "provider",
            status: "active",
          })
          .onConflictDoNothing({
            target: [sekayiAccountRoles.accountId, sekayiAccountRoles.role],
          });

        const [insertedProvider] = await tx
          .insert(workersProviders)
          .values({
            ownerAccountId: account.id,
            providerType: input.providerType,
            publicName: input.publicName,
            businessName: input.businessName || null,
            introduction: input.introduction,
            businessInformation: input.businessInformation,
            availability: input.availability,
            deliveryModes: input.deliveryModes,
            qualifications: input.qualifications,
            generalLocationId,
            privatePhone: input.privatePhone || null,
            privateEmail: input.privateEmail || null,
            publicPhone,
            publicWhatsApp,
            publicContactOptIn,
            publicContactConsentedAt: publicContactOptIn ? new Date() : null,
            status: "draft",
          })
          .onConflictDoNothing({ target: workersProviders.ownerAccountId })
          .returning();

        if (!insertedProvider) {
          const [existingProvider] = await tx
            .select()
            .from(workersProviders)
            .where(eq(workersProviders.ownerAccountId, account.id))
            .limit(1);
          if (!existingProvider) {
            throw new WorkersHttpError(409, "A provider profile could not be recovered after a repeated submission.");
          }
          return { provider: existingProvider, replayed: true };
        }

        await tx.insert(workersAuditEvents).values({
          accountActorId: account.id,
          action: "provider.created",
          subjectType: "workers_provider",
          subjectId: insertedProvider.publicId,
          metadata: {
            status: "draft",
            providerType: insertedProvider.providerType,
            publicContactOptIn,
          },
        });

        return { provider: insertedProvider, replayed: false };
      });

      const [publicView] = await hydratePublicProviders([creation.provider], {
        includeSkillSubcategoryIds: true,
      });
      res.status(creation.replayed ? 200 : 201).json({
        ...publicView,
        status: creation.provider.status,
        generalLocationId: creation.provider.generalLocationId,
        privatePhone: creation.provider.privatePhone,
        privateEmail: creation.provider.privateEmail,
        publicPhone: creation.provider.publicPhone,
        publicWhatsApp: creation.provider.publicWhatsApp,
        publicContactOptIn: creation.provider.publicContactOptIn,
        publicContactPendingReview: creation.provider.publicContactPendingReview,
        replayed: creation.replayed,
        verificationCases: [],
      });
    } catch (error) {
      handleWorkersError(req, res, error);
    }
  },
);

router.patch(
  "/workers/me/provider",
  requireSameOriginWorkersRequest,
  requireSekayiAccount,
  providerProfileWriteLimit,
  async (req, res) => {
    try {
      await ensureWorkersReferenceData();
      const account = req.sekayiAccount!;
      const provider = await getOwnedProviderOrThrow(account.id);
      const input = UpdateProviderBody.parse(req.body);
      const nextProviderType = input.providerType ?? provider.providerType;
      const nextBusinessName =
        input.businessName !== undefined
          ? input.businessName?.trim() || null
          : provider.businessName;
      if (nextProviderType === "business" && !nextBusinessName) {
        throw new WorkersHttpError(400, "Business name is required for business provider profiles.");
      }
      const publicContactOptIn = input.publicContactOptIn ?? provider.publicContactOptIn;
      const publicPhone = publicContactOptIn
        ? input.publicPhone !== undefined
          ? normalizeZimbabweContact(input.publicPhone)
          : provider.publicPhone
        : null;
      const publicWhatsApp = publicContactOptIn
        ? input.publicWhatsApp !== undefined
          ? normalizeZimbabweContact(input.publicWhatsApp)
          : provider.publicWhatsApp
        : null;
      if (publicContactOptIn && !publicPhone && !publicWhatsApp) {
        throw new WorkersHttpError(400, "Add a phone or WhatsApp number before publishing contact details.");
      }
      const contactValuesChanged =
        publicPhone !== provider.publicPhone ||
        publicWhatsApp !== provider.publicWhatsApp;
      const contactConsentChanged =
        publicContactOptIn !== provider.publicContactOptIn;
      const contactFieldsChanged = contactValuesChanged || contactConsentChanged;
      if (
        contactValuesChanged &&
        publicContactOptIn &&
        input.publicContactOptIn !== true
      ) {
        throw new WorkersHttpError(
          400,
          "Confirm public-contact consent again when changing a contact detail.",
        );
      }

      let nextStatus = provider.status;
      let submittedAt = provider.submittedAt;
      if (input.status && input.status !== provider.status) {
        const allowed = PROVIDER_OWNER_TRANSITIONS[provider.status] ?? [];
        if (!allowed.includes(input.status)) {
          throw new WorkersHttpError(
            400,
            `Cannot change provider status from ${provider.status} to ${input.status}.`,
          );
        }
        nextStatus = input.status;
        if (nextStatus === "pending_review") {
          submittedAt = new Date();
        }
      }
      const contactReviewRequired =
        contactFieldsChanged &&
        publicContactOptIn &&
        (provider.status === "published" || provider.status === "paused");
      if (contactReviewRequired && provider.status === "published") {
        nextStatus = "paused";
      }
      const publicContactPendingReview = publicContactOptIn
        ? contactReviewRequired || provider.publicContactPendingReview
        : false;

      const generalLocationId =
        input.generalLocationId !== undefined || input.generalLocationSlug !== undefined
          ? await resolveLocationId({
              locationId: input.generalLocationId,
              locationSlug: input.generalLocationSlug,
            })
          : provider.generalLocationId;

      const [updated] = await db.transaction(async (tx) => {
        const rows = await tx
          .update(workersProviders)
          .set({
            providerType: nextProviderType,
            publicName: input.publicName ?? provider.publicName,
            businessName: nextBusinessName,
            introduction: input.introduction ?? provider.introduction,
            businessInformation: input.businessInformation ?? provider.businessInformation,
            availability: input.availability ?? provider.availability,
            deliveryModes: input.deliveryModes ?? provider.deliveryModes,
            qualifications: input.qualifications ?? provider.qualifications,
            generalLocationId,
            privatePhone:
              input.privatePhone !== undefined ? input.privatePhone || null : provider.privatePhone,
            privateEmail:
              input.privateEmail !== undefined ? input.privateEmail || null : provider.privateEmail,
            publicPhone,
            publicWhatsApp,
            publicContactOptIn,
            publicContactConsentedAt: publicContactOptIn
              ? contactFieldsChanged
                ? new Date()
                : provider.publicContactConsentedAt
              : null,
            publicContactPendingReview,
            status: nextStatus,
            submittedAt,
            updatedAt: new Date(),
          })
          .where(eq(workersProviders.id, provider.id))
          .returning();

        if (nextStatus !== provider.status) {
          await tx.insert(workersAuditEvents).values({
            accountActorId: account.id,
            action: "provider.status_changed",
            subjectType: "workers_provider",
            subjectId: provider.publicId,
            metadata: { from: provider.status, to: nextStatus },
          });
        }
        if (contactFieldsChanged) {
          await tx.insert(workersAuditEvents).values({
            accountActorId: account.id,
            action: "provider.public_contact_updated",
            subjectType: "workers_provider",
            subjectId: provider.publicId,
            metadata: { optedIn: publicContactOptIn },
          });
        }
        return rows;
      });

      const [publicView] = await hydratePublicProviders([updated], {
        includeSkillSubcategoryIds: true,
      });
      res.json({
        ...publicView,
        status: updated.status,
        submittedAt: updated.submittedAt,
        reviewedAt: updated.reviewedAt,
        generalLocationId: updated.generalLocationId,
        privatePhone: updated.privatePhone,
        privateEmail: updated.privateEmail,
        publicPhone: updated.publicPhone,
        publicWhatsApp: updated.publicWhatsApp,
        publicContactOptIn: updated.publicContactOptIn,
        publicContactPendingReview: updated.publicContactPendingReview,
      });
    } catch (error) {
      handleWorkersError(req, res, error);
    }
  },
);

router.put(
  "/workers/me/provider/skills",
  requireSameOriginWorkersRequest,
  requireSekayiAccount,
  providerSkillsWriteLimit,
  async (req, res) => {
    try {
      await ensureWorkersReferenceData();
      const account = req.sekayiAccount!;
      const provider = await getOwnedProviderOrThrow(account.id);
      const { skills } = ReplaceSkillsBody.parse(req.body);

      const resolved: Array<{
        providerId: number;
        categoryId: number;
        subcategoryId: number | null;
        skillName: string;
        experienceYears: number | null;
      }> = [];
      const seenSkills = new Set<string>();
      for (const item of skills) {
        const categoryId = await resolveCategoryId({
          categoryId: item.categoryId,
          categorySlug: item.categorySlug,
        });
        if (item.subcategoryId !== undefined && item.subcategoryId !== null) {
          const [subcategory] = await db
            .select({ id: workersSubcategories.id })
            .from(workersSubcategories)
            .where(
              and(
                eq(workersSubcategories.id, item.subcategoryId),
                eq(workersSubcategories.categoryId, categoryId),
                eq(workersSubcategories.active, true),
              ),
            )
            .limit(1);
          if (!subcategory) {
            throw new WorkersHttpError(
              400,
              "Select an active subcategory within the selected category.",
            );
          }
        }
        const dedupeKey = `${categoryId}:${item.skillName.toLowerCase()}`;
        if (seenSkills.has(dedupeKey)) continue;
        seenSkills.add(dedupeKey);
        resolved.push({
          providerId: provider.id,
          categoryId,
          subcategoryId: item.subcategoryId ?? null,
          skillName: item.skillName,
          experienceYears: item.experienceYears ?? null,
        });
      }

      await db.transaction(async (tx) => {
        await tx
          .delete(workersProviderSkills)
          .where(eq(workersProviderSkills.providerId, provider.id));
        if (resolved.length) {
          await tx.insert(workersProviderSkills).values(resolved);
        }
      });

      const [publicView] = await hydratePublicProviders([provider], {
        includeSkillSubcategoryIds: true,
      });
      res.json({ skills: publicView.skills });
    } catch (error) {
      handleWorkersError(req, res, error);
    }
  },
);

router.put(
  "/workers/me/provider/service-areas",
  requireSameOriginWorkersRequest,
  requireSekayiAccount,
  providerAreasWriteLimit,
  async (req, res) => {
    try {
      await ensureWorkersReferenceData();
      const account = req.sekayiAccount!;
      const provider = await getOwnedProviderOrThrow(account.id);
      const { areas } = ReplaceServiceAreasBody.parse(req.body);

      const resolved: Array<{
        providerId: number;
        locationId: number;
        coverageType: "primary" | "serves";
      }> = [];
      const seenLocationIds = new Set<number>();
      for (const item of areas) {
        const locationId = await resolveLocationId({
          locationId: item.locationId,
          locationSlug: item.locationSlug,
        });
        if (seenLocationIds.has(locationId)) continue;
        seenLocationIds.add(locationId);
        resolved.push({
          providerId: provider.id,
          locationId,
          coverageType: item.coverageType,
        });
      }

      await db.transaction(async (tx) => {
        await tx
          .delete(workersProviderServiceAreas)
          .where(eq(workersProviderServiceAreas.providerId, provider.id));
        if (resolved.length) {
          await tx.insert(workersProviderServiceAreas).values(resolved);
        }
      });

      const [publicView] = await hydratePublicProviders([provider]);
      res.json({
        serviceAreas: publicView.serviceAreas,
        serviceAreaDetails: publicView.serviceAreaDetails,
      });
    } catch (error) {
      handleWorkersError(req, res, error);
    }
  },
);

router.post(
  "/workers/me/provider/verification-cases",
  requireSameOriginWorkersRequest,
  requireSekayiAccount,
  providerVerificationWriteLimit,
  async (req, res) => {
    try {
      const account = req.sekayiAccount!;
      const provider = await getOwnedProviderOrThrow(account.id);
      const input = CreateVerificationCaseBody.parse(req.body);

      const created = await db.transaction(async (tx) => {
        const [verificationCase] = await tx
          .insert(workersVerificationCases)
          .values({
            providerId: provider.id,
            checkType: input.checkType,
            status: "submitted",
          })
          .returning();

        if (input.evidence.length) {
          await tx.insert(workersVerificationEvidence).values(
            input.evidence.map((ev) => ({
              caseId: verificationCase.id,
              storageReference: ev.storageReference,
              evidenceType: ev.evidenceType,
            })),
          );
        }

        await tx.insert(workersAuditEvents).values({
          accountActorId: account.id,
          action: "verification_case.submitted",
          subjectType: "workers_verification_case",
          subjectId: String(verificationCase.id),
          metadata: { checkType: input.checkType, evidenceCount: input.evidence.length },
        });

        return verificationCase;
      });

      res.status(201).json({
        id: created.id,
        checkType: created.checkType,
        status: created.status,
        submittedAt: created.submittedAt,
      });
    } catch (error) {
      handleWorkersError(req, res, error);
    }
  },
);

// ---------------------------------------------------------------------------
// 4. Customer Service Requests (max 5 providers) & Provider Responses/Quotes
// ---------------------------------------------------------------------------

router.post(
  "/workers/service-requests",
  requireSameOriginWorkersRequest,
  requireSekayiAccount,
  requestCreateLimit,
  async (req, res) => {
    try {
      await ensureWorkersReferenceData();
      const account = req.sekayiAccount!;
      const input = CreateServiceRequestBody.parse(req.body);

      const uniqueIdentifiers = Array.from(new Set(input.recipientProviderIds));
      if (uniqueIdentifiers.length < 1 || uniqueIdentifiers.length > MAX_REQUEST_RECIPIENTS) {
        throw new WorkersHttpError(
          400,
          `Select between 1 and ${MAX_REQUEST_RECIPIENTS} providers for a service request.`,
        );
      }

      if (input.idempotencyKey) {
        const [existing] = await db
          .select()
          .from(workersServiceRequests)
          .where(
            and(
              eq(workersServiceRequests.customerAccountId, account.id),
              eq(workersServiceRequests.idempotencyKey, input.idempotencyKey),
            ),
          )
          .limit(1);
        if (existing) {
          const existingRecipients = await db
            .select({
              recipientId: workersRequestRecipients.id,
              slot: workersRequestRecipients.recipientSlot,
              status: workersRequestRecipients.status,
              providerPublicId: workersProviders.publicId,
              providerName: workersProviders.publicName,
            })
            .from(workersRequestRecipients)
            .innerJoin(workersProviders, eq(workersRequestRecipients.providerId, workersProviders.id))
            .where(eq(workersRequestRecipients.requestId, existing.id))
            .orderBy(asc(workersRequestRecipients.recipientSlot));

          res.status(200).json({
            id: existing.publicId,
            title: existing.title,
            description: existing.description,
            status: existing.status,
            createdAt: existing.createdAt,
            replayed: true,
            recipients: existingRecipients,
          });
          return;
        }
      }

      const [categoryId, locationId] = await Promise.all([
        resolveCategoryId({ categoryId: input.categoryId, categorySlug: input.categorySlug }),
        resolveLocationId({ locationId: input.locationId, locationSlug: input.locationSlug }),
      ]);

      const resolvedProviders: Array<typeof workersProviders.$inferSelect> = [];
      for (const identifier of uniqueIdentifiers) {
        const provider = await findProviderByIdentifier(identifier);
        if (!provider || provider.status !== "published") {
          throw new WorkersHttpError(
            400,
            "All selected providers must be published and available.",
          );
        }
        if (provider.ownerAccountId === account.id) {
          throw new WorkersHttpError(400, "You cannot send a service request to your own provider profile.");
        }
        if (!resolvedProviders.some((p) => p.id === provider.id)) {
          resolvedProviders.push(provider);
        }
      }

      if (resolvedProviders.length > MAX_REQUEST_RECIPIENTS) {
        throw new WorkersHttpError(400, `A service request may target at most ${MAX_REQUEST_RECIPIENTS} providers.`);
      }

      const created = await db.transaction(async (tx) => {
        const [requestRow] = await tx
          .insert(workersServiceRequests)
          .values({
            customerAccountId: account.id,
            categoryId,
            locationId,
            title: input.title,
            description: input.description,
            exactAddress: input.exactAddress || null,
            idempotencyKey: input.idempotencyKey ?? null,
            preferredStartAt: input.preferredStartAt ? new Date(input.preferredStartAt) : null,
            status: "open",
          })
          .returning();

        const insertedRecipients = await tx
          .insert(workersRequestRecipients)
          .values(
            resolvedProviders.map((provider, index) => ({
              requestId: requestRow.id,
              providerId: provider.id,
              recipientSlot: index + 1,
              status: "invited",
            })),
          )
          .returning();

        await tx.insert(workersNotifications).values(
          resolvedProviders.map((provider) => ({
            accountId: provider.ownerAccountId,
            eventType: "service_request.invited",
            title: "New service request",
            message: `You were invited to quote on “${requestRow.title}”.`,
          })),
        );

        await tx.insert(workersAuditEvents).values({
          accountActorId: account.id,
          action: "service_request.created",
          subjectType: "workers_service_request",
          subjectId: requestRow.publicId,
          metadata: { recipientCount: resolvedProviders.length },
        });

        return { requestRow, insertedRecipients };
      });

      res.status(201).json({
        id: created.requestRow.publicId,
        title: created.requestRow.title,
        description: created.requestRow.description,
        status: created.requestRow.status,
        createdAt: created.requestRow.createdAt,
        replayed: false,
        recipients: created.insertedRecipients.map((recipient, idx) => ({
          recipientId: recipient.id,
          slot: recipient.recipientSlot,
          status: recipient.status,
          providerPublicId: resolvedProviders[idx].publicId,
          providerName: resolvedProviders[idx].publicName,
        })),
      });
    } catch (error) {
      handleWorkersError(req, res, error);
    }
  },
);

router.get("/workers/me/service-requests", requireSekayiAccount, async (req, res) => {
  try {
    const account = req.sekayiAccount!;
    const requests = await db
      .select({
        id: workersServiceRequests.id,
        publicId: workersServiceRequests.publicId,
        title: workersServiceRequests.title,
        description: workersServiceRequests.description,
        exactAddress: workersServiceRequests.exactAddress,
        preferredStartAt: workersServiceRequests.preferredStartAt,
        status: workersServiceRequests.status,
        createdAt: workersServiceRequests.createdAt,
        categoryName: workersCategories.name,
        locationName: workersLocations.name,
      })
      .from(workersServiceRequests)
      .innerJoin(workersCategories, eq(workersServiceRequests.categoryId, workersCategories.id))
      .innerJoin(workersLocations, eq(workersServiceRequests.locationId, workersLocations.id))
      .where(eq(workersServiceRequests.customerAccountId, account.id))
      .orderBy(desc(workersServiceRequests.createdAt));

    if (!requests.length) {
      res.json([]);
      return;
    }

    const requestIds = requests.map((item) => item.id);
    const recipients = await db
      .select({
        id: workersRequestRecipients.id,
        requestId: workersRequestRecipients.requestId,
        slot: workersRequestRecipients.recipientSlot,
        status: workersRequestRecipients.status,
        providerPublicId: workersProviders.publicId,
        providerName: workersProviders.publicName,
      })
      .from(workersRequestRecipients)
      .innerJoin(workersProviders, eq(workersRequestRecipients.providerId, workersProviders.id))
      .where(inArray(workersRequestRecipients.requestId, requestIds))
      .orderBy(asc(workersRequestRecipients.recipientSlot));

    const recipientIds = recipients.map((r) => r.id);
    const quotes = recipientIds.length
      ? await db
          .select()
          .from(workersQuotes)
          .where(inArray(workersQuotes.recipientId, recipientIds))
          .orderBy(desc(workersQuotes.version))
      : [];

    const quotesByRecipient = new Map<number, typeof quotes>();
    for (const quote of quotes) {
      const list = quotesByRecipient.get(quote.recipientId) ?? [];
      list.push(quote);
      quotesByRecipient.set(quote.recipientId, list);
    }

    const recipientsByRequest = new Map<number, typeof recipients>();
    for (const rec of recipients) {
      const list = recipientsByRequest.get(rec.requestId) ?? [];
      list.push(rec);
      recipientsByRequest.set(rec.requestId, list);
    }

    res.json(
      requests.map((item) => ({
        id: item.publicId,
        title: item.title,
        description: item.description,
        exactAddress: item.exactAddress,
        preferredStartAt: item.preferredStartAt,
        status: item.status,
        categoryName: item.categoryName,
        locationName: item.locationName,
        createdAt: item.createdAt,
        recipients: (recipientsByRequest.get(item.id) ?? []).map((rec) => ({
          recipientId: rec.id,
          slot: rec.slot,
          status: rec.status,
          providerPublicId: rec.providerPublicId,
          providerName: rec.providerName,
          quotes: (quotesByRecipient.get(rec.id) ?? []).map((q) => ({
            id: q.publicId,
            version: q.version,
            summary: q.summary,
            amount: Number(q.amount),
            currencyCode: q.currencyCode,
            validUntil: q.validUntil,
            status: q.status,
            createdAt: q.createdAt,
          })),
        })),
      })),
    );
  } catch (error) {
    handleWorkersError(req, res, error);
  }
});

router.get("/workers/me/service-requests/:requestId", requireSekayiAccount, async (req, res) => {
  try {
    const account = req.sekayiAccount!;
    const requestPublicId = paramString(req.params.requestId);
    if (!UUID_PATTERN.test(requestPublicId)) {
      res.status(404).json({ error: "Service request not found." });
      return;
    }

    const [requestRow] = await db
      .select({
        id: workersServiceRequests.id,
        publicId: workersServiceRequests.publicId,
        customerAccountId: workersServiceRequests.customerAccountId,
        title: workersServiceRequests.title,
        description: workersServiceRequests.description,
        exactAddress: workersServiceRequests.exactAddress,
        preferredStartAt: workersServiceRequests.preferredStartAt,
        status: workersServiceRequests.status,
        createdAt: workersServiceRequests.createdAt,
        categoryName: workersCategories.name,
        locationName: workersLocations.name,
      })
      .from(workersServiceRequests)
      .innerJoin(workersCategories, eq(workersServiceRequests.categoryId, workersCategories.id))
      .innerJoin(workersLocations, eq(workersServiceRequests.locationId, workersLocations.id))
      .where(eq(workersServiceRequests.publicId, requestPublicId))
      .limit(1);

    if (!requestRow || requestRow.customerAccountId !== account.id) {
      res.status(404).json({ error: "Service request not found." });
      return;
    }

    const recipients = await db
      .select({
        id: workersRequestRecipients.id,
        slot: workersRequestRecipients.recipientSlot,
        status: workersRequestRecipients.status,
        providerPublicId: workersProviders.publicId,
        providerName: workersProviders.publicName,
      })
      .from(workersRequestRecipients)
      .innerJoin(workersProviders, eq(workersRequestRecipients.providerId, workersProviders.id))
      .where(eq(workersRequestRecipients.requestId, requestRow.id))
      .orderBy(asc(workersRequestRecipients.recipientSlot));

    const recipientIds = recipients.map((r) => r.id);
    const quotes = recipientIds.length
      ? await db
          .select()
          .from(workersQuotes)
          .where(inArray(workersQuotes.recipientId, recipientIds))
          .orderBy(desc(workersQuotes.version))
      : [];

    res.json({
      id: requestRow.publicId,
      title: requestRow.title,
      description: requestRow.description,
      exactAddress: requestRow.exactAddress,
      preferredStartAt: requestRow.preferredStartAt,
      status: requestRow.status,
      categoryName: requestRow.categoryName,
      locationName: requestRow.locationName,
      createdAt: requestRow.createdAt,
      recipients: recipients.map((rec) => ({
        recipientId: rec.id,
        slot: rec.slot,
        status: rec.status,
        providerPublicId: rec.providerPublicId,
        providerName: rec.providerName,
        quotes: quotes
          .filter((q) => q.recipientId === rec.id)
          .map((q) => ({
            id: q.publicId,
            version: q.version,
            summary: q.summary,
            amount: Number(q.amount),
            currencyCode: q.currencyCode,
            validUntil: q.validUntil,
            status: q.status,
            createdAt: q.createdAt,
          })),
      })),
    });
  } catch (error) {
    handleWorkersError(req, res, error);
  }
});

router.get("/workers/me/provider/requests", requireSekayiAccount, async (req, res) => {
  try {
    const account = req.sekayiAccount!;
    const provider = await getOwnedProviderOrThrow(account.id);

    // Note: exactAddress is intentionally omitted until a booking is confirmed.
    const rows = await db
      .select({
        recipientId: workersRequestRecipients.id,
        recipientStatus: workersRequestRecipients.status,
        requestPublicId: workersServiceRequests.publicId,
        title: workersServiceRequests.title,
        description: workersServiceRequests.description,
        preferredStartAt: workersServiceRequests.preferredStartAt,
        requestStatus: workersServiceRequests.status,
        createdAt: workersServiceRequests.createdAt,
        categoryName: workersCategories.name,
        locationName: workersLocations.name,
      })
      .from(workersRequestRecipients)
      .innerJoin(
        workersServiceRequests,
        eq(workersRequestRecipients.requestId, workersServiceRequests.id),
      )
      .innerJoin(workersCategories, eq(workersServiceRequests.categoryId, workersCategories.id))
      .innerJoin(workersLocations, eq(workersServiceRequests.locationId, workersLocations.id))
      .where(eq(workersRequestRecipients.providerId, provider.id))
      .orderBy(desc(workersServiceRequests.createdAt));

    const recipientIds = rows.map((row) => row.recipientId);
    const quotes = recipientIds.length
      ? await db
          .select()
          .from(workersQuotes)
          .where(inArray(workersQuotes.recipientId, recipientIds))
          .orderBy(desc(workersQuotes.version))
      : [];

    res.json(
      rows.map((row) => ({
        requestId: row.requestPublicId,
        recipientId: row.recipientId,
        recipientStatus: row.recipientStatus,
        requestStatus: row.requestStatus,
        title: row.title,
        description: row.description,
        categoryName: row.categoryName,
        generalLocation: row.locationName,
        preferredStartAt: row.preferredStartAt,
        createdAt: row.createdAt,
        quotes: quotes
          .filter((q) => q.recipientId === row.recipientId)
          .map((q) => ({
            id: q.publicId,
            version: q.version,
            summary: q.summary,
            amount: Number(q.amount),
            currencyCode: q.currencyCode,
            validUntil: q.validUntil,
            status: q.status,
            createdAt: q.createdAt,
          })),
      })),
    );
  } catch (error) {
    handleWorkersError(req, res, error);
  }
});

router.post(
  "/workers/me/provider/requests/:requestId/decline",
  requireSameOriginWorkersRequest,
  requireSekayiAccount,
  async (req, res) => {
    try {
      const account = req.sekayiAccount!;
      const provider = await getOwnedProviderOrThrow(account.id);
      const requestPublicId = paramString(req.params.requestId);
      if (!UUID_PATTERN.test(requestPublicId)) {
        res.status(404).json({ error: "Service request not found." });
        return;
      }

      const result = await db.transaction(async (tx) => {
        const [target] = await tx
          .select({
            recipientId: workersRequestRecipients.id,
            requestId: workersRequestRecipients.requestId,
          })
          .from(workersRequestRecipients)
          .innerJoin(
            workersServiceRequests,
            eq(workersRequestRecipients.requestId, workersServiceRequests.id),
          )
          .where(
            and(
              eq(workersServiceRequests.publicId, requestPublicId),
              eq(workersRequestRecipients.providerId, provider.id),
            ),
          )
          .limit(1);

        if (!target) {
          throw new WorkersHttpError(404, "Service request not found.");
        }

        // Serialize declines with quote acceptance on the same request row.
        const lockedResult = await tx.execute(
          sql`SELECT status FROM workers_service_requests WHERE id = ${target.requestId} FOR UPDATE`,
        );
        const lockedRequest = lockedResult.rows[0] as { status: string } | undefined;
        if (!lockedRequest) {
          throw new WorkersHttpError(404, "Service request not found.");
        }
        if (lockedRequest.status !== "open" && lockedRequest.status !== "quoted") {
          throw new WorkersHttpError(409, "This service request is already closed or booked.");
        }

        await tx
          .update(workersRequestRecipients)
          .set({ status: "declined", respondedAt: new Date() })
          .where(eq(workersRequestRecipients.id, target.recipientId));

        await tx
          .update(workersQuotes)
          .set({ status: "withdrawn", updatedAt: new Date() })
          .where(
            and(
              eq(workersQuotes.recipientId, target.recipientId),
              eq(workersQuotes.status, "sent"),
            ),
          );

        return { status: "declined" as const };
      });

      res.json(result);
    } catch (error) {
      handleWorkersError(req, res, error);
    }
  },
);

router.post(
  "/workers/me/provider/requests/:requestId/quotes",
  requireSameOriginWorkersRequest,
  requireSekayiAccount,
  quoteCreateLimit,
  async (req, res) => {
    try {
      const account = req.sekayiAccount!;
      const provider = await getOwnedProviderOrThrow(account.id);
      const requestPublicId = paramString(req.params.requestId);
      if (!UUID_PATTERN.test(requestPublicId)) {
        res.status(404).json({ error: "Service request not found." });
        return;
      }
      const input = CreateQuoteBody.parse(req.body);

      const created = await db.transaction(async (tx) => {
        const [target] = await tx
          .select({
            recipientId: workersRequestRecipients.id,
            requestId: workersServiceRequests.id,
            requestTitle: workersServiceRequests.title,
            customerAccountId: workersServiceRequests.customerAccountId,
          })
          .from(workersRequestRecipients)
          .innerJoin(
            workersServiceRequests,
            eq(workersRequestRecipients.requestId, workersServiceRequests.id),
          )
          .where(
            and(
              eq(workersServiceRequests.publicId, requestPublicId),
              eq(workersRequestRecipients.providerId, provider.id),
            ),
          )
          .limit(1);

        if (!target) {
          throw new WorkersHttpError(404, "Service request not found.");
        }

        // Quote acceptance, provider decline, and quote submission serialize on this row.
        const lockedResult = await tx.execute(
          sql`SELECT status FROM workers_service_requests WHERE id = ${target.requestId} FOR UPDATE`,
        );
        const lockedRequest = lockedResult.rows[0] as { status: string } | undefined;
        if (!lockedRequest) {
          throw new WorkersHttpError(404, "Service request not found.");
        }
        if (lockedRequest.status !== "open" && lockedRequest.status !== "quoted") {
          throw new WorkersHttpError(409, "This service request is no longer accepting quotations.");
        }

        const [recipient] = await tx
          .select({ status: workersRequestRecipients.status })
          .from(workersRequestRecipients)
          .where(
            and(
              eq(workersRequestRecipients.id, target.recipientId),
              eq(workersRequestRecipients.requestId, target.requestId),
              eq(workersRequestRecipients.providerId, provider.id),
            ),
          )
          .limit(1);
        if (!recipient) {
          throw new WorkersHttpError(404, "Service request not found.");
        }
        if (recipient.status === "declined" || recipient.status === "withdrawn") {
          throw new WorkersHttpError(409, "This provider is no longer eligible to quote on this request.");
        }

        const priorQuotes = await tx
          .select({ id: workersQuotes.id, version: workersQuotes.version, status: workersQuotes.status })
          .from(workersQuotes)
          .where(eq(workersQuotes.recipientId, target.recipientId))
          .orderBy(desc(workersQuotes.version));

        const nextVersion = (priorQuotes[0]?.version ?? 0) + 1;
        if (priorQuotes.some((q) => q.status === "sent")) {
          await tx
            .update(workersQuotes)
            .set({ status: "superseded", updatedAt: new Date() })
            .where(
              and(
                eq(workersQuotes.recipientId, target.recipientId),
                eq(workersQuotes.status, "sent"),
              ),
            );
        }

        const [quote] = await tx
          .insert(workersQuotes)
          .values({
            recipientId: target.recipientId,
            version: nextVersion,
            summary: input.summary,
            amount: input.amount.toFixed(2),
            currencyCode: input.currencyCode,
            validUntil: input.validUntil ? new Date(input.validUntil) : null,
            status: "sent",
          })
          .returning();

        if (input.items.length) {
          await tx.insert(workersQuoteItems).values(
            input.items.map((item) => ({
              quoteId: quote.id,
              description: item.description,
              quantity: item.quantity.toFixed(2),
              unitAmount: item.unitAmount.toFixed(2),
            })),
          );
        }

        await tx
          .update(workersRequestRecipients)
          .set({ status: "quoted", respondedAt: new Date() })
          .where(eq(workersRequestRecipients.id, target.recipientId));

        if (lockedRequest.status === "open") {
          await tx
            .update(workersServiceRequests)
            .set({ status: "quoted", updatedAt: new Date() })
            .where(eq(workersServiceRequests.id, target.requestId));
        }

        await tx.insert(workersNotifications).values({
          accountId: target.customerAccountId,
          eventType: "quote.received",
          title: "Quotation received",
          message: `${provider.publicName} sent a quotation for “${target.requestTitle}”.`,
        });

        await tx.insert(workersAuditEvents).values({
          accountActorId: account.id,
          action: "quote.submitted",
          subjectType: "workers_quote",
          subjectId: quote.publicId,
          metadata: { version: quote.version, currencyCode: quote.currencyCode },
        });

        return quote;
      });

      res.status(201).json({
        id: created.publicId,
        version: created.version,
        summary: created.summary,
        amount: Number(created.amount),
        currencyCode: created.currencyCode,
        validUntil: created.validUntil,
        status: created.status,
        createdAt: created.createdAt,
      });
    } catch (error) {
      handleWorkersError(req, res, error);
    }
  },
);

// ---------------------------------------------------------------------------
// 5. Quote Acceptance -> Atomic Booking & Guarded Status Transitions
// ---------------------------------------------------------------------------

router.post(
  "/workers/service-requests/:requestId/quotes/:quoteId/accept",
  requireSameOriginWorkersRequest,
  requireSekayiAccount,
  async (req, res) => {
    try {
      const account = req.sekayiAccount!;
      const requestPublicId = paramString(req.params.requestId);
      const quotePublicId = paramString(req.params.quoteId);
      if (!UUID_PATTERN.test(requestPublicId) || !UUID_PATTERN.test(quotePublicId)) {
        res.status(404).json({ error: "Service request or quotation not found." });
        return;
      }
      const input = AcceptQuoteBody.parse(req.body ?? {});

      const booking = await db.transaction(async (tx) => {
        // Lock the request row to serialize concurrent quote acceptance attempts.
        const lockedResult = await tx.execute(
          sql`SELECT id, customer_account_id, status, title FROM workers_service_requests WHERE public_id = ${requestPublicId} FOR UPDATE`,
        );
        const lockedRequest = lockedResult.rows[0] as
          | { id: number; customer_account_id: number; status: string; title: string }
          | undefined;

        if (!lockedRequest || lockedRequest.customer_account_id !== account.id) {
          throw new WorkersHttpError(404, "Service request not found.");
        }
        if (lockedRequest.status === "booked") {
          throw new WorkersHttpError(409, "A quotation has already been accepted for this request.");
        }
        if (lockedRequest.status === "cancelled" || lockedRequest.status === "closed") {
          throw new WorkersHttpError(409, "This service request is closed.");
        }

        const [quoteRow] = await tx
          .select({
            quoteId: workersQuotes.id,
            quotePublicId: workersQuotes.publicId,
            quoteStatus: workersQuotes.status,
            validUntil: workersQuotes.validUntil,
            recipientStatus: workersRequestRecipients.status,
            providerId: workersRequestRecipients.providerId,
            providerOwnerAccountId: workersProviders.ownerAccountId,
          })
          .from(workersQuotes)
          .innerJoin(
            workersRequestRecipients,
            eq(workersQuotes.recipientId, workersRequestRecipients.id),
          )
          .innerJoin(workersProviders, eq(workersRequestRecipients.providerId, workersProviders.id))
          .where(
            and(
              eq(workersQuotes.publicId, quotePublicId),
              eq(workersRequestRecipients.requestId, lockedRequest.id),
            ),
          )
          .limit(1);

        if (!quoteRow) {
          throw new WorkersHttpError(404, "Quotation not found for this service request.");
        }
        if (quoteRow.recipientStatus === "declined" || quoteRow.recipientStatus === "withdrawn") {
          throw new WorkersHttpError(409, "This provider is no longer available for this request.");
        }
        if (quoteRow.quoteStatus !== "sent") {
          throw new WorkersHttpError(409, "Only an active quotation can be accepted.");
        }
        if (quoteRow.validUntil && quoteRow.validUntil <= new Date()) {
          await tx
            .update(workersQuotes)
            .set({ status: "expired", updatedAt: new Date() })
            .where(
              and(
                eq(workersQuotes.id, quoteRow.quoteId),
                eq(workersQuotes.status, "sent"),
              ),
            );
          return { expired: true as const };
        }

        const allRecipients = await tx
          .select({ id: workersRequestRecipients.id })
          .from(workersRequestRecipients)
          .where(eq(workersRequestRecipients.requestId, lockedRequest.id));
        const allRecipientIds = allRecipients.map((r) => r.id);

        await tx
          .update(workersQuotes)
          .set({ status: "accepted", updatedAt: new Date() })
          .where(eq(workersQuotes.id, quoteRow.quoteId));

        if (allRecipientIds.length) {
          await tx
            .update(workersQuotes)
            .set({ status: "declined", updatedAt: new Date() })
            .where(
              and(
                inArray(workersQuotes.recipientId, allRecipientIds),
                ne(workersQuotes.id, quoteRow.quoteId),
                eq(workersQuotes.status, "sent"),
              ),
            );
        }

        await tx
          .update(workersServiceRequests)
          .set({ status: "booked", updatedAt: new Date() })
          .where(eq(workersServiceRequests.id, lockedRequest.id));

        const [createdBooking] = await tx
          .insert(workersBookings)
          .values({
            requestId: lockedRequest.id,
            quoteId: quoteRow.quoteId,
            providerId: quoteRow.providerId,
            customerAccountId: account.id,
            status: "confirmed",
            scheduledStartAt: input.scheduledStartAt ? new Date(input.scheduledStartAt) : null,
            serviceTimezone: "Africa/Harare",
          })
          .returning();

        await tx.insert(workersNotifications).values({
          accountId: quoteRow.providerOwnerAccountId,
          eventType: "booking.confirmed",
          title: "Quotation accepted",
          message: `Your quotation for “${lockedRequest.title}” was accepted and confirmed as a booking.`,
        });

        await tx.insert(workersAuditEvents).values({
          accountActorId: account.id,
          action: "booking.confirmed",
          subjectType: "workers_booking",
          subjectId: createdBooking.publicId,
          metadata: { requestId: requestPublicId, quoteId: quotePublicId },
        });

        return createdBooking;
      });

      if ("expired" in booking) {
        res.status(409).json({ error: "This quotation has expired." });
        return;
      }

      res.status(201).json({
        id: booking.publicId,
        status: booking.status,
        scheduledStartAt: booking.scheduledStartAt,
        serviceTimezone: booking.serviceTimezone,
        createdAt: booking.createdAt,
      });
    } catch (error) {
      handleWorkersError(req, res, error);
    }
  },
);

router.get("/workers/me/bookings", requireSekayiAccount, async (req, res) => {
  try {
    const account = req.sekayiAccount!;
    const rows = await db
      .select({
        id: workersBookings.id,
        publicId: workersBookings.publicId,
        status: workersBookings.status,
        scheduledStartAt: workersBookings.scheduledStartAt,
        serviceTimezone: workersBookings.serviceTimezone,
        completedAt: workersBookings.completedAt,
        createdAt: workersBookings.createdAt,
        requestTitle: workersServiceRequests.title,
        locationName: workersLocations.name,
        quoteAmount: workersQuotes.amount,
        quoteCurrency: workersQuotes.currencyCode,
        providerPublicId: workersProviders.publicId,
        providerName: workersProviders.publicName,
        providerContactPhone: workersProviders.privatePhone,
      })
      .from(workersBookings)
      .innerJoin(workersServiceRequests, eq(workersBookings.requestId, workersServiceRequests.id))
      .innerJoin(workersLocations, eq(workersServiceRequests.locationId, workersLocations.id))
      .innerJoin(workersQuotes, eq(workersBookings.quoteId, workersQuotes.id))
      .innerJoin(workersProviders, eq(workersBookings.providerId, workersProviders.id))
      .where(eq(workersBookings.customerAccountId, account.id))
      .orderBy(desc(workersBookings.createdAt));

    const bookingIds = rows.map((row) => row.id);
    const reviews = bookingIds.length
      ? await db
          .select({ bookingId: workersReviews.bookingId, rating: workersReviews.rating, status: workersReviews.status })
          .from(workersReviews)
          .where(inArray(workersReviews.bookingId, bookingIds))
      : [];
    const reviewByBooking = new Map(reviews.map((r) => [r.bookingId, r]));

    res.json(
      rows.map((row) => ({
        id: row.publicId,
        status: row.status,
        scheduledStartAt: row.scheduledStartAt,
        serviceTimezone: row.serviceTimezone,
        completedAt: row.completedAt,
        createdAt: row.createdAt,
        requestTitle: row.requestTitle,
        locationName: row.locationName,
        amount: Number(row.quoteAmount),
        currencyCode: row.quoteCurrency,
        providerPublicId: row.providerPublicId,
        providerName: row.providerName,
        // Contact phone is revealed only for confirmed bookings so the customer can initiate contact.
        providerContactPhone: row.status === "confirmed" ? row.providerContactPhone : null,
        review: reviewByBooking.get(row.id) ?? null,
      })),
    );
  } catch (error) {
    handleWorkersError(req, res, error);
  }
});

router.get("/workers/me/provider/bookings", requireSekayiAccount, async (req, res) => {
  try {
    const account = req.sekayiAccount!;
    const provider = await getOwnedProviderOrThrow(account.id);

    const rows = await db
      .select({
        publicId: workersBookings.publicId,
        status: workersBookings.status,
        scheduledStartAt: workersBookings.scheduledStartAt,
        serviceTimezone: workersBookings.serviceTimezone,
        completedAt: workersBookings.completedAt,
        createdAt: workersBookings.createdAt,
        requestTitle: workersServiceRequests.title,
        requestDescription: workersServiceRequests.description,
        exactAddress: workersServiceRequests.exactAddress,
        locationName: workersLocations.name,
        quoteAmount: workersQuotes.amount,
        quoteCurrency: workersQuotes.currencyCode,
      })
      .from(workersBookings)
      .innerJoin(workersServiceRequests, eq(workersBookings.requestId, workersServiceRequests.id))
      .innerJoin(workersLocations, eq(workersServiceRequests.locationId, workersLocations.id))
      .innerJoin(workersQuotes, eq(workersBookings.quoteId, workersQuotes.id))
      .where(eq(workersBookings.providerId, provider.id))
      .orderBy(desc(workersBookings.createdAt));

    res.json(
      rows.map((row) => ({
        id: row.publicId,
        status: row.status,
        scheduledStartAt: row.scheduledStartAt,
        serviceTimezone: row.serviceTimezone,
        completedAt: row.completedAt,
        createdAt: row.createdAt,
        requestTitle: row.requestTitle,
        requestDescription: row.requestDescription,
        locationName: row.locationName,
        exactAddress: row.exactAddress,
        amount: Number(row.quoteAmount),
        currencyCode: row.quoteCurrency,
      })),
    );
  } catch (error) {
    handleWorkersError(req, res, error);
  }
});

router.patch(
  "/workers/me/bookings/:bookingId/status",
  requireSameOriginWorkersRequest,
  requireSekayiAccount,
  async (req, res) => {
    try {
      const account = req.sekayiAccount!;
      const bookingPublicId = paramString(req.params.bookingId);
      if (!UUID_PATTERN.test(bookingPublicId)) {
        res.status(404).json({ error: "Booking not found." });
        return;
      }
      const { status: nextStatus } = UpdateBookingStatusBody.parse(req.body);

      const updated = await db.transaction(async (tx) => {
        const [booking] = await tx
          .select({
            id: workersBookings.id,
            publicId: workersBookings.publicId,
            status: workersBookings.status,
            customerAccountId: workersBookings.customerAccountId,
            providerOwnerAccountId: workersProviders.ownerAccountId,
          })
          .from(workersBookings)
          .innerJoin(workersProviders, eq(workersBookings.providerId, workersProviders.id))
          .where(eq(workersBookings.publicId, bookingPublicId))
          .limit(1);

        if (!booking || booking.customerAccountId !== account.id) {
          throw new WorkersHttpError(404, "Booking not found.");
        }
        const allowed = BOOKING_CUSTOMER_TRANSITIONS[booking.status] ?? [];
        if (!allowed.includes(nextStatus)) {
          throw new WorkersHttpError(
            400,
            `Cannot change booking status from ${booking.status} to ${nextStatus}.`,
          );
        }

        const [row] = await tx
          .update(workersBookings)
          .set({
            status: nextStatus,
            completedAt: nextStatus === "completed" ? new Date() : undefined,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(workersBookings.id, booking.id),
              eq(workersBookings.status, booking.status),
            ),
          )
          .returning();
        if (!row) {
          throw new WorkersHttpError(
            409,
            "The booking status changed while this update was being processed. Refresh and try again.",
          );
        }

        await tx.insert(workersNotifications).values({
          accountId: booking.providerOwnerAccountId,
          eventType: "booking.status_changed",
          title: "Booking status updated",
          message: `A customer updated a booking to ${nextStatus.replace("_", " ")}.`,
        });

        await tx.insert(workersAuditEvents).values({
          accountActorId: account.id,
          action: "booking.status_changed",
          subjectType: "workers_booking",
          subjectId: booking.publicId,
          metadata: { actor: "customer", from: booking.status, to: nextStatus },
        });

        return row;
      });

      res.json({
        id: updated.publicId,
        status: updated.status,
        completedAt: updated.completedAt,
      });
    } catch (error) {
      handleWorkersError(req, res, error);
    }
  },
);

router.patch(
  "/workers/me/provider/bookings/:bookingId/status",
  requireSameOriginWorkersRequest,
  requireSekayiAccount,
  async (req, res) => {
    try {
      const account = req.sekayiAccount!;
      const provider = await getOwnedProviderOrThrow(account.id);
      const bookingPublicId = paramString(req.params.bookingId);
      if (!UUID_PATTERN.test(bookingPublicId)) {
        res.status(404).json({ error: "Booking not found." });
        return;
      }
      const { status: nextStatus } = UpdateBookingStatusBody.parse(req.body);

      const updated = await db.transaction(async (tx) => {
        const [booking] = await tx
          .select()
          .from(workersBookings)
          .where(
            and(
              eq(workersBookings.publicId, bookingPublicId),
              eq(workersBookings.providerId, provider.id),
            ),
          )
          .limit(1);

        if (!booking) {
          throw new WorkersHttpError(404, "Booking not found.");
        }
        const allowed = BOOKING_PROVIDER_TRANSITIONS[booking.status] ?? [];
        if (!allowed.includes(nextStatus)) {
          throw new WorkersHttpError(
            400,
            `Cannot change booking status from ${booking.status} to ${nextStatus}.`,
          );
        }

        const [row] = await tx
          .update(workersBookings)
          .set({
            status: nextStatus,
            completedAt: nextStatus === "completed" ? new Date() : undefined,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(workersBookings.id, booking.id),
              eq(workersBookings.status, booking.status),
            ),
          )
          .returning();
        if (!row) {
          throw new WorkersHttpError(
            409,
            "The booking status changed while this update was being processed. Refresh and try again.",
          );
        }

        await tx.insert(workersNotifications).values({
          accountId: booking.customerAccountId,
          eventType: "booking.status_changed",
          title: "Booking status updated",
          message: `${provider.publicName} updated your booking to ${nextStatus.replace("_", " ")}.`,
        });

        await tx.insert(workersAuditEvents).values({
          accountActorId: account.id,
          action: "booking.status_changed",
          subjectType: "workers_booking",
          subjectId: booking.publicId,
          metadata: { actor: "provider", from: booking.status, to: nextStatus },
        });

        return row;
      });

      res.json({
        id: updated.publicId,
        status: updated.status,
        completedAt: updated.completedAt,
      });
    } catch (error) {
      handleWorkersError(req, res, error);
    }
  },
);

// ---------------------------------------------------------------------------
// 6. Reviews (strictly one review per completed booking) & Notifications
// ---------------------------------------------------------------------------

router.post(
  "/workers/bookings/:bookingId/reviews",
  requireSameOriginWorkersRequest,
  requireSekayiAccount,
  reviewCreateLimit,
  async (req, res) => {
    try {
      const account = req.sekayiAccount!;
      const bookingPublicId = paramString(req.params.bookingId);
      if (!UUID_PATTERN.test(bookingPublicId)) {
        res.status(404).json({ error: "Booking not found." });
        return;
      }
      const input = CreateReviewBody.parse(req.body);

      const created = await db.transaction(async (tx) => {
        const [booking] = await tx
          .select()
          .from(workersBookings)
          .where(
            and(
              eq(workersBookings.publicId, bookingPublicId),
              eq(workersBookings.customerAccountId, account.id),
            ),
          )
          .limit(1);

        if (!booking) {
          throw new WorkersHttpError(404, "Booking not found.");
        }
        if (booking.status !== "completed") {
          throw new WorkersHttpError(400, "A review can only be submitted after the booking is completed.");
        }

        const [review] = await tx
          .insert(workersReviews)
          .values({
            bookingId: booking.id,
            customerAccountId: account.id,
            providerId: booking.providerId,
            rating: input.rating,
            comment: input.comment || null,
            status: "pending_moderation",
          })
          .returning();

        await tx.insert(workersAuditEvents).values({
          accountActorId: account.id,
          action: "review.submitted",
          subjectType: "workers_review",
          subjectId: String(review.id),
          metadata: { rating: review.rating, status: review.status },
        });

        return review;
      });

      res.status(201).json({
        id: created.id,
        rating: created.rating,
        comment: created.comment,
        status: created.status,
        createdAt: created.createdAt,
      });
    } catch (error) {
      handleWorkersError(req, res, error);
    }
  },
);

router.get("/workers/me/notifications", requireSekayiAccount, async (req, res) => {
  try {
    const account = req.sekayiAccount!;
    const rows = await db
      .select()
      .from(workersNotifications)
      .where(eq(workersNotifications.accountId, account.id))
      .orderBy(desc(workersNotifications.createdAt))
      .limit(50);

    res.json(
      process.env.SEKAYI_WORKERS_TRANSACTIONS_ENABLED === "true"
        ? rows
        : rows.filter(
            (row) =>
              row.eventType === "provider.review_decision" ||
              row.eventType === "verification.updated",
          ),
    );
  } catch (error) {
    handleWorkersError(req, res, error);
  }
});

router.patch(
  "/workers/me/notifications/:notificationId/read",
  requireSameOriginWorkersRequest,
  requireSekayiAccount,
  async (req, res) => {
    try {
      const account = req.sekayiAccount!;
      const notificationId = Number(req.params.notificationId);
      if (!Number.isInteger(notificationId) || notificationId < 1) {
        res.status(404).json({ error: "Notification not found." });
        return;
      }

      const [updated] = await db
        .update(workersNotifications)
        .set({ readAt: new Date() })
        .where(
          and(
            eq(workersNotifications.id, notificationId),
            eq(workersNotifications.accountId, account.id),
          ),
        )
        .returning();

      if (!updated) {
        res.status(404).json({ error: "Notification not found." });
        return;
      }

      res.json(updated);
    } catch (error) {
      handleWorkersError(req, res, error);
    }
  },
);

// ---------------------------------------------------------------------------
// 7. Administrator Verification & Moderation (Clerk Admin only)
// ---------------------------------------------------------------------------

router.get("/workers/admin/access", requireBulkPhotoAdmin, (_req, res) => {
  res.json({ authorized: true });
});

router.get(
  "/workers/admin/providers",
  requireBulkPhotoAdmin,
  async (req, res) => {
    try {
      await ensureWorkersReferenceData();
      const scope = typeof req.query.scope === "string" ? req.query.scope.trim().toLowerCase() : "pending";
      const providerQuery = db
        .select()
        .from(workersProviders);
      const providerRows = scope === "all"
        ? await providerQuery
            .orderBy(desc(workersProviders.updatedAt), desc(workersProviders.id))
            .limit(100)
        : await providerQuery
            .where(
              or(
                eq(workersProviders.status, "pending_review"),
                eq(workersProviders.publicContactPendingReview, true),
              ),
            )
            .orderBy(asc(workersProviders.submittedAt), asc(workersProviders.id))
            .limit(100);
      const publicViews = await hydratePublicProviders(providerRows);
      const providerPublicIds = providerRows.map((row) => row.publicId);
      const historyRows = providerPublicIds.length
        ? await db
            .select({
              subjectId: workersAuditEvents.subjectId,
              action: workersAuditEvents.action,
              metadata: workersAuditEvents.metadata,
              createdAt: workersAuditEvents.createdAt,
            })
            .from(workersAuditEvents)
            .where(
              and(
                eq(workersAuditEvents.subjectType, "workers_provider"),
                inArray(workersAuditEvents.subjectId, providerPublicIds),
              ),
            )
            .orderBy(desc(workersAuditEvents.createdAt))
            .limit(200)
        : [];
      const historyByProvider = new Map<string, Array<{
        action: string;
        from: string | null;
        to: string | null;
        note: string | null;
        createdAt: Date;
      }>>();
      for (const item of historyRows) {
        const list = historyByProvider.get(item.subjectId) ?? [];
        if (list.length < 5) {
          const meta = (item.metadata && typeof item.metadata === "object" ? item.metadata : {}) as Record<string, unknown>;
          list.push({
            action: item.action,
            from: typeof meta.from === "string" ? meta.from : null,
            to: typeof meta.to === "string" ? meta.to : null,
            note: typeof meta.note === "string" ? meta.note : null,
            createdAt: item.createdAt,
          });
          historyByProvider.set(item.subjectId, list);
        }
      }
      const matches = new Map<string, number[]>();

      for (const provider of providerRows) {
        const keys = Array.from(
          new Set(
            [provider.privatePhone, provider.privateEmail, provider.publicPhone, provider.publicWhatsApp]
              .filter((value): value is string => Boolean(value?.trim()))
              .map((value) => value.trim().toLowerCase().replace(/\s+/g, "")),
          ),
        );
        for (const key of keys) {
          const ids = matches.get(key) ?? [];
          ids.push(provider.id);
          matches.set(key, ids);
        }
      }

      const duplicateIds = new Set<number>();
      for (const ids of matches.values()) {
        if (ids.length > 1) ids.forEach((id) => duplicateIds.add(id));
      }

      res.json({
        applications: providerRows.map((provider, index) => ({
          ...publicViews[index],
          status: provider.status,
          submittedAt: provider.submittedAt,
          reviewedAt: provider.reviewedAt,
          publicContactPendingReview: provider.publicContactPendingReview,
          publicContact:
            provider.publicContactOptIn
              ? {
                  phone: provider.publicPhone,
                  whatsapp: provider.publicWhatsApp,
                  verified: false,
                }
              : null,
          possibleDuplicate: duplicateIds.has(provider.id),
          reviewHistory: historyByProvider.get(provider.publicId) ?? [],
        })),
      });
    } catch (error) {
      handleWorkersError(req, res, error);
    }
  },
);

router.get(
  "/workers/admin/verification-cases",
  requireBulkPhotoAdmin,
  async (req, res) => {
    try {
      const [cases, pendingProviders] = await Promise.all([
        db
          .select({
            id: workersVerificationCases.id,
            checkType: workersVerificationCases.checkType,
            status: workersVerificationCases.status,
            submittedAt: workersVerificationCases.submittedAt,
            reviewedAt: workersVerificationCases.reviewedAt,
            decisionNote: workersVerificationCases.decisionNote,
            providerPublicId: workersProviders.publicId,
            providerName: workersProviders.publicName,
            providerStatus: workersProviders.status,
          })
          .from(workersVerificationCases)
          .innerJoin(workersProviders, eq(workersVerificationCases.providerId, workersProviders.id))
          .orderBy(desc(workersVerificationCases.submittedAt))
          .limit(100),
        db
          .select({
            publicId: workersProviders.publicId,
            publicName: workersProviders.publicName,
            providerType: workersProviders.providerType,
            status: workersProviders.status,
            submittedAt: workersProviders.submittedAt,
          })
          .from(workersProviders)
          .where(eq(workersProviders.status, "pending_review"))
          .orderBy(asc(workersProviders.submittedAt))
          .limit(100),
      ]);

      res.json({ verificationCases: cases, pendingProviders });
    } catch (error) {
      handleWorkersError(req, res, error);
    }
  },
);

router.patch(
  "/workers/admin/providers/:providerId/status",
  requireBulkPhotoAdmin,
  requireSameOriginWorkersRequest,
  async (req, res) => {
    try {
      const adminSubject = getAuth(req).userId ?? "admin";
      const provider = await findProviderByIdentifier(paramString(req.params.providerId));
      if (!provider) {
        res.status(404).json({ error: "Provider profile not found." });
        return;
      }
      const input = AdminProviderStatusBody.parse(req.body);
      const allowed = PROVIDER_ADMIN_TRANSITIONS[provider.status] ?? [];
      if (!allowed.includes(input.status)) {
        throw new WorkersHttpError(
          400,
          `Cannot transition provider from ${provider.status} to ${input.status}.`,
        );
      }

      const [updated] = await db.transaction(async (tx) => {
        const rows = await tx
          .update(workersProviders)
          .set({
            status: input.status,
            reviewedAt: new Date(),
            updatedAt: new Date(),
            publicContactPendingReview: false,
          })
          .where(eq(workersProviders.id, provider.id))
          .returning();

        await tx.insert(workersNotifications).values({
          accountId: provider.ownerAccountId,
          eventType: "provider.review_decision",
          title: "Provider profile review updated",
          message: `Your provider profile status is now ${input.status.replace("_", " ")}.`,
        });

        await tx.insert(workersAuditEvents).values({
          adminSubject,
          action: "admin.provider_status_updated",
          subjectType: "workers_provider",
          subjectId: provider.publicId,
          metadata: { from: provider.status, to: input.status, note: input.note ?? null },
        });

        return rows;
      });

      res.json({
        id: updated.publicId,
        status: updated.status,
        reviewedAt: updated.reviewedAt,
      });
    } catch (error) {
      handleWorkersError(req, res, error);
    }
  },
);

router.patch(
  "/workers/admin/verification-cases/:caseId",
  requireBulkPhotoAdmin,
  requireSameOriginWorkersRequest,
  async (req, res) => {
    try {
      const adminSubject = getAuth(req).userId ?? "admin";
      const caseId = Number(req.params.caseId);
      if (!Number.isInteger(caseId) || caseId < 1) {
        res.status(404).json({ error: "Verification case not found." });
        return;
      }
      const input = AdminVerificationDecisionBody.parse(req.body);

      const updated = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select({
            id: workersVerificationCases.id,
            status: workersVerificationCases.status,
            checkType: workersVerificationCases.checkType,
            providerOwnerAccountId: workersProviders.ownerAccountId,
          })
          .from(workersVerificationCases)
          .innerJoin(workersProviders, eq(workersVerificationCases.providerId, workersProviders.id))
          .where(eq(workersVerificationCases.id, caseId))
          .limit(1);

        if (!existing) {
          throw new WorkersHttpError(404, "Verification case not found.");
        }

        const [row] = await tx
          .update(workersVerificationCases)
          .set({
            status: input.status,
            reviewedAt: new Date(),
            reviewerSubject: adminSubject,
            decisionNote: input.decisionNote ?? null,
          })
          .where(eq(workersVerificationCases.id, caseId))
          .returning();

        await tx.insert(workersNotifications).values({
          accountId: existing.providerOwnerAccountId,
          eventType: "verification.updated",
          title: "Verification update",
          message: `Your ${existing.checkType} verification case is now ${input.status.replace("_", " ")}.`,
        });

        await tx.insert(workersAuditEvents).values({
          adminSubject,
          action: "admin.verification_decided",
          subjectType: "workers_verification_case",
          subjectId: String(caseId),
          metadata: { from: existing.status, to: input.status, checkType: existing.checkType },
        });

        return row;
      });

      res.json({
        id: updated.id,
        checkType: updated.checkType,
        status: updated.status,
        reviewedAt: updated.reviewedAt,
        decisionNote: updated.decisionNote,
      });
    } catch (error) {
      handleWorkersError(req, res, error);
    }
  },
);

router.patch(
  "/workers/admin/reviews/:reviewId",
  requireBulkPhotoAdmin,
  requireSameOriginWorkersRequest,
  async (req, res) => {
    try {
      const adminSubject = getAuth(req).userId ?? "admin";
      const reviewId = Number(req.params.reviewId);
      if (!Number.isInteger(reviewId) || reviewId < 1) {
        res.status(404).json({ error: "Review not found." });
        return;
      }
      const input = AdminReviewModerationBody.parse(req.body);

      const updated = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(workersReviews)
          .where(eq(workersReviews.id, reviewId))
          .limit(1);

        if (!existing) {
          throw new WorkersHttpError(404, "Review not found.");
        }

        const [row] = await tx
          .update(workersReviews)
          .set({ status: input.status, updatedAt: new Date() })
          .where(eq(workersReviews.id, reviewId))
          .returning();

        await tx.insert(workersAuditEvents).values({
          adminSubject,
          action: "admin.review_moderated",
          subjectType: "workers_review",
          subjectId: String(reviewId),
          metadata: { from: existing.status, to: input.status },
        });

        return row;
      });

      res.json({
        id: updated.id,
        status: updated.status,
      });
    } catch (error) {
      handleWorkersError(req, res, error);
    }
  },
);

export default router;
