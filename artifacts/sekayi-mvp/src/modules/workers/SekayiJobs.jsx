import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetMyJobsCandidateQueryKey, getGetMyJobsEmployerQueryKey, getGetPublicJobsVacancyQueryKey,
  getListJobVacanciesQueryKey, getListJobsEmployerApplicationsQueryKey,
  getListJobsNotificationsQueryKey, getListMyJobsApplicationsQueryKey,
  getListMyJobsVacanciesQueryKey, useApplyToJobsVacancy, useCreateJobsVacancy,
  useGetMyJobsCandidate, useGetMyJobsEmployer, useGetPublicJobsVacancy,
  useListJobVacancies, useListJobsEmployerApplications, useListJobsNotifications,
  useListMyJobsApplications, useListMyJobsVacancies, useMarkJobsNotificationRead,
  useSaveMyJobsCandidate, useSaveMyJobsEmployer, useUpdateJobsApplicationStatus,
  useUpdateMyJobsVacancy, useWithdrawJobsApplication, useTransitionMyJobsVacancy,
  useRevokeJobsApplicationContactConsent,
} from "@workspace/api-client-react";
import {
  ArrowLeft, Bell, BriefcaseBusiness, Building2, Check, ChevronRight,
  ClipboardList, LockKeyhole, MapPin, Search, ShieldCheck, UserRound,
} from "lucide-react";
import "./SekayiJobs.css";

/** @typedef {import("@workspace/api-client-react").JobsVacancy} JobsVacancy */
/** @typedef {import("@workspace/api-client-react").JobsVacancyInput} JobsVacancyInput */
/** @typedef {import("@workspace/api-client-react").JobsCandidate} JobsCandidate */
/** @typedef {import("@workspace/api-client-react").JobsCandidateInput} JobsCandidateInput */
/** @typedef {import("@workspace/api-client-react").JobsEmployer} JobsEmployer */
/** @typedef {import("@workspace/api-client-react").JobsEmployerInput} JobsEmployerInput */
/** @typedef {import("@workspace/api-client-react").JobsApplication} JobsApplication */
/** @typedef {import("@workspace/api-client-react").JobsNotification} JobsNotification */
/** @typedef {import("@workspace/api-client-react").JobsApplicationStatusInputStatus} JobsApplicationStatus */
/** @typedef {JobsEmployerInput} EmployerDraft */
/** @typedef {Omit<JobsCandidateInput, "skills"> & { skills: string }} CandidateDraft */
/** @typedef {Omit<JobsVacancyInput, "location" | "salaryMin" | "salaryMax"> & { location: string; salaryMin: string; salaryMax: string }} VacancyDraft */
/** @typedef {"vacancies" | "employer" | "candidate"} JobsSection */

/** @type {JobsVacancyInput["employmentType"][]} */
const EMPLOYMENT = ["full_time", "part_time", "contract", "temporary", "internship"];
/** @type {JobsVacancyInput["workplaceType"][]} */
const WORKPLACE_TYPES = ["onsite", "hybrid", "remote"];
/** @type {NonNullable<JobsVacancyInput["salaryType"]>[]} */
const SALARY_TYPES = ["fixed", "range", "negotiable", "not_disclosed"];
/** @type {JobsApplicationStatus[]} */
const APPLICATION_STATUSES = ["under_review", "shortlisted", "interview", "offered", "hired", "rejected"];
/** @type {Record<string, JobsApplicationStatus[]>} */
const NEXT_STATUSES = {
  submitted: ["under_review", "rejected"],
  under_review: ["shortlisted", "interview", "offered", "rejected"],
  shortlisted: ["interview", "offered", "rejected"],
  interview: ["offered", "rejected"],
  offered: ["hired", "rejected"],
};
/** @param {string | null | undefined} value */
const pretty = (value = "") => String(value).replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());
/** @param {number | string | null | undefined} value */
const money = (value) => value == null || value === "" ? "" : `$${Number(value).toLocaleString()}`;
/** @param {JobsVacancy} job */
const salary = (job) => {
  if (job.salaryType === "negotiable") return "Negotiable";
  if (job.salaryType === "not_disclosed") return "Salary not disclosed";
  if (job.salaryMin != null && job.salaryMax != null) return `${money(job.salaryMin)} – ${money(job.salaryMax)}`;
  if (job.salaryMin != null) return `From ${money(job.salaryMin)}`;
  if (job.salaryMax != null) return `Up to ${money(job.salaryMax)}`;
  return "";
};
/** @type {VacancyDraft} */
const blankVacancy = {
  title: "", description: "", location: "", employmentType: "full_time",
  workplaceType: "onsite", salaryType: "not_disclosed", salaryMin: "", salaryMax: "",
};
/** @type {CandidateDraft} */
const blankCandidate = {
  displayName: "", summary: "", skills: "", experience: "", education: "",
  privateEmail: "", privatePhone: "",
};
/** @type {EmployerDraft} */
const blankEmployer = { employerType: "company", displayName: "", description: "", contactEmail: "", contactPhone: "" };

/** @param {string} value @returns {JobsVacancyInput["employmentType"]} */
function employmentType(value) {
  return EMPLOYMENT.includes(/** @type {JobsVacancyInput["employmentType"]} */ (value))
    ? /** @type {JobsVacancyInput["employmentType"]} */ (value)
    : "full_time";
}

/** @param {string} value @returns {JobsVacancyInput["workplaceType"]} */
function workplaceType(value) {
  return WORKPLACE_TYPES.includes(/** @type {JobsVacancyInput["workplaceType"]} */ (value))
    ? /** @type {JobsVacancyInput["workplaceType"]} */ (value)
    : "onsite";
}

/** @param {string} value @returns {NonNullable<JobsVacancyInput["salaryType"]>} */
function salaryType(value) {
  return SALARY_TYPES.includes(/** @type {NonNullable<JobsVacancyInput["salaryType"]>} */ (value))
    ? /** @type {NonNullable<JobsVacancyInput["salaryType"]>} */ (value)
    : "not_disclosed";
}

/** @param {string} value @returns {JobsEmployerInput["employerType"]} */
function employerType(value) {
  return value === "individual" ? "individual" : "company";
}

/** @param {string} value @returns {value is JobsApplicationStatus} */
function isApplicationStatus(value) {
  return APPLICATION_STATUSES.includes(/** @type {JobsApplicationStatus} */ (value));
}

/** @param {JobsVacancy} vacancy @returns {VacancyDraft} */
function vacancyDraftFrom(vacancy) {
  return {
    title: vacancy.title,
    description: vacancy.description,
    location: vacancy.location ?? "",
    employmentType: vacancy.employmentType,
    workplaceType: vacancy.workplaceType,
    salaryType: vacancy.salaryType ?? "not_disclosed",
    salaryMin: vacancy.salaryMin == null ? "" : String(vacancy.salaryMin),
    salaryMax: vacancy.salaryMax == null ? "" : String(vacancy.salaryMax),
  };
}

/** @param {JobsEmployer | null | undefined} employer @returns {EmployerDraft} */
function employerDraftFrom(employer) {
  return {
    employerType: employer?.employerType ?? "company",
    displayName: employer?.displayName ?? "",
    description: employer?.description ?? "",
    contactEmail: employer?.contactEmail ?? "",
    contactPhone: employer?.contactPhone ?? "",
  };
}

/** @param {JobsCandidate | null | undefined} candidate @returns {CandidateDraft} */
function candidateDraftFrom(candidate) {
  return {
    displayName: candidate?.displayName ?? "",
    summary: candidate?.summary ?? "",
    skills: Array.isArray(candidate?.skills) ? candidate.skills.join(", ") : "",
    experience: candidate?.experience ?? "",
    education: candidate?.education ?? "",
    privateEmail: candidate?.privateEmail ?? "",
    privatePhone: candidate?.privatePhone ?? "",
  };
}

/** @param {{ title: string; children?: import("react").ReactNode; action?: string; onAction?: () => void; error?: boolean }} props */
function State({ title, children, action, onAction, error = false }) {
  return <div className={`jobs-state${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>
    <span className="jobs-state-mark"><BriefcaseBusiness size={21} /></span>
    <div><h3>{title}</h3><p>{children}</p>{action && <button className="jobs-button secondary" onClick={onAction}>{action}</button>}</div>
  </div>;
}

/** @param {{ status: string; accountHref?: string; onRetry?: () => void }} props */
function AccountAccessState({ status, accountHref, onRetry }) {
  if (status === "loading") {
    return <div className="jobs-skeleton" role="status" aria-label="Checking your Sekayi account" />;
  }

  const failed = status === "error";
  const expired = status === "expired";
  const title = failed
    ? "Account check unavailable"
    : expired
      ? "Your Sekayi session expired or is invalid"
      : "Sign in to your Sekayi account";
  const message = failed
    ? "We couldn't check your account right now. Your session has not been changed."
    : expired
      ? "Continue to your Sekayi account to sign in again or recover access."
      : "Use your existing Sekayi account to continue.";

  return <div className={`jobs-state${failed ? " is-error" : ""}`} role={failed ? "alert" : "status"}>
    <span className="jobs-state-mark"><LockKeyhole size={20} /></span>
    <div>
      <h3>{title}</h3>
      <p>{message}</p>
      {failed
        ? <button type="button" className="jobs-button secondary" onClick={onRetry}>Retry account check</button>
        : accountHref && <a className="jobs-button primary jobs-button-link" href={accountHref}>Open Sekayi account</a>}
    </div>
  </div>;
}

/** @param {{ label: string; children?: import("react").ReactNode; wide?: boolean }} props */
function Field({ label, children, wide = false }) {
  return <label className={`jobs-field${wide ? " is-wide" : ""}`}><span>{label}</span>{children}</label>;
}

/** @param {{ initial: VacancyDraft; busy: boolean; onCancel: () => void; onSave: (data: JobsVacancyInput & { submit: boolean }) => void }} props */
function VacancyForm({ initial, busy, onCancel, onSave }) {
  const [form, setForm] = useState(() => ({ ...blankVacancy, ...initial }));
  /** @param {"title" | "description" | "location" | "salaryMin" | "salaryMax"} key */
  const setText = (key) => (/** @type {import("react").ChangeEvent<HTMLInputElement | HTMLTextAreaElement>} */ event) =>
    setForm((old) => ({ ...old, [key]: event.target.value }));
  /** @param {import("react").FormEvent<HTMLFormElement>} event */
  function submit(event) {
    event.preventDefault();
    onSave({
      ...form,
      salaryMin: form.salaryMin === "" ? null : Number(form.salaryMin),
      salaryMax: form.salaryMax === "" ? null : Number(form.salaryMax),
      submit: /** @type {HTMLButtonElement | null} */ (event.nativeEvent.submitter)?.value === "submit",
    });
  }
  return <form className="jobs-form-grid" onSubmit={submit}>
    <Field label="Role title"><input required minLength={3} maxLength={160} value={form.title} onChange={setText("title")} /></Field>
    <Field label="Location"><input maxLength={160} placeholder="Town or city" value={form.location} onChange={setText("location")} /></Field>
    <Field label="Employment type"><select value={form.employmentType} onChange={(event) => setForm((old) => ({ ...old, employmentType: employmentType(event.target.value) }))}>{EMPLOYMENT.map((v) => <option key={v} value={v}>{pretty(v)}</option>)}</select></Field>
    <Field label="Workplace"><select value={form.workplaceType} onChange={(event) => setForm((old) => ({ ...old, workplaceType: workplaceType(event.target.value) }))}>{WORKPLACE_TYPES.map((value) => <option key={value} value={value}>{pretty(value)}</option>)}</select></Field>
    <Field label="Salary"><select value={form.salaryType || "not_disclosed"} onChange={(event) => setForm((old) => ({ ...old, salaryType: salaryType(event.target.value) }))}>{SALARY_TYPES.map((value) => <option key={value} value={value}>{pretty(value)}</option>)}</select></Field>
    {(form.salaryType === "range" || form.salaryType === "fixed") && <><Field label="From (USD)"><input type="number" min={0} value={form.salaryMin} onChange={setText("salaryMin")} /></Field><Field label="To (USD)"><input type="number" min={0} value={form.salaryMax} onChange={setText("salaryMax")} /></Field></>}
    <Field label="Role description" wide><textarea required minLength={20} maxLength={12000} rows={7} value={form.description} onChange={setText("description")} /></Field>
    <div className="jobs-form-actions is-wide"><button type="button" className="jobs-button secondary" onClick={onCancel}>Cancel</button><button type="submit" value="draft" className="jobs-button secondary" disabled={busy}>{busy ? "Saving…" : "Save draft"}</button><button type="submit" value="submit" className="jobs-button primary" disabled={busy}>{busy ? "Saving…" : "Submit for review"}</button></div>
  </form>;
}

/** @param {{ locations?: Array<{ slug: string; name: string; locationType: string }>; locationsStatus?: string; onRetryLocations?: () => void; workersHref?: string; accountHref?: string; account?: unknown; accountStatus?: string; onRetryAccount?: () => void }} props */
export default function SekayiJobs({
  locations = [],
  locationsStatus = "ready",
  onRetryLocations,
  workersHref,
  accountHref,
  account = null,
  accountStatus = account ? "authenticated" : "anonymous",
  onRetryAccount,
}) {
  const queryClient = useQueryClient();
  /** @type {[JobsSection, (value: JobsSection) => void]} */
  const [section, setSection] = useState("vacancies");
  const [selectedId, setSelectedId] = useState("");
  const [search, setSearch] = useState("");
  const [location, setLocation] = useState("");
  const [type, setType] = useState("all");
  const [editingVacancy, setEditingVacancy] = useState(/** @type {JobsVacancy | null} */ (null));
  const [showVacancyForm, setShowVacancyForm] = useState(false);
  const [candidateDraft, setCandidateDraft] = useState(/** @type {CandidateDraft | null} */ (null));
  const [employerDraft, setEmployerDraft] = useState(/** @type {EmployerDraft | null} */ (null));
  const [coverNote, setCoverNote] = useState("");
  const [consent, setConsent] = useState(false);
  const [notice, setNotice] = useState("");
  const [failure, setFailure] = useState("");

  const jobsQuery = useListJobVacancies();
  const selectedQuery = useGetPublicJobsVacancy(selectedId || "", { query: { enabled: Boolean(selectedId), queryKey: getGetPublicJobsVacancyQueryKey(selectedId || "") } });
  const employerQuery = useGetMyJobsEmployer({ query: { enabled: Boolean(account), queryKey: getGetMyJobsEmployerQueryKey() } });
  const vacancyQuery = useListMyJobsVacancies({ query: { enabled: Boolean(account), queryKey: getListMyJobsVacanciesQueryKey() } });
  const candidateQuery = useGetMyJobsCandidate({ query: { enabled: Boolean(account), queryKey: getGetMyJobsCandidateQueryKey() } });
  const applicationsQuery = useListMyJobsApplications({ query: { enabled: Boolean(account), queryKey: getListMyJobsApplicationsQueryKey() } });
  const employerApplicationsQuery = useListJobsEmployerApplications({ query: { enabled: Boolean(account), queryKey: getListJobsEmployerApplicationsQueryKey() } });
  const notificationsQuery = useListJobsNotifications({ query: { enabled: Boolean(account), queryKey: getListJobsNotificationsQueryKey() } });
  const saveEmployer = useSaveMyJobsEmployer();
  const createVacancy = useCreateJobsVacancy();
  const updateVacancy = useUpdateMyJobsVacancy();
  const saveCandidate = useSaveMyJobsCandidate();
  const apply = useApplyToJobsVacancy();
  const withdraw = useWithdrawJobsApplication();
  const updateApplication = useUpdateJobsApplicationStatus();
  const transitionVacancy = useTransitionMyJobsVacancy();
  const revokeContactConsent = useRevokeJobsApplicationContactConsent();
  const markRead = useMarkJobsNotificationRead();

  /** @param {...import("@tanstack/react-query").QueryKey} keys */
  const invalidate = (...keys) => keys.forEach((queryKey) => queryClient.invalidateQueries({ queryKey }));
  /** @type {JobsVacancy[]} */
  const publicVacancies = Array.isArray(jobsQuery.data) ? jobsQuery.data : [];
  const visibleVacancies = useMemo(() => publicVacancies.filter((/** @type {JobsVacancy} */ job) => {
    const q = search.trim().toLowerCase();
    return (!q || `${job.title} ${job.employer} ${job.location} ${job.description}`.toLowerCase().includes(q))
      && (!location || (job.location || "").toLowerCase().includes(location.toLowerCase()))
      && (type === "all" || job.employmentType === type);
  }), [publicVacancies, search, location, type]);
  const candidate = candidateQuery.data;
  const employer = employerQuery.data;
  const chosen = selectedQuery.data || publicVacancies.find((job) => String(job.id) === selectedId);
  /** @param {unknown} error */
  const errorMessage = (error) => error instanceof Error ? error.message : "Something went wrong. Please try again.";

  useEffect(() => {
    if (section === "employer" && !employerQuery.isLoading && employerDraft === null && employerQuery.data) {
      setEmployerDraft(employerDraftFrom(employerQuery.data));
    }
  }, [section, employerQuery.data, employerQuery.isLoading, employerDraft]);

  useEffect(() => {
    setConsent(false);
    setCoverNote("");
  }, [selectedId]);

  useEffect(() => {
    if (section === "candidate" && !candidateQuery.isLoading && candidateDraft === null && candidateQuery.data) {
      setCandidateDraft(candidateDraftFrom(candidateQuery.data));
    }
  }, [section, candidateQuery.data, candidateQuery.isLoading, candidateDraft]);

  /** @param {() => Promise<unknown>} fn @param {string} success @param {import("@tanstack/react-query").QueryKey[]} keys */
  const doAction = async (fn, success, keys) => {
    setFailure(""); setNotice("");
    try { await fn(); setNotice(success); invalidate(...keys); return true; }
    catch (error) { setFailure(errorMessage(error)); return false; }
  };

  /** @param {JobsSection} next */
  function selectSection(next) {
    setSection(next); setNotice(""); setFailure("");
    if (next === "candidate" && candidate) setCandidateDraft(candidateDraftFrom(candidate));
    if (next === "employer" && employer) setEmployerDraft(employerDraftFrom(employer));
  }

  /** @param {import("react").FormEvent<HTMLFormElement>} event */
  function saveEmployerForm(event) {
    event.preventDefault();
    const draft = employerDraft || employerDraftFrom(employer);
    const data = {
      employerType: draft.employerType,
      displayName: draft.displayName.trim(),
      description: draft.description?.trim() || null,
      contactEmail: draft.contactEmail?.trim() || null,
      contactPhone: draft.contactPhone?.trim() || null,
    };
    doAction(() => saveEmployer.mutateAsync({ data }), "Employer profile saved.", [getGetMyJobsEmployerQueryKey()]);
  }

  /** @param {import("react").FormEvent<HTMLFormElement>} event */
  function saveCandidateForm(event) {
    event.preventDefault();
    const draft = candidateDraft || candidateDraftFrom(candidate);
    const data = {
      displayName: draft.displayName.trim(),
      summary: draft.summary?.trim() || null,
      skills: draft.skills.split(",").map((skill) => skill.trim()).filter(Boolean).slice(0, 30),
      experience: draft.experience?.trim() || null,
      education: draft.education?.trim() || null,
      privateEmail: draft.privateEmail?.trim() || null,
      privatePhone: draft.privatePhone?.trim() || null,
    };
    doAction(() => saveCandidate.mutateAsync({ data: {
      ...data,
    } }), "Private candidate profile saved.", [getGetMyJobsCandidateQueryKey()]);
  }

  /** @param {JobsVacancyInput & { submit: boolean }} data */
  function vacancyPayload(data) {
    return {
      title: data.title.trim(),
      description: data.description.trim(),
      location: data.location?.trim() || null,
      employmentType: data.employmentType,
      workplaceType: data.workplaceType,
      salaryType: data.salaryType,
      salaryMin: data.salaryMin ?? null,
      salaryMax: data.salaryMax ?? null,
      submit: data.submit,
    };
  }

  /** @param {JobsVacancyInput & { submit: boolean }} data */
  async function submitVacancy(data) {
    const action = editingVacancy
      ? () => updateVacancy.mutateAsync({ vacancyId: editingVacancy.id, data: vacancyPayload(data) })
      : () => createVacancy.mutateAsync({ data: vacancyPayload(data) });
    const success = await doAction(action, data.submit ? "Vacancy submitted for review." : "Vacancy draft saved.", [getListMyJobsVacanciesQueryKey(), getListJobVacanciesQueryKey()]);
    if (success) { setShowVacancyForm(false); setEditingVacancy(null); }
  }

  /** @param {import("react").FormEvent<HTMLFormElement>} event */
  function submitApplication(event) {
    event.preventDefault();
    void doAction(() => apply.mutateAsync({
      vacancyId: selectedId,
      data: { coverNote: coverNote.trim() || null, shareContactDetails: consent },
    }), "Your application has been sent.", [getListMyJobsApplicationsQueryKey(), getListJobsNotificationsQueryKey()])
      .then((success) => { if (success) { setCoverNote(""); setConsent(false); } });
  }

  /** @type {JobsApplication[]} */
  const myApplications = Array.isArray(applicationsQuery.data) ? applicationsQuery.data : [];
  /** @type {JobsApplication[]} */
  const employerApplications = Array.isArray(employerApplicationsQuery.data) ? employerApplicationsQuery.data : [];
  /** @type {JobsNotification[]} */
  const notifications = Array.isArray(notificationsQuery.data) ? notificationsQuery.data : [];
  /** @type {JobsVacancy[]} */
  const myVacancies = Array.isArray(vacancyQuery.data) ? vacancyQuery.data : [];

  return <section className="sekayi-jobs" aria-labelledby="workers-jobs-title" data-testid="section-sekayi-jobs">
    <header className="jobs-hero">
      <div className="jobs-hero-copy">
        <span className="jobs-eyebrow"><span className="jobs-live-dot" /> SEKAYI / EMPLOYMENT</span>
        <h1 id="workers-jobs-title">A better route<br />to your next role.</h1>
        <p>Real vacancies from local employers. Private profiles. Applications shared on your terms.</p>
        <div className="jobs-trustline"><ShieldCheck size={16} /> Reviewed vacancies <span /> Zimbabwe-wide</div>
      </div>
      <div className="jobs-hero-index" aria-hidden="true"><strong>01</strong><span>Find work<br />that moves you.</span></div>
    </header>
    <nav className="jobs-nav" aria-label="Jobs areas">
      {[
        ["vacancies", BriefcaseBusiness, "Find a job"],
        ["employer", Building2, "For employers"],
        ["candidate", UserRound, "My profile"],
      ].map(([id, Icon, label]) => <button key={id} type="button" aria-pressed={section === id} className={section === id ? "is-current" : ""} onClick={() => selectSection(id)}><Icon size={17} />{label}<ChevronRight size={15} className="jobs-nav-arrow" /></button>)}
    </nav>
    {(notice || failure) && <div className={`jobs-flash${failure ? " error" : ""}`} role={failure ? "alert" : "status"}>{failure || notice}</div>}

    {section === "vacancies" && !chosen && <div className="jobs-content">
      <div className="jobs-section-title"><div><span className="jobs-kicker">The opportunity board</span><h2>Open vacancies</h2></div><span className="jobs-count">{jobsQuery.isLoading ? "…" : `${visibleVacancies.length} roles`}</span></div>
      <div className="jobs-filters">
        <label className="jobs-search"><Search size={17} /><input aria-label="Search roles" placeholder="Role, employer or keyword" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
        <label><span className="sr-only">Location</span><MapPin size={16} /><select aria-label="Filter by location" value={location} disabled={locationsStatus === "loading"} onChange={(e) => setLocation(e.target.value)}><option value="">{locationsStatus === "loading" ? "Loading locations…" : "All locations"}</option>{locations.filter((item) => item.locationType === "city").map((item) => <option key={item.slug} value={item.name}>{item.name}</option>)}</select></label>
        <label><span className="sr-only">Employment type</span><select aria-label="Filter by employment type" value={type} onChange={(e) => setType(e.target.value)}><option value="all">All work types</option>{EMPLOYMENT.map((item) => <option value={item} key={item}>{pretty(item)}</option>)}</select></label>
      </div>
      {locationsStatus === "error" && <State title="Locations unavailable" error action="Retry locations" onAction={onRetryLocations}>The location list could not be loaded. You can still search vacancies by text.</State>}
      {jobsQuery.isLoading ? <div className="jobs-skeleton-list" aria-label="Loading vacancies">{[1,2,3].map((n) => <div className="jobs-skeleton" key={n} />)}</div>
        : jobsQuery.isError ? <State title="Vacancies could not load" error action="Try again" onAction={() => jobsQuery.refetch()}>{errorMessage(jobsQuery.error)}</State>
        : visibleVacancies.length === 0 ? <State title={publicVacancies.length ? "No roles match those filters" : "No published vacancies yet"}>{publicVacancies.length ? "Adjust the search or location and try again." : "Only reviewed, real employer vacancies appear here. Check back soon."}</State>
        : <div className="jobs-vacancy-list">{visibleVacancies.map((job) => <button type="button" className="jobs-vacancy-row" key={job.id} onClick={() => setSelectedId(String(job.id))}>
          <span className="jobs-vacancy-monogram">{(job.employer || "S").slice(0,1).toUpperCase()}</span><span className="jobs-vacancy-main"><small>{job.employer || "Employer"} <i>·</i> {pretty(job.employmentType)}</small><strong>{job.title}</strong><span className="jobs-vacancy-meta">{job.location && <span><MapPin size={14} />{job.location}</span>}{salary(job) && <span>{salary(job)}</span>}</span></span><ChevronRight size={18} className="jobs-row-arrow" />
        </button>)}</div>}
      {workersHref && <a className="jobs-text-link" href={workersHref}>Looking for a service provider instead? Browse SekayiWorkers</a>}
    </div>}

    {section === "vacancies" && chosen && <div className="jobs-content">
      <button className="jobs-back" onClick={() => setSelectedId("")}><ArrowLeft size={16} /> All vacancies</button>
      {selectedQuery.isLoading ? <div className="jobs-skeleton" /> : selectedQuery.isError ? <State title="Vacancy details unavailable" error action="Back to vacancies" onAction={() => setSelectedId("")}>{errorMessage(selectedQuery.error)}</State> : <div className="jobs-detail-layout">
        <article className="jobs-detail"><span className="jobs-kicker">VACANCY / {pretty(chosen.employmentType)}</span><h2>{chosen.title}</h2><p className="jobs-employer-line">{chosen.employer}</p><div className="jobs-detail-facts">{chosen.location && <span><MapPin size={15} />{chosen.location}</span>}<span>{pretty(chosen.workplaceType)}</span>{salary(chosen) && <span>{salary(chosen)}</span>}</div><div className="jobs-description"><h3>About the role</h3><p>{chosen.description}</p></div><p className="jobs-review-note"><ShieldCheck size={16} /> This vacancy has been reviewed by Sekayi Jobs.</p></article>
        <aside className="jobs-apply-panel"><div className="jobs-apply-icon"><ClipboardList size={19} /></div><span className="jobs-kicker">YOUR NEXT STEP</span><h3>Apply for this role</h3>
          {!account ? <AccountAccessState status={accountStatus} accountHref={accountHref} onRetry={onRetryAccount} />
          : candidateQuery.isLoading ? <div className="jobs-skeleton" aria-label="Loading candidate profile" />
          : !candidate ? <><p>Set up your private candidate profile before applying. Your details are never publicly searchable.</p><button type="button" className="jobs-button primary" onClick={() => selectSection("candidate")}>Create candidate profile</button></>
          : <form onSubmit={submitApplication}><label className="jobs-field"><span>Note to the employer <em>Optional</em></span><textarea rows="5" maxLength="4000" placeholder="Share why this role interests you…" value={coverNote} onChange={(e) => setCoverNote(e.target.value)} /></label><label className="jobs-consent"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /><span><strong>Share my contact details with this employer</strong><small>Your private email and phone are only shared for this application when you choose this.</small></span></label><button className="jobs-button primary" disabled={apply.isPending}>{apply.isPending ? "Sending…" : "Submit application"}</button></form>}
        </aside>
      </div>}
    </div>}

    {section === "employer" && <div className="jobs-content">
      <div className="jobs-section-title"><div><span className="jobs-kicker">Employer workspace</span><h2>Build your team</h2></div></div>
       {!account ? <AccountAccessState status={accountStatus} accountHref={accountHref} onRetry={onRetryAccount} />
      : employerQuery.isLoading ? <div className="jobs-skeleton" />
      : employerQuery.isError ? <State title="Employer profile unavailable" error action="Try again" onAction={() => employerQuery.refetch()}>{errorMessage(employerQuery.error)}</State>
      : <div className="jobs-dashboard-grid">
        <section className="jobs-card">
          <div className="jobs-card-heading"><div><span className="jobs-kicker">01 / ORGANISATION</span><h3>{employer ? "Employer profile" : "Set up your employer profile"}</h3></div><Building2 size={19} /></div>
          <form className="jobs-form-grid" onSubmit={saveEmployerForm}>
            <Field label="Employer type"><select value={employerDraft?.employerType ?? employer?.employerType ?? "company"} onChange={(e) => setEmployerDraft({ ...(employerDraft || employerDraftFrom(employer)), employerType: employerType(e.target.value) })}><option value="company">COMPANY</option><option value="individual">INDIVIDUAL</option></select></Field>
            <Field label="Display name"><input required maxLength={160} value={employerDraft?.displayName ?? employer?.displayName ?? ""} onChange={(e) => setEmployerDraft({ ...(employerDraft || employerDraftFrom(employer)), displayName: e.target.value })} /></Field>
            <Field label="Contact email"><input type="email" value={employerDraft?.contactEmail ?? employer?.contactEmail ?? ""} onChange={(e) => setEmployerDraft({ ...(employerDraft || employerDraftFrom(employer)), contactEmail: e.target.value })} /></Field>
            <Field label="Contact phone"><input value={employerDraft?.contactPhone ?? employer?.contactPhone ?? ""} onChange={(e) => setEmployerDraft({ ...(employerDraft || employerDraftFrom(employer)), contactPhone: e.target.value })} /></Field>
            <Field label="About your organisation" wide><textarea rows={3} maxLength={4000} value={employerDraft?.description ?? employer?.description ?? ""} onChange={(e) => setEmployerDraft({ ...(employerDraft || employerDraftFrom(employer)), description: e.target.value })} /></Field>
            <div className="jobs-form-actions is-wide"><button type="button" className="jobs-button secondary" onClick={() => setEmployerDraft(employerDraftFrom(employer))}>Reset</button><button className="jobs-button primary" disabled={saveEmployer.isPending}>{saveEmployer.isPending ? "Saving…" : "Save employer profile"}</button></div>
          </form>
        </section>
        <section className="jobs-card">
          <div className="jobs-card-heading"><div><span className="jobs-kicker">02 / OPEN ROLES</span><h3>Your vacancies</h3></div><button className="jobs-button primary compact" disabled={!employer} onClick={() => { setEditingVacancy(null); setShowVacancyForm((v) => !v); }}>Post vacancy</button></div>
          {!employer && <p className="jobs-inline-note">Save an employer profile before posting a vacancy.</p>}
          {showVacancyForm && <div className="jobs-editor"><h4>{editingVacancy ? "Edit vacancy" : "New vacancy"}</h4><VacancyForm initial={editingVacancy ? vacancyDraftFrom(editingVacancy) : blankVacancy} busy={createVacancy.isPending || updateVacancy.isPending} onCancel={() => { setShowVacancyForm(false); setEditingVacancy(null); }} onSave={submitVacancy} /></div>}
          {vacancyQuery.isLoading ? <div className="jobs-skeleton" /> : vacancyQuery.isError ? <State title="Your vacancies could not load" error action="Retry" onAction={() => vacancyQuery.refetch()}>{errorMessage(vacancyQuery.error)}</State> : myVacancies.length ? <div className="jobs-own-list">{myVacancies.map((job) => <article key={job.id}><div><strong>{job.title}</strong><span>{pretty(job.status)}{job.location ? ` · ${job.location}` : ""}</span></div>{["draft", "rejected"].includes(job.status) && <button className="jobs-button secondary compact" onClick={() => { setEditingVacancy(job); setShowVacancyForm(true); }}>Edit</button>}{job.status === "published" && <><button className="jobs-button secondary compact" disabled={transitionVacancy.isPending} onClick={() => doAction(() => transitionVacancy.mutateAsync({ vacancyId: job.id, data: { action: "pause" } }), "Vacancy paused.", [getListMyJobsVacanciesQueryKey(), getListJobVacanciesQueryKey()])}>Pause</button><button className="jobs-button secondary compact" disabled={transitionVacancy.isPending} onClick={() => window.confirm("Close this vacancy? This cannot be undone.") && doAction(() => transitionVacancy.mutateAsync({ vacancyId: job.id, data: { action: "close" } }), "Vacancy closed.", [getListMyJobsVacanciesQueryKey(), getListJobVacanciesQueryKey()])}>Close</button></>}{job.status === "paused" && <><button className="jobs-button secondary compact" disabled={transitionVacancy.isPending} onClick={() => doAction(() => transitionVacancy.mutateAsync({ vacancyId: job.id, data: { action: "resume" } }), "Vacancy resumed.", [getListMyJobsVacanciesQueryKey(), getListJobVacanciesQueryKey()])}>Resume</button><button className="jobs-button secondary compact" disabled={transitionVacancy.isPending} onClick={() => window.confirm("Close this vacancy? This cannot be undone.") && doAction(() => transitionVacancy.mutateAsync({ vacancyId: job.id, data: { action: "close" } }), "Vacancy closed.", [getListMyJobsVacanciesQueryKey(), getListJobVacanciesQueryKey()])}>Close</button></>}</article>)}</div> : <State title="No vacancies posted">Create a vacancy when your employer profile is ready. Every submission is reviewed before publication.</State>}
        </section>
        <section className="jobs-card jobs-applicants-card">
          <div className="jobs-card-heading"><div><span className="jobs-kicker">03 / CANDIDATES</span><h3>Applications received</h3></div><UserRound size={19} /></div>
          {employerApplicationsQuery.isLoading ? <div className="jobs-skeleton" /> : employerApplicationsQuery.isError ? <State title="Applications unavailable" error action="Retry" onAction={() => employerApplicationsQuery.refetch()}>{errorMessage(employerApplicationsQuery.error)}</State> : employerApplications.length ? employerApplications.map((app) => <article className="jobs-applicant" key={app.id}><div><strong>{app.candidateName || "Candidate"}</strong><span>{pretty(app.status)}</span></div>{app.coverNote && <p>{app.coverNote}</p>}{Array.isArray(app.statusHistory) && app.statusHistory.length > 0 && <p className="jobs-status-history">History: {app.statusHistory.map((entry) => `${pretty(entry.toStatus)} · ${new Date(entry.createdAt).toLocaleDateString()}`).join(" → ")}</p>}{app.contactShared && app.contact && <p className="jobs-contact-shared">Contact shared for this application: {[app.contact.email, app.contact.phone].filter(Boolean).join(" · ")}</p>}<label className="jobs-status-control">Update status<select value={app.status} onChange={(event) => { const nextStatus = event.target.value; if (isApplicationStatus(nextStatus)) doAction(() => updateApplication.mutateAsync({ applicationId: app.id, data: { status: nextStatus } }), "Application status updated.", [getListJobsEmployerApplicationsQueryKey()]); }}><option value={app.status}>{pretty(app.status)}</option>{(NEXT_STATUSES[app.status] || []).map((status) => <option key={status} value={status}>{pretty(status)}</option>)}</select></label></article>) : <State title="No applications yet">Applications to your published vacancies will appear here.</State>}
        </section>
      </div>}
    </div>}

    {section === "candidate" && <div className="jobs-content">
      <div className="jobs-section-title"><div><span className="jobs-kicker">Candidate space</span><h2>Your profile, kept private.</h2></div></div>
       {!account ? <AccountAccessState status={accountStatus} accountHref={accountHref} onRetry={onRetryAccount} />
      : candidateQuery.isLoading ? <div className="jobs-skeleton" />
      : candidateQuery.isError ? <State title="Candidate profile unavailable" error action="Retry" onAction={() => candidateQuery.refetch()}>{errorMessage(candidateQuery.error)}</State>
      : <div className="jobs-dashboard-grid">
        <section className="jobs-card">
          <div className="jobs-card-heading"><div><span className="jobs-kicker">PRIVATE PROFILE</span><h3>{candidate ? "Your candidate profile" : "Create your profile"}</h3></div><LockKeyhole size={19} /></div>
          <p className="jobs-private-note"><LockKeyhole size={15} /> Your profile is private and is not listed in public search. Contact details are shared only when you opt in on an application.</p>
          <form className="jobs-form-grid" onSubmit={saveCandidateForm}>
            <Field label="Display name"><input required maxLength={160} value={candidateDraft?.displayName ?? candidate?.displayName ?? ""} onChange={(event) => setCandidateDraft({ ...(candidateDraft || candidateDraftFrom(candidate)), displayName: event.target.value })} /></Field>
            <Field label="Skills (comma separated)"><input maxLength={2400} placeholder="e.g. bookkeeping, customer service" value={candidateDraft?.skills ?? (candidate?.skills || []).join(", ")} onChange={(event) => setCandidateDraft({ ...(candidateDraft || candidateDraftFrom(candidate)), skills: event.target.value })} /></Field>
            <Field label="Summary" wide><textarea rows="3" maxLength="4000" value={candidateDraft?.summary ?? candidate?.summary ?? ""} onChange={(e) => setCandidateDraft({ ...(candidateDraft || candidate || blankCandidate), summary: e.target.value })} /></Field>
            <Field label="Experience" wide><textarea rows="3" maxLength="4000" value={candidateDraft?.experience ?? candidate?.experience ?? ""} onChange={(e) => setCandidateDraft({ ...(candidateDraft || candidate || blankCandidate), experience: e.target.value })} /></Field>
            <Field label="Education" wide><textarea rows="3" maxLength="4000" value={candidateDraft?.education ?? candidate?.education ?? ""} onChange={(e) => setCandidateDraft({ ...(candidateDraft || candidate || blankCandidate), education: e.target.value })} /></Field>
            <Field label="Private email"><input type="email" value={candidateDraft?.privateEmail ?? candidate?.privateEmail ?? ""} onChange={(e) => setCandidateDraft({ ...(candidateDraft || candidate || blankCandidate), privateEmail: e.target.value })} /></Field>
            <Field label="Private phone"><input value={candidateDraft?.privatePhone ?? candidate?.privatePhone ?? ""} onChange={(e) => setCandidateDraft({ ...(candidateDraft || candidate || blankCandidate), privatePhone: e.target.value })} /></Field>
            <div className="jobs-form-actions is-wide"><button className="jobs-button primary" disabled={saveCandidate.isPending}>{saveCandidate.isPending ? "Saving…" : "Save private profile"}</button></div>
          </form>
        </section>
        <section className="jobs-card">
          <div className="jobs-card-heading"><div><span className="jobs-kicker">APPLICATION HISTORY</span><h3>Your applications</h3></div><ClipboardList size={19} /></div>
          {applicationsQuery.isLoading ? <div className="jobs-skeleton" /> : applicationsQuery.isError ? <State title="Application history unavailable" error action="Retry" onAction={() => applicationsQuery.refetch()}>{errorMessage(applicationsQuery.error)}</State> : myApplications.length ? <div className="jobs-own-list">{myApplications.map((app) => <article key={app.id}><div><strong>{app.vacancyTitle || "Submitted application"}</strong><span>{pretty(app.status)}</span></div>{Array.isArray(app.statusHistory) && app.statusHistory.length > 0 && <small className="jobs-status-history">{app.statusHistory.map((entry) => `${pretty(entry.toStatus)} · ${new Date(entry.createdAt).toLocaleDateString()}`).join(" → ")}</small>}{app.contactShared && <><span className="jobs-consent-record"><Check size={14} /> Contact shared</span><p className="jobs-inline-note">Revoking prevents future access; details already viewed or copied cannot be recalled.</p><button className="jobs-button secondary compact" disabled={revokeContactConsent.isPending} onClick={() => window.confirm("Revoke contact sharing for this application?") && doAction(() => revokeContactConsent.mutateAsync({ applicationId: app.id }), "Contact sharing revoked.", [getListMyJobsApplicationsQueryKey(), getListJobsEmployerApplicationsQueryKey()])}>Revoke contact sharing</button></>}<button className="jobs-button secondary compact" disabled={withdraw.isPending || !["submitted", "under_review"].includes(app.status)} onClick={() => { if (window.confirm("Withdraw this application?")) doAction(() => withdraw.mutateAsync({ applicationId: app.id }), "Application withdrawn.", [getListMyJobsApplicationsQueryKey()]); }}>Withdraw</button></article>)}</div> : <State title="No applications yet">When you apply for a published role, its progress will be recorded here.</State>}
        </section>
        <section className="jobs-card jobs-applicants-card">
          <div className="jobs-card-heading"><div><span className="jobs-kicker">UPDATES</span><h3>Jobs notifications</h3></div><Bell size={19} /></div>
          {notificationsQuery.isLoading ? <div className="jobs-skeleton" /> : notificationsQuery.isError ? <State title="Notifications unavailable" error action="Retry" onAction={() => notificationsQuery.refetch()}>{errorMessage(notificationsQuery.error)}</State> : notifications.length ? notifications.map((item) => <article className={`jobs-notification${item.readAt ? "" : " unread"}`} key={item.id}><div><strong>{item.message}</strong><span>{pretty(item.kind)} · {item.createdAt ? new Date(item.createdAt).toLocaleDateString() : ""}</span></div>{!item.readAt && <button className="jobs-button secondary compact" onClick={() => doAction(() => markRead.mutateAsync({ notificationId: item.id }), "Notification marked as read.", [getListJobsNotificationsQueryKey()])}>Mark read</button>}</article>) : <State title="All caught up">Updates about your applications will appear here.</State>}
        </section>
      </div>}
    </div>}
  </section>;
}
