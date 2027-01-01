import { z } from "zod";

export const ALLOWED_QUOTE_CURRENCIES = ["USD", "ZWG", "ZAR"] as const;
export const MAX_REQUEST_RECIPIENTS = 5;

export const PROVIDER_OWNER_TRANSITIONS: Record<string, string[]> = {
  draft: ["pending_review"],
  changes_requested: ["pending_review"],
  published: ["paused"],
  paused: ["published"],
};

export const PROVIDER_ADMIN_TRANSITIONS: Record<string, string[]> = {
  draft: ["published", "changes_requested", "rejected", "suspended"],
  pending_review: ["published", "changes_requested", "rejected", "suspended"],
  changes_requested: ["published", "rejected", "suspended"],
  published: ["paused", "changes_requested", "suspended"],
  paused: ["published", "changes_requested", "suspended"],
  rejected: ["pending_review", "published"],
  suspended: ["published", "changes_requested"],
};

export const BOOKING_PROVIDER_TRANSITIONS: Record<string, string[]> = {
  confirmed: ["in_progress", "cancelled"],
  in_progress: ["completed", "cancelled"],
};

export const BOOKING_CUSTOMER_TRANSITIONS: Record<string, string[]> = {
  confirmed: ["cancelled", "disputed"],
  in_progress: ["completed", "disputed"],
  completed: ["disputed"],
};

export const RecoverAccountBody = z.object({
  recoveryCode: z.string().trim().min(16).max(128),
});

const ProviderProfileBody = z.object({
  providerType: z.enum(["individual", "business"]).default("individual"),
  publicName: z.string().trim().min(2).max(120),
  businessName: z.string().trim().max(120).optional().nullable(),
  introduction: z.string().trim().max(1500).default(""),
  businessInformation: z.string().trim().max(1000).default(""),
  availability: z.string().trim().max(300).default(""),
  deliveryModes: z.array(z.string().trim().min(1).max(80)).max(6).default([]),
  qualifications: z.array(z.string().trim().min(1).max(160)).max(15).default([]),
  generalLocationSlug: z.string().trim().min(1).max(80).optional(),
  generalLocationId: z.number().int().positive().optional(),
  privatePhone: z.string().trim().max(40).optional().nullable(),
  privateEmail: z.string().trim().email().max(160).optional().nullable().or(z.literal("")),
  publicPhone: z.string().trim().max(40).optional().nullable(),
  publicWhatsApp: z.string().trim().max(40).optional().nullable(),
  publicContactOptIn: z.boolean().default(false),
  website: z.string().trim().max(0).optional(),
});

export const CreateProviderBody = ProviderProfileBody.superRefine((input, context) => {
  if (input.providerType === "business" && !input.businessName?.trim()) {
    context.addIssue({
      code: "custom",
      path: ["businessName"],
      message: "Business name is required for business provider profiles.",
    });
  }
});

export const UpdateProviderBody = ProviderProfileBody.partial().extend({
  status: z.enum(["draft", "pending_review", "published", "paused"]).optional(),
});

export const ReplaceSkillsBody = z.object({
  skills: z
    .array(
      z.object({
        categorySlug: z.string().trim().min(1).max(80).optional(),
        categoryId: z.number().int().positive().optional(),
        subcategoryId: z.number().int().positive().optional().nullable(),
        skillName: z.string().trim().min(2).max(120),
        experienceYears: z.number().int().min(0).max(80).optional().nullable(),
      }),
    )
    .max(25),
});

export const ReplaceServiceAreasBody = z.object({
  areas: z
    .array(
      z.object({
        locationSlug: z.string().trim().min(1).max(80).optional(),
        locationId: z.number().int().positive().optional(),
        coverageType: z.enum(["primary", "serves"]).default("serves"),
      }),
    )
    .max(30),
});

export const CreateVerificationCaseBody = z.object({
  checkType: z.enum(["identity", "professional", "business"]),
  evidence: z
    .array(
      z.object({
        storageReference: z.string().trim().min(3).max(300),
        evidenceType: z.string().trim().min(2).max(80),
      }),
    )
    .max(0, "Verification evidence uploads are not enabled.")
    .default([]),
});

export const CreateServiceRequestBody = z.object({
  categorySlug: z.string().trim().min(1).max(80).optional(),
  categoryId: z.number().int().positive().optional(),
  locationSlug: z.string().trim().min(1).max(80).optional(),
  locationId: z.number().int().positive().optional(),
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().min(5).max(2500),
  exactAddress: z.string().trim().max(300).optional().nullable(),
  preferredStartAt: z.string().datetime().optional().nullable(),
  recipientProviderIds: z.array(z.string().trim().min(1)).min(1).max(MAX_REQUEST_RECIPIENTS),
  idempotencyKey: z.string().uuid().optional(),
});

export const CreateQuoteBody = z.object({
  summary: z.string().trim().min(3).max(1500),
  amount: z.number().min(0).max(10_000_000),
  currencyCode: z.enum(ALLOWED_QUOTE_CURRENCIES).default("USD"),
  validUntil: z.string().datetime().optional().nullable(),
  items: z
    .array(
      z.object({
        description: z.string().trim().min(1).max(200),
        quantity: z.number().positive().max(10000).default(1),
        unitAmount: z.number().min(0).max(10_000_000),
      }),
    )
    .max(25)
    .default([]),
});

export const AcceptQuoteBody = z.object({
  scheduledStartAt: z.string().datetime().optional().nullable(),
});

export const UpdateBookingStatusBody = z.object({
  status: z.enum(["in_progress", "completed", "cancelled", "disputed"]),
});

export const CreateReviewBody = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(1500).optional().nullable(),
});

export const AdminProviderStatusBody = z.object({
  status: z.enum(["published", "paused", "changes_requested", "rejected", "suspended"]),
  note: z.string().trim().max(500).optional(),
});

export const AdminVerificationDecisionBody = z.object({
  status: z.enum(["in_review", "needs_evidence", "verified", "rejected", "expired"]),
  decisionNote: z.string().trim().max(500).optional().nullable(),
});

export const AdminReviewModerationBody = z.object({
  status: z.enum(["published", "rejected", "removed"]),
});

export const ListProvidersQuery = z.object({
  search: z.string().trim().max(120).optional(),
  categoryId: z.string().trim().max(80).optional(),
  subcategoryId: z.coerce.number().int().min(1).max(2_147_483_647).optional(),
  location: z.string().trim().max(80).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export function deriveVerificationStatus(
  providerStatus: string,
  verifiedCheckTypes: string[],
): "profession-verified" | "identity-verified" | "registered" | null {
  if (verifiedCheckTypes.includes("professional")) return "profession-verified";
  if (verifiedCheckTypes.includes("identity")) return "identity-verified";
  if (providerStatus === "published") return "registered";
  return null;
}

export function providerTypeLabel(type: string) {
  return type === "business" ? "Business" : "Individual professional";
}

export function matchesPublicProviderSearch(
  provider: {
    identity?: { name?: string | null } | null;
    businessName?: string | null;
    introduction?: string | null;
    generalLocation?: string | null;
    primaryLocation?: string | null;
    serviceAreas?: string[] | null;
    skills?: Array<{
      serviceName?: string | null;
      categoryName?: string | null;
      subcategory?: string | null;
    }> | null;
  },
  searchTerm: string,
) {
  const term = searchTerm.trim().toLocaleLowerCase();
  if (!term) return true;
  const searchable = [
    provider.identity?.name,
    provider.businessName,
    provider.introduction,
    provider.generalLocation,
    provider.primaryLocation,
    ...(provider.serviceAreas ?? []),
    ...(provider.skills ?? []).flatMap((skill) => [
      skill.serviceName,
      skill.categoryName,
      skill.subcategory,
    ]),
  ];
  return searchable.some(
    (value) =>
      typeof value === "string" &&
      value.toLocaleLowerCase().includes(term),
  );
}

export function formatPublicProvider(input: {
  provider: {
    id: number;
    publicId: string;
    providerType: string;
    publicName: string;
    businessName: string | null;
    introduction: string;
    businessInformation: string;
    availability: string;
    deliveryModes: string[];
    qualifications: string[];
    status: string;
    publicPhone?: string | null;
    publicWhatsApp?: string | null;
    publicContactOptIn?: boolean;
  };
  generalLocationName: string | null;
  skills: Array<{
    categoryId: string;
    categoryName: string;
    subcategory: string | null;
    serviceName: string;
    experienceYears: number | null;
  }>;
  serviceAreas: Array<{
    locationId: number;
    slug: string;
    name: string;
    coverageType: string;
  }>;
  verifiedCheckTypes: string[];
  reviewSummary: { count: number; averageRating: number | null };
}) {
  const primaryArea =
    input.serviceAreas.find((area) => area.coverageType === "primary")?.name ??
    input.generalLocationName ??
    "";
  const additionalAreas = input.serviceAreas
    .filter((area) => area.name !== primaryArea)
    .map((area) => area.name);
  const experienceValues = input.skills
    .map((skill) => skill.experienceYears)
    .filter((value): value is number => typeof value === "number" && value > 0);
  const maxExperience = experienceValues.length ? Math.max(...experienceValues) : null;

  return {
    id: input.provider.publicId,
    providerType: providerTypeLabel(input.provider.providerType),
    providerTypeCode: input.provider.providerType,
    identity: {
      name: input.provider.publicName,
      image: null,
    },
    businessName: input.provider.businessName || "",
    introduction: input.provider.introduction,
    generalLocation: input.generalLocationName || primaryArea,
    primaryLocation: primaryArea,
    serviceAreas: additionalAreas.length ? additionalAreas : input.serviceAreas.map((area) => area.name),
    serviceAreaDetails: input.serviceAreas,
    skills: input.skills,
    deliveryModes: input.provider.deliveryModes,
    experience: maxExperience,
    qualifications: input.provider.qualifications,
    businessInformation: input.provider.businessInformation || input.provider.businessName || "",
    availability: input.provider.availability,
    publicContact:
      input.provider.status === "published" && input.provider.publicContactOptIn
        ? {
            phone: input.provider.publicPhone || null,
            whatsapp: input.provider.publicWhatsApp || null,
            verified: false,
          }
        : null,
    verificationStatus: deriveVerificationStatus(input.provider.status, input.verifiedCheckTypes),
    reviewSummary: input.reviewSummary,
  };
}
