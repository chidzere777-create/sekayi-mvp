// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import SekayiJobs from "../src/modules/workers/SekayiJobs.jsx";
import SekayiJobsApp from "../src/modules/jobs/SekayiJobsApp.jsx";
import { workersApi } from "../src/modules/workers/workersApi.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const mocks = vi.hoisted(() => ({
  apply: vi.fn(),
  create: vi.fn(),
  invalidate: vi.fn(),
  revoke: vi.fn(),
  transition: vi.fn(),
  employer: null,
  vacancies: [],
  applications: [],
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidate }),
  QueryClientProvider: ({ children }) => children,
}));
vi.mock("@workspace/api-client-react", () => {
  const query = (data = []) => ({ data, isLoading: false, isError: false, refetch: vi.fn() });
  const mutation = (fn = vi.fn().mockResolvedValue({})) => ({ mutateAsync: fn, isPending: false });
  const key = (...parts) => () => parts;
  return {
    getGetMyJobsCandidateQueryKey: key("candidate"),
    getGetMyJobsEmployerQueryKey: key("employer"),
    getGetPublicJobsVacancyQueryKey: key("vacancy"),
    getListJobVacanciesQueryKey: key("vacancies"),
    getListJobsEmployerApplicationsQueryKey: key("employer-applications"),
    getListJobsNotificationsQueryKey: key("notifications"),
    getListMyJobsApplicationsQueryKey: key("candidate-applications"),
    getListMyJobsVacanciesQueryKey: key("employer-vacancies"),
    useApplyToJobsVacancy: () => mutation(mocks.apply),
    useCreateJobsVacancy: () => mutation(mocks.create),
    useGetMyJobsCandidate: () => query({ id: "candidate-1", displayName: "Candidate", skills: [], visibility: "private" }),
    useGetMyJobsEmployer: () => query(mocks.employer),
    useGetPublicJobsVacancy: (vacancyId) => ({
      data: vacancyId ? {
        id: "vacancy-1", title: "Office assistant", description: "A real role description supplied by the employer.",
        employer: "Local employer", employmentType: "full_time", workplaceType: "onsite",
        salaryType: "not_disclosed", status: "published",
      } : undefined,
      isLoading: false, isError: false, refetch: vi.fn(),
    }),
    useListJobVacancies: () => query([{
      id: "vacancy-1", title: "Office assistant", description: "A real role description supplied by the employer.",
      employer: "Local employer", employmentType: "full_time", workplaceType: "onsite",
      salaryType: "not_disclosed", status: "published",
    }]),
    useListJobsEmployerApplications: () => query([]),
    useListJobsNotifications: () => query([]),
    useListMyJobsApplications: () => query(mocks.applications),
    useListMyJobsVacancies: () => query(mocks.vacancies),
    useMarkJobsNotificationRead: () => mutation(),
    useSaveMyJobsCandidate: () => mutation(),
    useSaveMyJobsEmployer: () => mutation(),
    useUpdateJobsApplicationStatus: () => mutation(),
    useUpdateMyJobsVacancy: () => mutation(),
    useWithdrawJobsApplication: () => mutation(),
    useTransitionMyJobsVacancy: () => mutation(mocks.transition),
    useRevokeJobsApplicationContactConsent: () => mutation(mocks.revoke),
  };
});

describe("SekayiJobs candidate contact consent", () => {
  beforeEach(() => {
    mocks.apply.mockReset().mockResolvedValue({});
    mocks.create.mockReset().mockResolvedValue({});
    mocks.revoke.mockReset().mockResolvedValue({});
    mocks.transition.mockReset().mockResolvedValue({});
    mocks.employer = null;
    mocks.vacancies = [];
    mocks.applications = [];
  });

  it("keeps contact sharing unchecked unless the candidate opts in", async () => {
    render(<SekayiJobs account={{ id: 12 }} />);
    fireEvent.click(screen.getByRole("button", { name: /Office assistant/i }));
    const consent = screen.getByRole("checkbox", { name: /Share my contact details/i });
    expect(consent.checked).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: /Submit application/i }));
    await waitFor(() => expect(mocks.apply).toHaveBeenCalledWith({
      vacancyId: "vacancy-1",
      data: { coverNote: null, shareContactDetails: false },
    }));
  });

  it("clears contact consent when the candidate switches vacancies", () => {
    render(<SekayiJobs account={{ id: 12 }} />);
    fireEvent.click(screen.getByRole("button", { name: /Office assistant/i }));
    const consent = screen.getByRole("checkbox", { name: /Share my contact details/i });
    fireEvent.click(consent);
    expect(consent.checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /All vacancies/i }));
    fireEvent.click(screen.getByRole("button", { name: /Office assistant/i }));
    expect(screen.getByRole("checkbox", { name: /Share my contact details/i }).checked).toBe(false);
  });

  it("allows a candidate to revoke contact sharing for an existing application", async () => {
    mocks.applications = [{
      id: "application-1",
      vacancyTitle: "Office assistant",
      status: "submitted",
      contactShared: true,
      statusHistory: [],
    }];
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<SekayiJobs account={{ id: 12 }} />);
    fireEvent.click(screen.getByRole("button", { name: /My profile/i }));
    fireEvent.click(screen.getByRole("button", { name: /Revoke contact sharing/i }));
    await waitFor(() => expect(mocks.revoke).toHaveBeenCalledWith({ applicationId: "application-1" }));
  });
});

describe("SekayiJobs vacancy lifecycle", () => {
  beforeEach(() => {
    mocks.create.mockReset().mockResolvedValue({});
    mocks.transition.mockReset().mockResolvedValue({});
    mocks.employer = { id: "employer-1", displayName: "Employer", employerType: "company" };
    mocks.applications = [];
    mocks.vacancies = [{
      id: "vacancy-1",
      title: "Office assistant",
      description: "A real role description supplied by the employer.",
      employmentType: "full_time",
      workplaceType: "onsite",
      salaryType: "not_disclosed",
      status: "published",
    }];
  });

  it("lets the employer pause a published vacancy", async () => {
    render(<SekayiJobs account={{ id: 12 }} />);
    fireEvent.click(screen.getByRole("button", { name: /For employers/i }));
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    await waitFor(() => expect(mocks.transition).toHaveBeenCalledWith({
      vacancyId: "vacancy-1",
      data: { action: "pause" },
    }));
  });

  it("saves a vacancy draft without submitting it for review", async () => {
    render(<SekayiJobs account={{ id: 12 }} />);
    fireEvent.click(screen.getByRole("button", { name: /For employers/i }));
    fireEvent.click(screen.getByRole("button", { name: "Post vacancy" }));
    fireEvent.change(screen.getByLabelText(/Role title/i), { target: { value: "Office assistant" } });
    fireEvent.change(screen.getByLabelText(/Role description/i), {
      target: { value: "A detailed role description from the employer." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ title: "Office assistant", submit: false }),
    }));
  });
});

describe("standalone SekayiJobs application", () => {
  it("loads public Jobs content and discovers the existing shared account session", async () => {
    vi.spyOn(workersApi, "getAccountMe").mockResolvedValue({
      account: { publicId: "shared-account-1", roles: ["customer"] },
    });
    vi.spyOn(workersApi, "listLocations").mockResolvedValue([
      { slug: "harare", name: "Harare", locationType: "city" },
    ]);

    render(<SekayiJobsApp />);

    expect(await screen.findByRole("heading", { name: /A better route/ })).toBeTruthy();
    expect(screen.getByTestId("sekayi-jobs-app")).toBeTruthy();
    expect(workersApi.getAccountMe).toHaveBeenCalledOnce();
    expect(workersApi.listLocations).toHaveBeenCalledOnce();
    expect(screen.getByRole("link", { name: "Workers" }).getAttribute("href")).toBe("/workers");
    expect(screen.getByRole("link", { name: "Home" }).getAttribute("href")).toBe("/");
    expect(screen.getByRole("option", { name: "Harare" })).toBeTruthy();
  });

  it("routes account access to the existing Workers account screen for the same session", async () => {
    vi.spyOn(workersApi, "getAccountMe").mockResolvedValue({ account: null });
    vi.spyOn(workersApi, "listLocations").mockResolvedValue([]);

    render(<SekayiJobsApp />);
    expect(screen.getByRole("link", { name: /Browse SekayiWorkers/ }).getAttribute("href"))
      .toBe("/workers");
    fireEvent.click(await screen.findByRole("button", { name: /Office assistant/i }));

    expect(screen.getByRole("link", { name: "Open Sekayi account" }).getAttribute("href"))
      .toBe("/workers?section=account");
  });
});
