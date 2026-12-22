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
  useUpdateMyJobsVacancy, useWithdrawJobsApplication,
} from "@workspace/api-client-react";
import {
  ArrowLeft, Bell, BriefcaseBusiness, Building2, Check, ChevronRight,
  ClipboardList, LockKeyhole, MapPin, Search, ShieldCheck, UserRound,
} from "lucide-react";
import "./SekayiJobs.css";

const EMPLOYMENT = ["full_time", "part_time", "contract", "temporary", "internship"];
const NEXT_STATUSES = {
  submitted: ["under_review", "rejected"],
  under_review: ["shortlisted", "interview", "offered", "rejected"],
  shortlisted: ["interview", "offered", "rejected"],
  interview: ["offered", "rejected"],
  offered: ["hired", "rejected"],
};
const pretty = (value = "") => String(value).replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());
const money = (value) => value == null || value === "" ? "" : `$${Number(value).toLocaleString()}`;
const salary = (job) => {
  if (job.salaryType === "negotiable") return "Negotiable";
  if (job.salaryType === "not_disclosed") return "Salary not disclosed";
  if (job.salaryMin != null && job.salaryMax != null) return `${money(job.salaryMin)} – ${money(job.salaryMax)}`;
  if (job.salaryMin != null) return `From ${money(job.salaryMin)}`;
  if (job.salaryMax != null) return `Up to ${money(job.salaryMax)}`;
  return "";
};
const blankVacancy = {
  title: "", description: "", location: "", employmentType: "full_time",
  workplaceType: "onsite", salaryType: "not_disclosed", salaryMin: "", salaryMax: "",
};
const blankCandidate = {
  displayName: "", summary: "", skills: "", experience: "", education: "",
  privateEmail: "", privatePhone: "",
};
const blankEmployer = { employerType: "company", displayName: "", description: "", contactEmail: "", contactPhone: "" };

function State({ title, children, action, onAction, error = false }) {
  return <div className={`jobs-state${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>
    <span className="jobs-state-mark"><BriefcaseBusiness size={21} /></span>
    <div><h3>{title}</h3><p>{children}</p>{action && <button className="jobs-button secondary" onClick={onAction}>{action}</button>}</div>
  </div>;
}

function Field({ label, children, wide = false }) {
  return <label className={`jobs-field${wide ? " is-wide" : ""}`}><span>{label}</span>{children}</label>;
}

function VacancyForm({ initial = blankVacancy, busy, onCancel, onSave }) {
  const [form, setForm] = useState({ ...blankVacancy, ...initial });
  const set = (key) => (event) => setForm((old) => ({ ...old, [key]: event.target.value }));
  function submit(event) {
    event.preventDefault();
    onSave({
      ...form,
      salaryMin: form.salaryMin === "" ? null : Number(form.salaryMin),
      salaryMax: form.salaryMax === "" ? null : Number(form.salaryMax),
      submit: true,
    });
  }
  return <form className="jobs-form-grid" onSubmit={submit}>
    <Field label="Role title"><input required minLength="3" maxLength="160" value={form.title} onChange={set("title")} /></Field>
    <Field label="Location"><input maxLength="160" placeholder="Town or city" value={form.location || ""} onChange={set("location")} /></Field>
    <Field label="Employment type"><select value={form.employmentType} onChange={set("employmentType")}>{EMPLOYMENT.map((v) => <option key={v} value={v}>{pretty(v)}</option>)}</select></Field>
    <Field label="Workplace"><select value={form.workplaceType} onChange={set("workplaceType")}><option value="onsite">On-site</option><option value="hybrid">Hybrid</option><option value="remote">Remote</option></select></Field>
    <Field label="Salary"><select value={form.salaryType || "not_disclosed"} onChange={set("salaryType")}><option value="not_disclosed">Not disclosed</option><option value="negotiable">Negotiable</option><option value="range">Salary range</option><option value="fixed">Fixed amount</option></select></Field>
    {(form.salaryType === "range" || form.salaryType === "fixed") && <><Field label="From (USD)"><input type="number" min="0" value={form.salaryMin ?? ""} onChange={set("salaryMin")} /></Field><Field label="To (USD)"><input type="number" min="0" value={form.salaryMax ?? ""} onChange={set("salaryMax")} /></Field></>}
    <Field label="Role description" wide><textarea required minLength="20" maxLength="12000" rows="7" value={form.description} onChange={set("description")} /></Field>
    <div className="jobs-form-actions is-wide"><button type="button" className="jobs-button secondary" onClick={onCancel}>Cancel</button><button className="jobs-button primary" disabled={busy}>{busy ? "Saving…" : "Submit for review"}</button></div>
  </form>;
}

export default function SekayiJobs({ locations = [], onBrowseServices, onOpenAccount, account = null }) {
  const queryClient = useQueryClient();
  const [section, setSection] = useState("vacancies");
  const [selectedId, setSelectedId] = useState("");
  const [search, setSearch] = useState("");
  const [location, setLocation] = useState("");
  const [type, setType] = useState("all");
  const [editingVacancy, setEditingVacancy] = useState(null);
  const [showVacancyForm, setShowVacancyForm] = useState(false);
  const [candidateDraft, setCandidateDraft] = useState(null);
  const [employerDraft, setEmployerDraft] = useState(null);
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
  const markRead = useMarkJobsNotificationRead();

  const invalidate = (...keys) => keys.forEach((queryKey) => queryClient.invalidateQueries({ queryKey }));
  const publicVacancies = Array.isArray(jobsQuery.data) ? jobsQuery.data : [];
  const visibleVacancies = useMemo(() => publicVacancies.filter((job) => {
    const q = search.trim().toLowerCase();
    return (!q || `${job.title} ${job.employer} ${job.location} ${job.description}`.toLowerCase().includes(q))
      && (!location || (job.location || "").toLowerCase().includes(location.toLowerCase()))
      && (type === "all" || job.employmentType === type);
  }), [publicVacancies, search, location, type]);
  const candidate = candidateQuery.data;
  const employer = employerQuery.data;
  const chosen = selectedQuery.data || publicVacancies.find((job) => String(job.id) === selectedId);
  const errorMessage = (error) => error?.message || "Something went wrong. Please try again.";

  useEffect(() => {
    if (section === "employer" && !employerQuery.isLoading && employerDraft === null && employerQuery.data) {
      setEmployerDraft({ ...employerQuery.data });
    }
  }, [section, employerQuery.data, employerQuery.isLoading, employerDraft]);

  useEffect(() => {
    if (section === "candidate" && !candidateQuery.isLoading && candidateDraft === null && candidateQuery.data) {
      setCandidateDraft({ ...candidateQuery.data, skills: Array.isArray(candidateQuery.data.skills) ? candidateQuery.data.skills.join(", ") : "" });
    }
  }, [section, candidateQuery.data, candidateQuery.isLoading, candidateDraft]);

  const doAction = async (fn, success, keys) => {
    setFailure(""); setNotice("");
    try { await fn(); setNotice(success); invalidate(...keys); }
    catch (error) { setFailure(errorMessage(error)); }
  };

  function selectSection(next) {
    setSection(next); setNotice(""); setFailure("");
    if (next === "candidate" && candidate) setCandidateDraft({
      ...candidate, skills: Array.isArray(candidate.skills) ? candidate.skills.join(", ") : "",
    });
    if (next === "employer" && employer) setEmployerDraft({ ...employer });
  }

  function saveEmployerForm(event) {
    event.preventDefault();
    doAction(() => saveEmployer.mutateAsync({ data: employerDraft || employer || blankEmployer }), "Employer profile saved.", [getGetMyJobsEmployerQueryKey()]);
  }

  function saveCandidateForm(event) {
    event.preventDefault();
    doAction(() => saveCandidate.mutateAsync({ data: {
      ...(candidateDraft || candidate || blankCandidate),
      skills: String((candidateDraft || candidate || blankCandidate).skills || "").split(",").map((skill) => skill.trim()).filter(Boolean).slice(0, 30),
    } }), "Private candidate profile saved.", [getGetMyJobsCandidateQueryKey()]);
  }

  function vacancyPayload(data) {
    return { ...data, location: data.location || null };
  }

  function submitVacancy(data) {
    const action = editingVacancy
      ? () => updateVacancy.mutateAsync({ vacancyId: editingVacancy.id, data: vacancyPayload(data) })
      : () => createVacancy.mutateAsync({ data: vacancyPayload(data) });
    doAction(action, "Vacancy submitted for review.", [getListMyJobsVacanciesQueryKey(), getListJobVacanciesQueryKey()]);
    setShowVacancyForm(false); setEditingVacancy(null);
  }

  function submitApplication(event) {
    event.preventDefault();
    doAction(() => apply.mutateAsync({
      vacancyId: selectedId,
      data: { coverNote: coverNote.trim() || null, shareContactDetails: consent },
    }), "Your application has been sent.", [getListMyJobsApplicationsQueryKey(), getListJobsNotificationsQueryKey()]);
    setCoverNote("");
  }

  const myApplications = Array.isArray(applicationsQuery.data) ? applicationsQuery.data : [];
  const employerApplications = Array.isArray(employerApplicationsQuery.data) ? employerApplicationsQuery.data : [];
  const notifications = Array.isArray(notificationsQuery.data) ? notificationsQuery.data : [];
  const myVacancies = Array.isArray(vacancyQuery.data) ? vacancyQuery.data : [];

  return <section className="workers-section workers-jobs-module sekayi-jobs" aria-labelledby="workers-jobs-title" data-testid="section-sekayi-jobs">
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
        <label><span className="sr-only">Location</span><MapPin size={16} /><select aria-label="Filter by location" value={location} onChange={(e) => setLocation(e.target.value)}><option value="">All locations</option>{locations.filter((item) => item.locationType === "city").map((item) => <option key={item.slug} value={item.name}>{item.name}</option>)}</select></label>
        <label><span className="sr-only">Employment type</span><select aria-label="Filter by employment type" value={type} onChange={(e) => setType(e.target.value)}><option value="all">All work types</option>{EMPLOYMENT.map((item) => <option value={item} key={item}>{pretty(item)}</option>)}</select></label>
      </div>
      {jobsQuery.isLoading ? <div className="jobs-skeleton-list" aria-label="Loading vacancies">{[1,2,3].map((n) => <div className="jobs-skeleton" key={n} />)}</div>
        : jobsQuery.isError ? <State title="Vacancies could not load" error action="Try again" onAction={() => jobsQuery.refetch()}>{errorMessage(jobsQuery.error)}</State>
        : visibleVacancies.length === 0 ? <State title={publicVacancies.length ? "No roles match those filters" : "No published vacancies yet"}>{publicVacancies.length ? "Adjust the search or location and try again." : "Only reviewed, real employer vacancies appear here. Check back soon."}</State>
        : <div className="jobs-vacancy-list">{visibleVacancies.map((job) => <button type="button" className="jobs-vacancy-row" key={job.id} onClick={() => setSelectedId(String(job.id))}>
          <span className="jobs-vacancy-monogram">{(job.employer || "S").slice(0,1).toUpperCase()}</span><span className="jobs-vacancy-main"><small>{job.employer || "Employer"} <i>·</i> {pretty(job.employmentType)}</small><strong>{job.title}</strong><span className="jobs-vacancy-meta">{job.location && <span><MapPin size={14} />{job.location}</span>}{salary(job) && <span>{salary(job)}</span>}</span></span><ChevronRight size={18} className="jobs-row-arrow" />
        </button>)}</div>}
      {onBrowseServices && <button type="button" className="jobs-text-link" onClick={onBrowseServices}>Looking for a service provider instead? Browse SekayiWorkers</button>}
    </div>}

    {section === "vacancies" && chosen && <div className="jobs-content">
      <button className="jobs-back" onClick={() => setSelectedId("")}><ArrowLeft size={16} /> All vacancies</button>
      {selectedQuery.isLoading ? <div className="jobs-skeleton" /> : selectedQuery.isError ? <State title="Vacancy details unavailable" error action="Back to vacancies" onAction={() => setSelectedId("")}>{errorMessage(selectedQuery.error)}</State> : <div className="jobs-detail-layout">
        <article className="jobs-detail"><span className="jobs-kicker">VACANCY / {pretty(chosen.employmentType)}</span><h2>{chosen.title}</h2><p className="jobs-employer-line">{chosen.employer}</p><div className="jobs-detail-facts">{chosen.location && <span><MapPin size={15} />{chosen.location}</span>}<span>{pretty(chosen.workplaceType)}</span>{salary(chosen) && <span>{salary(chosen)}</span>}</div><div className="jobs-description"><h3>About the role</h3><p>{chosen.description}</p></div><p className="jobs-review-note"><ShieldCheck size={16} /> This vacancy has been reviewed by Sekayi Jobs.</p></article>
        <aside className="jobs-apply-panel"><div className="jobs-apply-icon"><ClipboardList size={19} /></div><span className="jobs-kicker">YOUR NEXT STEP</span><h3>Apply for this role</h3>
          {!account ? <><p>Sign in to your Sekayi account to apply and keep track of your application.</p><button type="button" className="jobs-button primary" onClick={onOpenAccount}>Open Sekayi account</button><small>Account sign-in is managed by the existing Sekayi session.</small></>
          : candidateQuery.isLoading ? <div className="jobs-skeleton" aria-label="Loading candidate profile" />
          : !candidate ? <><p>Set up your private candidate profile before applying. Your details are never publicly searchable.</p><button type="button" className="jobs-button primary" onClick={() => selectSection("candidate")}>Create candidate profile</button></>
          : <form onSubmit={submitApplication}><label className="jobs-field"><span>Note to the employer <em>Optional</em></span><textarea rows="5" maxLength="4000" placeholder="Share why this role interests you…" value={coverNote} onChange={(e) => setCoverNote(e.target.value)} /></label><label className="jobs-consent"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /><span><strong>Share my contact details with this employer</strong><small>Your private email and phone are only shared for this application when you choose this.</small></span></label><button className="jobs-button primary" disabled={apply.isPending}>{apply.isPending ? "Sending…" : "Submit application"}</button></form>}
        </aside>
      </div>}
    </div>}

    {section === "employer" && <div className="jobs-content">
      <div className="jobs-section-title"><div><span className="jobs-kicker">Employer workspace</span><h2>Build your team</h2></div></div>
      {!account ? <State title="Sign in to manage hiring">Use your existing Sekayi account session to create an employer profile and manage vacancies.</State>
      : employerQuery.isLoading ? <div className="jobs-skeleton" />
      : employerQuery.isError ? <State title="Employer profile unavailable" error action="Try again" onAction={() => employerQuery.refetch()}>{errorMessage(employerQuery.error)}</State>
      : <div className="jobs-dashboard-grid">
        <section className="jobs-card">
          <div className="jobs-card-heading"><div><span className="jobs-kicker">01 / ORGANISATION</span><h3>{employer ? "Employer profile" : "Set up your employer profile"}</h3></div><Building2 size={19} /></div>
          <form className="jobs-form-grid" onSubmit={saveEmployerForm}>
            <Field label="Employer type"><select value={employerDraft?.employerType ?? employer?.employerType ?? "company"} onChange={(e) => setEmployerDraft({ ...(employerDraft || employer || blankEmployer), employerType: e.target.value })}><option value="company">Company / organisation</option><option value="individual">Individual employer</option></select></Field>
            <Field label="Display name"><input required maxLength="160" value={employerDraft?.displayName ?? employer?.displayName ?? ""} onChange={(e) => setEmployerDraft({ ...(employerDraft || employer || blankEmployer), displayName: e.target.value })} /></Field>
            <Field label="Contact email"><input type="email" value={employerDraft?.contactEmail ?? employer?.contactEmail ?? ""} onChange={(e) => setEmployerDraft({ ...(employerDraft || employer || blankEmployer), contactEmail: e.target.value })} /></Field>
            <Field label="Contact phone"><input value={employerDraft?.contactPhone ?? employer?.contactPhone ?? ""} onChange={(e) => setEmployerDraft({ ...(employerDraft || employer || blankEmployer), contactPhone: e.target.value })} /></Field>
            <Field label="About your organisation" wide><textarea rows="3" maxLength="4000" value={employerDraft?.description ?? employer?.description ?? ""} onChange={(e) => setEmployerDraft({ ...(employerDraft || employer || blankEmployer), description: e.target.value })} /></Field>
            <div className="jobs-form-actions is-wide"><button type="button" className="jobs-button secondary" onClick={() => setEmployerDraft({ ...(employer || blankEmployer) })}>Reset</button><button className="jobs-button primary" disabled={saveEmployer.isPending}>{saveEmployer.isPending ? "Saving…" : "Save employer profile"}</button></div>
          </form>
        </section>
        <section className="jobs-card">
          <div className="jobs-card-heading"><div><span className="jobs-kicker">02 / OPEN ROLES</span><h3>Your vacancies</h3></div><button className="jobs-button primary compact" disabled={!employer} onClick={() => { setEditingVacancy(null); setShowVacancyForm((v) => !v); }}>Post vacancy</button></div>
          {!employer && <p className="jobs-inline-note">Save an employer profile before posting a vacancy.</p>}
          {showVacancyForm && <div className="jobs-editor"><h4>{editingVacancy ? "Edit vacancy" : "New vacancy"}</h4><VacancyForm initial={editingVacancy || blankVacancy} busy={createVacancy.isPending || updateVacancy.isPending} onCancel={() => { setShowVacancyForm(false); setEditingVacancy(null); }} onSave={submitVacancy} /></div>}
          {vacancyQuery.isLoading ? <div className="jobs-skeleton" /> : vacancyQuery.isError ? <State title="Your vacancies could not load" error action="Retry" onAction={() => vacancyQuery.refetch()}>{errorMessage(vacancyQuery.error)}</State> : myVacancies.length ? <div className="jobs-own-list">{myVacancies.map((job) => <article key={job.id}><div><strong>{job.title}</strong><span>{pretty(job.status)}{job.location ? ` · ${job.location}` : ""}</span></div><button className="jobs-button secondary compact" onClick={() => { setEditingVacancy(job); setShowVacancyForm(true); }}>Edit</button></article>)}</div> : <State title="No vacancies posted">Create a vacancy when your employer profile is ready. Every submission is reviewed before publication.</State>}
        </section>
        <section className="jobs-card jobs-applicants-card">
          <div className="jobs-card-heading"><div><span className="jobs-kicker">03 / CANDIDATES</span><h3>Applications received</h3></div><UserRound size={19} /></div>
          {employerApplicationsQuery.isLoading ? <div className="jobs-skeleton" /> : employerApplicationsQuery.isError ? <State title="Applications unavailable" error action="Retry" onAction={() => employerApplicationsQuery.refetch()}>{errorMessage(employerApplicationsQuery.error)}</State> : employerApplications.length ? employerApplications.map((app) => <article className="jobs-applicant" key={app.id}><div><strong>{app.candidate?.displayName || app.candidateName || "Candidate"}</strong><span>{pretty(app.status)}</span></div>{app.coverNote && <p>{app.coverNote}</p>}{app.statusHistory?.length > 0 && <p className="jobs-status-history">History: {app.statusHistory.map((entry) => `${pretty(entry.toStatus)} · ${new Date(entry.createdAt).toLocaleDateString()}`).join(" → ")}</p>}{app.contactShared && app.contact && <p className="jobs-contact-shared">Contact shared for this application: {[app.contact.email, app.contact.phone].filter(Boolean).join(" · ")}</p>}<label className="jobs-status-control">Update status<select value={app.status} onChange={(e) => doAction(() => updateApplication.mutateAsync({ applicationId: app.id, data: { status: e.target.value } }), "Application status updated.", [getListJobsEmployerApplicationsQueryKey()])}><option value={app.status}>{pretty(app.status)}</option>{(NEXT_STATUSES[app.status] || []).map((status) => <option key={status} value={status}>{pretty(status)}</option>)}</select></label></article>) : <State title="No applications yet">Applications to your published vacancies will appear here.</State>}
        </section>
      </div>}
    </div>}

    {section === "candidate" && <div className="jobs-content">
      <div className="jobs-section-title"><div><span className="jobs-kicker">Candidate space</span><h2>Your profile, kept private.</h2></div></div>
      {!account ? <State title="Sign in to manage your profile">Use your existing Sekayi account session to save a candidate profile and view your applications.</State>
      : candidateQuery.isLoading ? <div className="jobs-skeleton" />
      : candidateQuery.isError ? <State title="Candidate profile unavailable" error action="Retry" onAction={() => candidateQuery.refetch()}>{errorMessage(candidateQuery.error)}</State>
      : <div className="jobs-dashboard-grid">
        <section className="jobs-card">
          <div className="jobs-card-heading"><div><span className="jobs-kicker">PRIVATE PROFILE</span><h3>{candidate ? "Your candidate profile" : "Create your profile"}</h3></div><LockKeyhole size={19} /></div>
          <p className="jobs-private-note"><LockKeyhole size={15} /> Your profile is private and is not listed in public search. Contact details are shared only when you opt in on an application.</p>
          <form className="jobs-form-grid" onSubmit={saveCandidateForm}>
            <Field label="Display name"><input required maxLength="160" value={candidateDraft?.displayName ?? candidate?.displayName ?? ""} onChange={(e) => setCandidateDraft({ ...(candidateDraft || candidate || blankCandidate), displayName: e.target.value })} /></Field>
            <Field label="Skills (comma separated)"><input maxLength="2400" placeholder="e.g. bookkeeping, customer service" value={candidateDraft?.skills ?? (candidate?.skills || []).join(", ")} onChange={(e) => setCandidateDraft({ ...(candidateDraft || candidate || blankCandidate), skills: e.target.value })} /></Field>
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
          {applicationsQuery.isLoading ? <div className="jobs-skeleton" /> : applicationsQuery.isError ? <State title="Application history unavailable" error action="Retry" onAction={() => applicationsQuery.refetch()}>{errorMessage(applicationsQuery.error)}</State> : myApplications.length ? <div className="jobs-own-list">{myApplications.map((app) => <article key={app.id}><div><strong>{app.vacancy?.title || app.vacancyTitle || "Submitted application"}</strong><span>{pretty(app.status)}</span></div>{app.statusHistory?.length > 0 && <small className="jobs-status-history">{app.statusHistory.map((entry) => `${pretty(entry.toStatus)} · ${new Date(entry.createdAt).toLocaleDateString()}`).join(" → ")}</small>}{app.contactShared && <span className="jobs-consent-record"><Check size={14} /> Contact shared</span>}<button className="jobs-button secondary compact" disabled={withdraw.isPending || !["submitted", "under_review"].includes(app.status)} onClick={() => { if (window.confirm("Withdraw this application?")) doAction(() => withdraw.mutateAsync({ applicationId: app.id }), "Application withdrawn.", [getListMyJobsApplicationsQueryKey()]); }}>Withdraw</button></article>)}</div> : <State title="No applications yet">When you apply for a published role, its progress will be recorded here.</State>}
        </section>
        <section className="jobs-card jobs-applicants-card">
          <div className="jobs-card-heading"><div><span className="jobs-kicker">UPDATES</span><h3>Jobs notifications</h3></div><Bell size={19} /></div>
          {notificationsQuery.isLoading ? <div className="jobs-skeleton" /> : notificationsQuery.isError ? <State title="Notifications unavailable" error action="Retry" onAction={() => notificationsQuery.refetch()}>{errorMessage(notificationsQuery.error)}</State> : notifications.length ? notifications.map((item) => <article className={`jobs-notification${item.readAt ? "" : " unread"}`} key={item.id}><div><strong>{item.message}</strong><span>{pretty(item.kind)} · {item.createdAt ? new Date(item.createdAt).toLocaleDateString() : ""}</span></div>{!item.readAt && <button className="jobs-button secondary compact" onClick={() => doAction(() => markRead.mutateAsync({ notificationId: item.id }), "Notification marked as read.", [getListJobsNotificationsQueryKey()])}>Mark read</button>}</article>) : <State title="All caught up">Updates about your applications will appear here.</State>}
        </section>
      </div>}
    </div>}
  </section>;
}
