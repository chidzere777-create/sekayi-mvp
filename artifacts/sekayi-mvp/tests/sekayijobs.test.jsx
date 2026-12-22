// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import SekayiJobs from "../src/modules/workers/SekayiJobs.jsx";

const mocks = vi.hoisted(() => ({
  apply: vi.fn(),
  invalidate: vi.fn(),
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidate }),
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
    useCreateJobsVacancy: () => mutation(),
    useGetMyJobsCandidate: () => query({ id: "candidate-1", displayName: "Candidate", skills: [], visibility: "private" }),
    useGetMyJobsEmployer: () => query(null),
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
    useListMyJobsApplications: () => query([]),
    useListMyJobsVacancies: () => query([]),
    useMarkJobsNotificationRead: () => mutation(),
    useSaveMyJobsCandidate: () => mutation(),
    useSaveMyJobsEmployer: () => mutation(),
    useUpdateJobsApplicationStatus: () => mutation(),
    useUpdateMyJobsVacancy: () => mutation(),
    useWithdrawJobsApplication: () => mutation(),
  };
});

describe("SekayiJobs candidate contact consent", () => {
  beforeEach(() => mocks.apply.mockReset().mockResolvedValue({}));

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
});
