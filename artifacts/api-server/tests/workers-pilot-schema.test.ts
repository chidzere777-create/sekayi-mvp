import { describe, expect, it } from "vitest";
import { getTableName } from "drizzle-orm";
import * as pilot from "../../../lib/db/src/schema/workers-pilot";

describe("Workers pilot schema view", () => {
  it("retains existing Market and rider tables unchanged", () => {
    expect(getTableName(pilot.sellers)).toBe("sellers");
    expect(getTableName(pilot.buyers)).toBe("buyers");
    expect(getTableName(pilot.products)).toBe("products");
    expect(getTableName(pilot.riders)).toBe("riders");
  });

  it("includes guest-first account, provider, moderation, and shared limiter tables", () => {
    const tables = [
      pilot.sekayiAccounts,
      pilot.sekayiAccountRoles,
      pilot.sekayiAccountSessions,
      pilot.sekayiAccountRecoveryCodes,
      pilot.workersCategories,
      pilot.workersSubcategories,
      pilot.workersLocations,
      pilot.workersProviders,
      pilot.workersProviderSkills,
      pilot.workersProviderServiceAreas,
      pilot.workersAuditEvents,
      pilot.workersNotifications,
      pilot.workersRateLimitBuckets,
    ];
    expect(tables.map(getTableName)).toEqual([
      "sekayi_accounts",
      "sekayi_account_roles",
      "sekayi_account_sessions",
      "sekayi_account_recovery_codes",
      "workers_categories",
      "workers_subcategories",
      "workers_locations",
      "workers_providers",
      "workers_provider_skills",
      "workers_provider_service_areas",
      "workers_audit_events",
      "workers_notifications",
      "workers_rate_limit_buckets",
    ]);
  });

  it("does not include identity-link, verification, or Stage 3D tables", () => {
    const excluded = [
      "sekayiIdentityLinks",
      "workersVerificationCases",
      "workersVerificationEvidence",
      "workersServiceRequests",
      "workersRequestRecipients",
      "workersQuotes",
      "workersQuoteItems",
      "workersBookings",
      "workersReviews",
    ];
    for (const name of excluded) {
      expect(name in pilot).toBe(false);
    }
  });
});
