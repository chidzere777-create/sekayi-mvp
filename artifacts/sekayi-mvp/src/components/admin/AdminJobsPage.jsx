import { useState } from "react";
import { useAuth, useClerk } from "@clerk/react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getCheckJobsAdminAccessQueryKey, getListJobsModerationQueueQueryKey,
  useCheckJobsAdminAccess, useDecideJobsVacancy, useListJobsModerationQueue,
} from "@workspace/api-client-react";
import { ArrowLeft, Check, LogOut, RefreshCw, ShieldAlert, ShieldCheck, X } from "lucide-react";
import "./AdminJobsPage.css";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");
const homePath = `${basePath}/`;
const workersPath = `${basePath}/workers`;
const adminPath = `${basePath}/admin/jobs`;
const signInPath = `${basePath}/sign-in?redirect_url=${encodeURIComponent(adminPath)}`;
const pretty = (value = "") => String(value).replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
const price = (value) => value == null ? "" : `$${Number(value).toLocaleString()}`;

export default function AdminJobsPage() {
  const { isLoaded, isSignedIn } = useAuth();
  const { signOut } = useClerk();
  const queryClient = useQueryClient();
  const [reasonById, setReasonById] = useState({});
  const [actionError, setActionError] = useState("");
  const [actionMessage, setActionMessage] = useState("");
  const [busyId, setBusyId] = useState("");
  const access = useCheckJobsAdminAccess({
    query: { enabled: Boolean(isLoaded && isSignedIn), queryKey: getCheckJobsAdminAccessQueryKey(), retry: false },
  });
  const queue = useListJobsModerationQueue({
    query: { enabled: Boolean(isLoaded && isSignedIn && access.isSuccess), queryKey: getListJobsModerationQueueQueryKey() },
  });
  const decision = useDecideJobsVacancy();

  async function decide(job, selectedDecision) {
    const reason = (reasonById[job.id] || "").trim();
    if (!reason) {
      setActionError("Add a review reason before recording a decision.");
      return;
    }
    setBusyId(job.id); setActionError(""); setActionMessage("");
    try {
      await decision.mutateAsync({ vacancyId: job.id, data: { decision: selectedDecision, reason } });
      setActionMessage(`${job.title} marked ${selectedDecision}.`);
      setReasonById((old) => ({ ...old, [job.id]: "" }));
      await queryClient.invalidateQueries({ queryKey: getListJobsModerationQueueQueryKey() });
    } catch (error) {
      setActionError(error?.message || "The moderation decision could not be saved.");
    } finally { setBusyId(""); }
  }

  if (!isLoaded || (isSignedIn && access.isLoading)) return <main className="jobs-admin-gate"><div className="jobs-admin-skeleton" /><p>Checking Jobs administrator access…</p></main>;
  if (!isSignedIn) return <main className="jobs-admin-gate"><a className="jobs-admin-brand" href={homePath}>SEKAYI <span>JOBS</span></a><span className="jobs-admin-icon"><ShieldCheck size={23} /></span><p className="jobs-admin-kicker">SECURE REVIEW AREA</p><h1>Administrator sign-in</h1><p>Sign in with a Clerk account whose verified email is authorized to review Sekayi Jobs vacancies.</p><a className="jobs-admin-button primary" href={signInPath}>Continue to sign in</a><a className="jobs-admin-back" href={workersPath}><ArrowLeft size={15} /> Back to SekayiWorkers</a></main>;
  if (access.isError) {
    const denied = access.error?.status === 403;
    return <main className="jobs-admin-gate"><a className="jobs-admin-brand" href={homePath}>SEKAYI <span>JOBS</span></a><span className="jobs-admin-icon warning"><ShieldAlert size={23} /></span><p className="jobs-admin-kicker">ACCESS CHECK</p><h1>{denied ? "Not on the review list" : "Could not verify access"}</h1><p>{denied ? "This Clerk account is not authorized to moderate Jobs vacancies. Access is controlled by the server's verified-email allowlist." : "Jobs administrator access could not be checked. Please retry when your connection is available."}</p>{!denied && <button className="jobs-admin-button primary" onClick={() => access.refetch()}>Try again</button>}<button className="jobs-admin-button" onClick={() => signOut({ redirectUrl: homePath })}><LogOut size={15} /> Sign out</button></main>;
  }
  const items = Array.isArray(queue.data) ? queue.data : [];
  return <main className="jobs-admin-page">
    <header className="jobs-admin-header"><a className="jobs-admin-brand" href={homePath}>SEKAYI <span>JOBS</span></a><div className="jobs-admin-header-title"><span className="jobs-admin-kicker">MODERATION / VACANCIES</span><h1>Review queue</h1><p>Check each real employer submission before it reaches candidates.</p></div><div className="jobs-admin-header-actions"><a className="jobs-admin-button" href={workersPath}><ArrowLeft size={15} /> Workers</a><button className="jobs-admin-button" onClick={() => queue.refetch()}><RefreshCw size={15} /> Refresh</button><button className="jobs-admin-button" onClick={() => signOut({ redirectUrl: homePath })}><LogOut size={15} /> Sign out</button></div></header>
    <div className="jobs-admin-queue-heading"><div><span className="jobs-admin-kicker">PENDING DECISIONS</span><h2>Vacancies awaiting review</h2></div><span className="jobs-admin-queue-count">{queue.isLoading ? "…" : items.length}</span></div>
    {actionError && <p className="jobs-admin-flash error" role="alert">{actionError}</p>}{actionMessage && <p className="jobs-admin-flash" role="status">{actionMessage}</p>}
    {queue.isLoading ? <div className="jobs-admin-queue">{[1,2].map((item) => <div className="jobs-admin-card-skeleton" key={item} />)}</div>
    : queue.isError ? <div className="jobs-admin-empty"><ShieldAlert size={24} /><h2>Queue unavailable</h2><p>{queue.error?.message || "Could not load the moderation queue."}</p><button className="jobs-admin-button primary" onClick={() => queue.refetch()}>Try again</button></div>
    : items.length === 0 ? <div className="jobs-admin-empty"><Check size={25} /><h2>Nothing waiting for review</h2><p>New employer submissions will appear here.</p></div>
    : <div className="jobs-admin-queue">{items.map((job) => <article className="jobs-admin-card" key={job.id}>
      <div className="jobs-admin-card-top"><div><p className="jobs-admin-kicker">{job.employer || "Employer"} <span>·</span> {pretty(job.employmentType)}</p><h2>{job.title}</h2></div><span className="jobs-admin-status">{pretty(job.status)}</span></div>
      <div className="jobs-admin-facts">{job.location && <span>{job.location}</span>}<span>{pretty(job.workplaceType)}</span>{job.salaryType && <span>{pretty(job.salaryType)}{job.salaryMin != null || job.salaryMax != null ? ` · ${price(job.salaryMin)}${job.salaryMax != null ? ` – ${price(job.salaryMax)}` : ""}` : ""}</span>}</div>
      <section className="jobs-admin-description"><h3>Vacancy description</h3><p>{job.description}</p></section>
      <label className="jobs-admin-reason"><span>Decision reason <em>Required · shared with employer</em></span><textarea rows="3" maxLength="1000" placeholder="State what informed the review decision…" value={reasonById[job.id] || ""} onChange={(event) => setReasonById((old) => ({ ...old, [job.id]: event.target.value }))} /></label>
      <footer className="jobs-admin-decision-actions"><button className="jobs-admin-button reject" disabled={busyId === job.id} onClick={() => decide(job, "rejected")}><X size={15} /> Reject vacancy</button><button className="jobs-admin-button primary" disabled={busyId === job.id} onClick={() => decide(job, "published")}><Check size={15} /> Approve &amp; publish</button></footer>
    </article>)}</div>}
  </main>;
}
