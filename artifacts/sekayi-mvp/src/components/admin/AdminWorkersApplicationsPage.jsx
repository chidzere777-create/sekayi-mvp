import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, LoaderCircle, LogOut, RefreshCw, ShieldAlert } from "lucide-react";
import { useAuth, useClerk } from "@clerk/react";
import { workersApi } from "../../modules/workers/workersApi.js";
import "./AdminWorkersApplicationsPage.css";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");
const homePath = `${basePath}/`;
const workersPath = `${basePath}/workers`;
const adminPath = `${basePath}/admin/workers-applications`;
const signInPath = `${basePath}/sign-in?redirect_url=${encodeURIComponent(adminPath)}`;

function formatDate(value) {
  if (!value) return "Submission date unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Submission date unavailable" : date.toLocaleString();
}

export default function AdminWorkersApplicationsPage() {
  const { isLoaded, isSignedIn } = useAuth();
  const { signOut } = useClerk();
  const [access, setAccess] = useState({ state: "checking" });
  const [retryKey, setRetryKey] = useState(0);
  const [busyId, setBusyId] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionMessage, setActionMessage] = useState("");

  const loadApplications = useCallback(async () => {
    const data = await workersApi.listAdminProviderApplications();
    return Array.isArray(data?.applications) ? data.applications : [];
  }, []);

  useEffect(() => {
    if (!isLoaded) return undefined;
    if (!isSignedIn) {
      setAccess({ state: "signed-out" });
      return undefined;
    }

    let active = true;
    setAccess({ state: "checking" });
    loadApplications()
      .then((applications) => {
        if (active) setAccess({ state: "allowed", applications });
      })
      .catch((error) => {
        if (!active) return;
        if (error.status === 403) setAccess({ state: "denied" });
        else if (error.status === 401) setAccess({ state: "signed-out" });
        else setAccess({ state: "unavailable", message: error.message });
      });
    return () => {
      active = false;
    };
  }, [isLoaded, isSignedIn, retryKey, loadApplications]);

  async function handleDecision(application, status) {
    setBusyId(application.id);
    setActionError("");
    setActionMessage("");
    try {
      await workersApi.updateAdminProviderStatus(
        application.id,
        status,
        `Workers pilot review: ${status.replaceAll("_", " ")}`,
      );
      const applications = await loadApplications();
      setAccess({ state: "allowed", applications });
      setActionMessage(`Application ${status.replaceAll("_", " ")}.`);
    } catch (error) {
      setActionError(error.message || "Unable to update this application.");
    } finally {
      setBusyId("");
    }
  }

  if (!isLoaded || access.state === "checking") {
    return (
      <main className="admin-access-state">
        <LoaderCircle size={24} className="admin-spinner" />
        <p>Verifying administrator access…</p>
      </main>
    );
  }

  if (access.state === "signed-out") {
    return (
      <main className="admin-access-state">
        <a className="admin-auth-brand" href={homePath}>Sekayi</a>
        <h1>Administrator sign-in</h1>
        <p>Sign in with an authorized Sekayi administrator account to review provider applications.</p>
        <a className="admin-access-button primary" href={signInPath}>Continue to sign in</a>
        <a className="admin-access-back" href={workersPath}><ArrowLeft size={16} /> Back to SekayiWorkers</a>
      </main>
    );
  }

  if (access.state === "denied") {
    return (
      <main className="admin-access-state">
        <ShieldAlert size={30} />
        <h1>Administrator access only</h1>
        <p>This signed-in account is not authorized to review provider applications.</p>
        <button type="button" className="admin-access-button" onClick={() => signOut({ redirectUrl: homePath })}>
          <LogOut size={16} /> Sign out
        </button>
        <a className="admin-access-back" href={workersPath}><ArrowLeft size={16} /> Back to SekayiWorkers</a>
      </main>
    );
  }

  if (access.state === "unavailable") {
    return (
      <main className="admin-access-state">
        <ShieldAlert size={30} />
        <h1>Could not load applications</h1>
        <p>{access.message || "Application review is temporarily unavailable."}</p>
        <button type="button" className="admin-access-button" onClick={() => setRetryKey((value) => value + 1)}>
          Try again
        </button>
        <a className="admin-access-back" href={workersPath}><ArrowLeft size={16} /> Back to SekayiWorkers</a>
      </main>
    );
  }

  return (
    <main className="admin-workers-page">
      <header className="admin-workers-header">
        <div>
          <span className="admin-kicker">SEKAYI ADMINISTRATION</span>
          <h1>Provider applications</h1>
          <p>Review profile content before publication. This review does not verify identity or qualifications.</p>
        </div>
        <div className="admin-workers-actions">
          <a className="admin-access-button" href={workersPath}><ArrowLeft size={16} /> Workers directory</a>
          <a className="admin-access-button" href={homePath}>Market</a>
          <button type="button" className="admin-access-button" onClick={() => signOut({ redirectUrl: homePath })}>
            <LogOut size={16} /> Sign out
          </button>
        </div>
      </header>

      {actionError && <p className="admin-workers-notice error" role="alert">{actionError}</p>}
      {actionMessage && <p className="admin-workers-notice success" role="status">{actionMessage}</p>}

      <div className="admin-workers-list-heading">
        <h2>Waiting for review ({access.applications.length})</h2>
        <button
          type="button"
          className="admin-access-button"
          onClick={() => setRetryKey((value) => value + 1)}
        >
          <RefreshCw size={15} /> Refresh
        </button>
      </div>

      {access.applications.length ? (
        <div className="admin-workers-applications">
          {access.applications.map((application) => (
            <article key={application.id} className="admin-workers-application">
              <header>
                <div>
                  <span className="admin-kicker">{application.providerType}</span>
                  <h2>{application.identity?.name || "Unnamed provider"}</h2>
                  {application.businessName && <p>{application.businessName}</p>}
                </div>
                <span className="admin-workers-status">{application.status.replaceAll("_", " ")}</span>
              </header>
              <p className="admin-workers-submitted">Submitted {formatDate(application.submittedAt)}</p>
              {application.possibleDuplicate && (
                <p className="admin-workers-notice warning">
                  Similar contact details appear on another pending application. This is only a review hint; it does not prove identity or ownership.
                </p>
              )}
              <div className="admin-workers-application-grid">
                <section>
                  <h3>About</h3>
                  <p>{application.introduction || "No introduction supplied."}</p>
                  <p><strong>General area:</strong> {application.generalLocation || "Not supplied"}</p>
                  <p><strong>Coverage:</strong> {(application.serviceAreas || []).join(", ") || "Not supplied"}</p>
                </section>
                <section>
                  <h3>Skills and services</h3>
                  {application.skills?.length ? (
                    <ul>
                      {application.skills.map((skill) => (
                        <li key={`${skill.categoryId}-${skill.serviceName}`}>
                          {skill.serviceName} · {skill.categoryName}
                        </li>
                      ))}
                    </ul>
                  ) : <p>No skills supplied.</p>}
                </section>
                <section>
                  <h3>Public contact choice</h3>
                  {application.publicContact ? (
                    <>
                      {application.publicContact.phone && <p>Phone: {application.publicContact.phone}</p>}
                      {application.publicContact.whatsapp && <p>WhatsApp: {application.publicContact.whatsapp}</p>}
                      <p>Provider supplied; not verified.</p>
                    </>
                  ) : <p>No public contact was opted into.</p>}
                </section>
              </div>
              <footer>
                <button
                  type="button"
                  className="admin-access-button primary"
                  disabled={busyId === application.id}
                  onClick={() => handleDecision(application, "published")}
                >
                  Approve and publish
                </button>
                <button
                  type="button"
                  className="admin-access-button"
                  disabled={busyId === application.id}
                  onClick={() => handleDecision(application, "changes_requested")}
                >
                  Request changes
                </button>
                <button
                  type="button"
                  className="admin-access-button danger"
                  disabled={busyId === application.id}
                  onClick={() => handleDecision(application, "rejected")}
                >
                  Reject
                </button>
              </footer>
            </article>
          ))}
        </div>
      ) : (
        <div className="admin-workers-empty">
          <h2>No applications are waiting</h2>
          <p>New provider applications will appear here after submission.</p>
        </div>
      )}
    </main>
  );
}
