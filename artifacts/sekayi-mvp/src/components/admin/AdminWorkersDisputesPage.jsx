import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, LoaderCircle, LogOut, RefreshCw, ShieldAlert } from "lucide-react";
import { useAuth, useClerk } from "@clerk/react";
import { workersApi } from "../../modules/workers/workersApi.js";
import "./AdminWorkersApplicationsPage.css";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");
const homePath = `${basePath}/`;
const workersPath = `${basePath}/workers`;
const adminPath = `${basePath}/admin/workers-disputes`;
const signInPath = `${basePath}/sign-in?redirect_url=${encodeURIComponent(adminPath)}`;
const DISPUTE_STATUSES = [
  "awaiting_provider",
  "awaiting_customer",
  "under_review",
  "resolved",
  "dismissed",
];
const RESOLUTION_CODES = [
  "customer_supported",
  "provider_supported",
  "mutual_agreement",
  "inconclusive",
  "out_of_scope",
];
const QUEUE_PAGE_SIZE = 50;

function formatDate(value) {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : date.toLocaleString();
}

export default function AdminWorkersDisputesPage() {
  const { isLoaded, isSignedIn } = useAuth();
  const { signOut } = useClerk();
  const [access, setAccess] = useState({ state: "checking" });
  const [scope, setScope] = useState("");
  const [retryKey, setRetryKey] = useState(0);
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState(null);
  const [note, setNote] = useState("");
  const [request, setRequest] = useState({ target: "customer", message: "" });
  const [decision, setDecision] = useState({
    status: "resolved",
    resolutionCode: "mutual_agreement",
    summary: "",
  });
  const [reopenReason, setReopenReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [actionMessage, setActionMessage] = useState("");

  const loadQueue = useCallback(async () => {
    const result = await workersApi.listAdminDisputes({
      status: scope || undefined,
      limit: QUEUE_PAGE_SIZE,
    });
    return Array.isArray(result?.disputes) ? result.disputes : [];
  }, [scope]);

  const loadDetail = useCallback(async (id) => {
    if (!id) return null;
    return workersApi.getAdminDispute(id);
  }, []);

  useEffect(() => {
    if (!isLoaded) return undefined;
    if (!isSignedIn) {
      setAccess({ state: "signed-out" });
      return undefined;
    }
    let active = true;
    setAccess({ state: "checking" });
    Promise.all([loadQueue(), selectedId ? loadDetail(selectedId) : Promise.resolve(null)])
      .then(([disputes, selected]) => {
        if (active) {
          setAccess({ state: "allowed", disputes });
          setDetail(selected);
        }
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
  }, [isLoaded, isSignedIn, retryKey, scope, selectedId, loadQueue, loadDetail]);

  async function refreshCurrent() {
    const [disputes, selected] = await Promise.all([
      loadQueue(),
      selectedId ? loadDetail(selectedId) : Promise.resolve(null),
    ]);
    setAccess({ state: "allowed", disputes });
    setDetail(selected);
  }

  async function loadMoreCases() {
    setActionError("");
    try {
      const result = await workersApi.listAdminDisputes({
        status: scope || undefined,
        limit: QUEUE_PAGE_SIZE,
        offset: access.disputes.length,
      });
      setAccess((current) => current.state === "allowed"
        ? { ...current, disputes: [...current.disputes, ...(result?.disputes || [])] }
        : current);
    } catch (error) {
      setActionError(error.message || "Unable to load more disputes.");
    }
  }

  async function runAction(action, successMessage) {
    setBusy(true);
    setActionError("");
    setActionMessage("");
    try {
      await action();
      await refreshCurrent();
      setActionMessage(successMessage);
    } catch (error) {
      setActionError(error.message || "Unable to update this dispute.");
    } finally {
      setBusy(false);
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
        <p>Sign in with an authorized administrator account to review disputes.</p>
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
        <p>This signed-in account is not authorized to review disputes.</p>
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
        <h1>Could not load disputes</h1>
        <p>{access.message || "Dispute management is temporarily unavailable."}</p>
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
          <h1>Workers disputes</h1>
          <p>Review case history, request information, and record non-financial outcomes.</p>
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
        <label>
          Queue status
          <select value={scope} onChange={(event) => { setSelectedId(""); setScope(event.target.value); }}>
            <option value="">All disputes</option>
            {DISPUTE_STATUSES.map((status) => (
              <option key={status} value={status}>{status.replaceAll("_", " ")}</option>
            ))}
          </select>
        </label>
        <div className="admin-workers-actions">
          <h2>Cases ({access.disputes.length})</h2>
          <button type="button" className="admin-access-button" onClick={() => setRetryKey((value) => value + 1)}>
            <RefreshCw size={15} /> Refresh
          </button>
        </div>
      </div>

      <div className="admin-dispute-layout">
        <section aria-label="Dispute queue" className="admin-workers-applications">
          {access.disputes.length ? access.disputes.map((item) => (
            <button
              type="button"
              key={item.id}
              className={`admin-dispute-queue-item${selectedId === item.id ? " selected" : ""}`}
              onClick={() => setSelectedId(item.id)}
            >
              <strong>{item.requestTitle}</strong>
              <span>{item.disputeStatus.replaceAll("_", " ")} · {item.reasonCode.replaceAll("_", " ")}</span>
              <small>Opened {formatDate(item.createdAt)}</small>
              <small>Provider response due {formatDate(item.providerResponseDueAt)}</small>
              {item.needsAdminAttention && <strong className="admin-dispute-overdue">Provider response overdue</strong>}
            </button>
          )) : <p>No disputes match this filter.</p>}
          {access.disputes.length > 0 && access.disputes.length % QUEUE_PAGE_SIZE === 0 && (
            <button type="button" className="admin-access-button" onClick={loadMoreCases}>
              Load more cases
            </button>
          )}
        </section>

        <section aria-label="Dispute case details" className="admin-dispute-detail">
          {!detail ? (
            <p>Select a case to review its history and take an action.</p>
          ) : (
            <>
              <header>
                <span className="admin-kicker">{detail.status.replaceAll("_", " ")}</span>
                <h2>{detail.requestTitle}</h2>
                <p>Case {detail.id}</p>
              </header>
              <p><strong>Customer account:</strong> {detail.customerId}</p>
              <p><strong>Provider:</strong> {detail.providerName} ({detail.providerId})</p>
              <p><strong>Original request:</strong> {detail.requestDescription}</p>
              <p><strong>Reason:</strong> {detail.reasonCode.replaceAll("_", " ")}</p>
              <p><strong>Customer description:</strong> {detail.description}</p>
              {detail.requestedOutcome && <p><strong>Requested outcome:</strong> {detail.requestedOutcome}</p>}
              <p><strong>Previous booking status:</strong> {detail.previousBookingStatus}</p>
              {detail.resolutionSummary && (
                <p>
                  <strong>Recorded outcome:</strong> {detail.resolutionCode?.replaceAll("_", " ")}.
                  {" "}{detail.resolutionSummary}
                </p>
              )}

              <section>
                <h3>Case history</h3>
                <ol className="admin-dispute-timeline">
                  {detail.entries.map((entry) => (
                    <li key={entry.id}>
                      <span>{entry.actorRole.replaceAll("_", " ")} · {entry.entryType.replaceAll("_", " ")}</span>
                      {entry.visibility === "admin_only" && <strong>Admin-only</strong>}
                      {entry.body && <p>{entry.body}</p>}
                      <time dateTime={entry.createdAt}>{formatDate(entry.createdAt)}</time>
                    </li>
                  ))}
                </ol>
              </section>

              <p className="admin-dispute-evidence-note">
                Evidence uploads remain disabled until private storage and scanning are approved.
              </p>
              <button
                type="button"
                className="admin-access-button"
                disabled={busy}
                onClick={() => runAction(
                  () => workersApi.assignAdminDisputeToSelf(detail.id),
                  "Case assigned to you.",
                )}
              >
                Assign to me
              </button>

              <form onSubmit={(event) => {
                event.preventDefault();
                runAction(
                  () => workersApi.addAdminDisputeNote(detail.id, note.trim()),
                  "Private note saved.",
                ).then(() => setNote(""));
              }}>
                <h3>Private administrator note</h3>
                <textarea value={note} onChange={(event) => setNote(event.target.value)} minLength={1} maxLength={3000} required />
                <button type="submit" className="admin-access-button" disabled={busy}>Save private note</button>
              </form>

              {!["resolved", "dismissed"].includes(detail.status) ? (
                <>
                  <form onSubmit={(event) => {
                    event.preventDefault();
                    runAction(
                      () => workersApi.requestAdminDisputeInformation(detail.id, request),
                      "Information request sent.",
                    ).then(() => setRequest({ ...request, message: "" }));
                  }}>
                    <h3>Request participant information</h3>
                    <label>
                      Ask
                      <select value={request.target} onChange={(event) => setRequest({ ...request, target: event.target.value })}>
                        <option value="customer">Customer</option>
                        <option value="provider">Provider</option>
                      </select>
                    </label>
                    <textarea value={request.message} onChange={(event) => setRequest({ ...request, message: event.target.value })} minLength={5} maxLength={1500} required />
                    <button type="submit" className="admin-access-button" disabled={busy}>Send request</button>
                  </form>

                  <form onSubmit={(event) => {
                    event.preventDefault();
                    runAction(
                      () => workersApi.decideAdminDispute(detail.id, decision),
                      "Dispute outcome recorded and participants notified.",
                    );
                  }}>
                    <h3>Record a decision</h3>
                    <label>
                      Case status
                      <select value={decision.status} onChange={(event) => setDecision({ ...decision, status: event.target.value })}>
                        <option value="resolved">Resolved</option>
                        <option value="dismissed">Dismissed</option>
                      </select>
                    </label>
                    <label>
                      Outcome
                      <select value={decision.resolutionCode} onChange={(event) => setDecision({ ...decision, resolutionCode: event.target.value })}>
                        {RESOLUTION_CODES.map((code) => (
                          <option key={code} value={code}>{code.replaceAll("_", " ")}</option>
                        ))}
                      </select>
                    </label>
                    <textarea
                      value={decision.summary}
                      onChange={(event) => setDecision({ ...decision, summary: event.target.value })}
                      minLength={10}
                      maxLength={2000}
                      placeholder="Explain the decision for both participants."
                      required
                    />
                    <button type="submit" className="admin-access-button primary" disabled={busy}>Record outcome</button>
                  </form>
                </>
              ) : (
                <form onSubmit={(event) => {
                  event.preventDefault();
                  runAction(
                    () => workersApi.reopenAdminDispute(detail.id, reopenReason.trim()),
                    "Case reopened for further review.",
                  ).then(() => setReopenReason(""));
                }}>
                  <h3>Reopen this case</h3>
                  <textarea value={reopenReason} onChange={(event) => setReopenReason(event.target.value)} minLength={10} maxLength={1000} required />
                  <button type="submit" className="admin-access-button" disabled={busy}>Reopen case</button>
                </form>
              )}
            </>
          )}
        </section>
      </div>
    </main>
  );
}
