export function formatEmployerApplication(row: {
  email: string | null;
  phone: string | null;
  contactShared: boolean;
  [key: string]: unknown;
}) {
  const { email, phone, contactShared, ...publicApplication } = row;
  return {
    ...publicApplication,
    contactShared,
    contact: contactShared ? { email, phone } : null,
  };
}

const APPLICATION_TRANSITIONS: Record<string, string[]> = {
  submitted: ["under_review", "rejected"],
  under_review: ["shortlisted", "interview", "offered", "rejected"],
  shortlisted: ["interview", "offered", "rejected"],
  interview: ["offered", "rejected"],
  offered: ["hired", "rejected"],
};

export function canTransitionJobsApplication(from: string, to: string) {
  return APPLICATION_TRANSITIONS[from]?.includes(to) ?? false;
}

const VACANCY_ACTIONS: Record<string, Record<string, string>> = {
  published: { pause: "paused", close: "closed" },
  paused: { resume: "published", close: "closed" },
};

export function nextJobsVacancyStatus(from: string, action: string) {
  return VACANCY_ACTIONS[from]?.[action] ?? null;
}
