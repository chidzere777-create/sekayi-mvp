import { afterEach, describe, expect, it, vi } from "vitest";
import express from "express";
import {
  CreateQuoteBody,
  CreateReviewBody,
  CreateServiceRequestBody,
  deriveVerificationStatus,
  formatPublicProvider,
  MAX_REQUEST_RECIPIENTS,
  PROVIDER_OWNER_TRANSITIONS,
} from "../src/lib/workersDomain";
import { resetWorkersRateLimits } from "../src/lib/workersRateLimit";
import { expressRequest } from "./support/express-request";

// Mock @workspace/db before importing workers router so unit tests stay DB-free.
vi.mock("@workspace/db", () => ({
  db: {},
  sekayiAccounts: {},
  sekayiAccountRoles: {},
  sekayiAccountSessions: {},
  sekayiAccountRecoveryCodes: {},
  sekayiIdentityLinks: {},
  workersCategories: {},
  workersSubcategories: {},
  workersLocations: {},
  workersProviders: {},
  workersProviderSkills: {},
  workersProviderServiceAreas: {},
  workersVerificationCases: {},
  workersVerificationEvidence: {},
  workersAuditEvents: {},
  workersServiceRequests: {},
  workersRequestRecipients: {},
  workersQuotes: {},
  workersQuoteItems: {},
  workersBookings: {},
  workersReviews: {},
  workersNotifications: {},
}));

import workersRouter from "../src/routes/workers";

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => {
    req.log = { error: vi.fn(), info: vi.fn() };
    next();
  });
  app.use(workersRouter);
  return app;
}

afterEach(() => {
  delete process.env.SEKAYI_WORKERS_DISABLED;
  resetWorkersRateLimits();
});

describe("SekayiWorkers domain rules and privacy", () => {
  it("enforces the maximum of 5 recipient providers on service requests", () => {
    const valid = CreateServiceRequestBody.safeParse({
      categorySlug: "electrical-solar",
      locationSlug: "harare",
      title: "Inverter check",
      description: "Need an electrician to inspect a 5kVA solar inverter.",
      recipientProviderIds: ["p1", "p2", "p3", "p4", "p5"],
    });
    expect(valid.success).toBe(true);
    expect(MAX_REQUEST_RECIPIENTS).toBe(5);

    const tooMany = CreateServiceRequestBody.safeParse({
      categorySlug: "electrical-solar",
      locationSlug: "harare",
      title: "Inverter check",
      description: "Need an electrician to inspect a 5kVA solar inverter.",
      recipientProviderIds: ["p1", "p2", "p3", "p4", "p5", "p6"],
    });
    expect(tooMany.success).toBe(false);

    const empty = CreateServiceRequestBody.safeParse({
      categorySlug: "electrical-solar",
      locationSlug: "harare",
      title: "Inverter check",
      description: "Need an electrician to inspect a 5kVA solar inverter.",
      recipientProviderIds: [],
    });
    expect(empty.success).toBe(false);
  });

  it("validates quote currencies and nonnegative amounts, and review ratings 1-5", () => {
    expect(
      CreateQuoteBody.safeParse({
        summary: "Full diagnostics and fuse replacement",
        amount: 45,
        currencyCode: "USD",
      }).success,
    ).toBe(true);

    expect(
      CreateQuoteBody.safeParse({
        summary: "Invalid currency",
        amount: 45,
        currencyCode: "BTC",
      }).success,
    ).toBe(false);

    expect(
      CreateQuoteBody.safeParse({
        summary: "Negative quote",
        amount: -10,
        currencyCode: "USD",
      }).success,
    ).toBe(false);

    expect(CreateReviewBody.safeParse({ rating: 5, comment: "Prompt and tidy" }).success).toBe(true);
    expect(CreateReviewBody.safeParse({ rating: 0 }).success).toBe(false);
    expect(CreateReviewBody.safeParse({ rating: 6 }).success).toBe(false);
  });

  it("derives verification badges strictly from verified checks and never exposes private fields", () => {
    expect(deriveVerificationStatus("draft", [])).toBeNull();
    expect(deriveVerificationStatus("published", [])).toBe("registered");
    expect(deriveVerificationStatus("published", ["identity"])).toBe("identity-verified");
    expect(deriveVerificationStatus("published", ["identity", "professional"])).toBe(
      "profession-verified",
    );

    const formatted = formatPublicProvider({
      provider: {
        id: 7,
        publicId: "11111111-1111-4111-8111-111111111111",
        providerType: "individual",
        publicName: "Tinashe Solar",
        businessName: null,
        introduction: "Solar and electrical installations.",
        businessInformation: "",
        availability: "Mon-Sat",
        deliveryModes: ["Travels to customers"],
        qualifications: ["Class 1 Electrician"],
        status: "published",
      },
      generalLocationName: "Harare",
      skills: [
        {
          categoryId: "electrical-solar",
          categoryName: "Electrical & Solar",
          subcategory: null,
          serviceName: "Solar inverter setup",
          experienceYears: 7,
        },
      ],
      serviceAreas: [
        { locationId: 3, slug: "harare", name: "Harare", coverageType: "primary" },
        { locationId: 4, slug: "avondale", name: "Avondale", coverageType: "serves" },
      ],
      verifiedCheckTypes: [],
      reviewSummary: { count: 0, averageRating: null },
    });

    expect(formatted.id).toBe("11111111-1111-4111-8111-111111111111");
    expect(formatted.verificationStatus).toBe("registered");
    expect(formatted.experience).toBe(7);
    expect("privatePhone" in formatted).toBe(false);
    expect("privateEmail" in formatted).toBe(false);
    expect("ownerAccountId" in formatted).toBe(false);
  });

  it("blocks owner self-publication transitions", () => {
    expect(PROVIDER_OWNER_TRANSITIONS.draft).toEqual(["pending_review"]);
    expect(PROVIDER_OWNER_TRANSITIONS.draft).not.toContain("published");
  });
});

describe("SekayiWorkers router auth & rollback gate", () => {
  it("requires a verified Sekayi account session for all private customer and provider endpoints", async () => {
    const app = buildApp();
    const privateRoutes: Array<[string, string]> = [
      ["GET", "/workers/account/me"],
      ["GET", "/workers/me/provider"],
      ["POST", "/workers/me/provider"],
      ["GET", "/workers/me/service-requests"],
      ["POST", "/workers/service-requests"],
      ["GET", "/workers/me/bookings"],
      ["GET", "/workers/me/notifications"],
    ];

    for (const [method, path] of privateRoutes) {
      const response = await expressRequest(app, method, path, {});
      expect(response.status).toBe(401);
    }
  });

  it("supports clean feature-flag rollback via SEKAYI_WORKERS_DISABLED without touching Market", async () => {
    process.env.SEKAYI_WORKERS_DISABLED = "true";
    const app = buildApp();
    const response = await expressRequest(app, "GET", "/workers/providers");
    expect(response.status).toBe(503);
    expect(response.body.error).toMatch(/disabled/i);
  });
});
