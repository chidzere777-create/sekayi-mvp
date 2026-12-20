// Provider presentation contracts are intentionally separate from UI components.
// The directory remains empty until genuine provider records are supplied.
export const PROVIDERS = [];

export const VERIFICATION_LEVELS = [
  {
    id: "registered",
    label: "Registered",
    description: "Registration has been completed.",
  },
  {
    id: "identity-verified",
    label: "Identity Verified",
    description: "Identity checks have actually been completed.",
  },
  {
    id: "profession-verified",
    label: "Profession Verified",
    description: "Relevant professional checks have actually been completed.",
  },
];

export const PROFILE_PREVIEW = Object.freeze({
  providerType: "Not supplied",
  identity: { name: "Not supplied", image: null },
  introduction: "",
  generalLocation: "",
  primaryLocation: "",
  skills: [],
  serviceAreas: [],
  deliveryModes: [],
  experience: null,
  qualifications: [],
  businessInformation: "",
  availability: "",
  verificationStatus: null,
});

export function providerMatches(
  provider,
  { search = "", categoryId = null, location = "Harare" } = {},
) {
  const term = search.trim().toLocaleLowerCase();
  const skills = Array.isArray(provider.skills) ? provider.skills : [];
  const matchesSearch =
    !term ||
    [
      provider.identity?.name,
      provider.businessName,
      provider.introduction,
      provider.generalLocation,
      provider.primaryLocation,
      ...(Array.isArray(provider.serviceAreas) ? provider.serviceAreas : []),
      ...skills.flatMap((skill) => [
        skill.serviceName,
        skill.subcategory,
        skill.categoryName,
      ]),
    ]
      .filter(Boolean)
      .some((value) => value.toLocaleLowerCase().includes(term));
  const matchesCategory =
    !categoryId || skills.some((skill) => skill.categoryId === categoryId);
  const areas = [
    provider.primaryLocation,
    provider.generalLocation,
    ...(provider.serviceAreas || []),
  ]
    .filter(Boolean)
    .map((area) => area.toLocaleLowerCase());
  const matchesLocation =
    !location ||
    areas.some((area) => area.includes(location.toLocaleLowerCase()));
  return matchesSearch && matchesCategory && matchesLocation;
}
