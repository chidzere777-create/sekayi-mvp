import { useEffect, useState } from "react";
import { KeyRound, LogOut, ShieldCheck, Star } from "lucide-react";
import { workersApi } from "./workersApi.js";

export default function CustomerDashboard({
  account,
  latestRecoveryCode,
  onAccountReady,
  onAccountCleared,
  onNotificationsChanged,
  transactionsEnabled = false,
}) {
  const [recoveryInput, setRecoveryInput] = useState("");
  const [requests, setRequests] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [reviewDrafts, setReviewDrafts] = useState({});
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function loadCustomerData() {
    if (!account) {
      setRequests([]);
      setBookings([]);
      setNotifications([]);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const [reqRows, bookingRows, notifRows] = await Promise.all([
        transactionsEnabled ? workersApi.listMyServiceRequests() : Promise.resolve([]),
        transactionsEnabled ? workersApi.listMyBookings() : Promise.resolve([]),
        workersApi.listNotifications(),
      ]);
      setRequests(reqRows);
      setBookings(bookingRows);
      setNotifications(notifRows);
      onNotificationsChanged?.(notifRows);
    } catch (err) {
      setError(err.message || "Unable to load your Workers account records.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadCustomerData();
  }, [account?.publicId, transactionsEnabled]);

  async function handleCreateAccount() {
    setError("");
    setMessage("");
    try {
      const created = await workersApi.createAccount();
      onAccountReady(created);
      setMessage("Sekayi account created. Save your one-time recovery code safely.");
    } catch (err) {
      setError(err.message || "Unable to create account.");
    }
  }

  async function handleRecoverAccount(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    try {
      const recovered = await workersApi.recoverAccount(recoveryInput.trim());
      setRecoveryInput("");
      onAccountReady(recovered);
      setMessage("Account recovered. Save the new single-use recovery code shown below.");
    } catch (err) {
      setError(err.message || "Unable to recover account.");
    }
  }

  async function handleLogout() {
    setError("");
    setMessage("");
    try {
      await workersApi.logoutAccount();
      onAccountCleared();
      setMessage("Signed out of your Sekayi Workers session.");
    } catch (err) {
      setError(err.message || "Unable to sign out.");
    }
  }

  async function handleAcceptQuote(requestId, quoteId) {
    setError("");
    setMessage("");
    try {
      await workersApi.acceptQuote(requestId, quoteId);
      setMessage("Quotation accepted and booking confirmed.");
      await loadCustomerData();
    } catch (err) {
      setError(err.message || "Unable to accept quotation.");
    }
  }

  async function handleBookingStatus(bookingId, status) {
    setError("");
    setMessage("");
    try {
      await workersApi.updateCustomerBookingStatus(bookingId, status);
      setMessage(`Booking updated to ${status.replace("_", " ")}.`);
      await loadCustomerData();
    } catch (err) {
      setError(err.message || "Unable to update booking status.");
    }
  }

  async function handleReviewSubmit(event, bookingId) {
    event.preventDefault();
    const draft = reviewDrafts[bookingId] || { rating: 5, comment: "" };
    setError("");
    setMessage("");
    try {
      await workersApi.createReview(bookingId, {
        rating: Number(draft.rating),
        comment: draft.comment?.trim() || null,
      });
      setMessage("Review submitted for moderation.");
      await loadCustomerData();
    } catch (err) {
      setError(err.message || "Unable to submit review.");
    }
  }

  async function handleMarkRead(notificationId) {
    try {
      await workersApi.markNotificationRead(notificationId);
      await loadCustomerData();
    } catch {
      // Ignore transient read errors.
    }
  }

  return (
    <section className="workers-section workers-dashboard" aria-labelledby="workers-customer-dashboard-title">
      <div className="workers-section-heading">
        <div>
          <p className="workers-section-kicker">Sekayi account & customer dashboard</p>
          <h2 id="workers-customer-dashboard-title">
            {transactionsEnabled ? "My Requests, Quotes & Bookings" : "Sekayi Account"}
          </h2>
        </div>
        {account && (
          <button type="button" className="workers-reset-button" onClick={handleLogout}>
            <LogOut size={14} aria-hidden="true" /> Sign out
          </button>
        )}
      </div>

      {error && <p className="workers-error-banner" role="alert">{error}</p>}
      {message && <p className="workers-success-banner" role="status">{message}</p>}

      {latestRecoveryCode && (
        <div className="workers-recovery-box" data-testid="box-recovery-code">
          <div className="workers-recovery-heading">
            <KeyRound size={16} aria-hidden="true" />
            <strong>One-time recovery code — save this now</strong>
          </div>
          <code>{latestRecoveryCode}</code>
          <p>
            This code is shown once and works one time to restore your Sekayi account on another device.
          </p>
        </div>
      )}

      {!account ? (
        <div className="workers-panel-grid">
          <div className="workers-subpanel">
            <p className="workers-section-kicker">New to SekayiWorkers</p>
            <h3>Start a Sekayi account</h3>
            <p className="workers-directory-description">
              {transactionsEnabled
                ? "One server-verified account lets you send service requests, compare quotes, manage bookings, or register as a service provider — without changing your SekayiMarket experience."
                : "Create or recover your server-verified SekayiWorkers account without changing your SekayiMarket experience."}
            </p>
            <button
              type="button"
              className="workers-search-button"
              data-testid="button-create-sekayi-account"
              onClick={handleCreateAccount}
            >
              <ShieldCheck size={15} aria-hidden="true" /> Create Sekayi account
            </button>
          </div>

          <form className="workers-subpanel workers-form-stack" onSubmit={handleRecoverAccount}>
            <p className="workers-section-kicker">Returning user</p>
            <h3>Recover existing account</h3>
            <label className="workers-form-field">
              <span>Single-use recovery code</span>
              <input
                type="text"
                value={recoveryInput}
                onChange={(event) => setRecoveryInput(event.target.value)}
                placeholder="Paste your saved recovery code"
                minLength={16}
                required
              />
            </label>
            <button type="submit" className="workers-profile-link">
              Restore session
            </button>
          </form>
        </div>
      ) : (
        <div className="workers-dashboard-stack">
          {loading && <p className="workers-directory-description">Loading your records…</p>}

          {!transactionsEnabled && (
            <p className="workers-directory-description">
              Customer requests, quotations, bookings, and reviews are not available yet.
            </p>
          )}
          {transactionsEnabled && <>
          <div className="workers-subpanel">
            <h3>Service requests ({requests.length})</h3>
            {!requests.length ? (
              <p className="workers-directory-description">
                You have not sent any service requests yet. Browse Discover and select up to 5 providers.
              </p>
            ) : (
              <ul className="workers-record-list">
                {requests.map((reqItem) => (
                  <li key={reqItem.id} className="workers-record-card">
                    <div className="workers-record-header">
                      <strong>{reqItem.title}</strong>
                      <span className="workers-status-pill">{reqItem.status}</span>
                    </div>
                    <p className="workers-record-meta">
                      {reqItem.categoryName} · {reqItem.locationName}
                    </p>
                    <p>{reqItem.description}</p>
                    <div className="workers-recipient-list">
                      {reqItem.recipients.map((rec) => (
                        <div key={rec.recipientId} className="workers-recipient-row">
                          <span>
                            #{rec.slot} {rec.providerName} — <em>{rec.status}</em>
                          </span>
                          {rec.quotes.map((quote) => (
                            <div key={quote.id} className="workers-quote-row">
                              <div>
                                <strong>
                                  {quote.currencyCode} {quote.amount.toFixed(2)}
                                </strong>{" "}
                                (v{quote.version}, {quote.status}) — {quote.summary}
                              </div>
                              {quote.status === "sent" && reqItem.status !== "booked" && (
                                <button
                                  type="button"
                                  className="workers-search-button"
                                  onClick={() => handleAcceptQuote(reqItem.id, quote.id)}
                                >
                                  Accept quote
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="workers-subpanel">
            <h3>My bookings ({bookings.length})</h3>
            {!bookings.length ? (
              <p className="workers-directory-description">
                Confirmed bookings appear here after you accept a provider’s quotation.
              </p>
            ) : (
              <ul className="workers-record-list">
                {bookings.map((booking) => {
                  const draft = reviewDrafts[booking.id] || { rating: 5, comment: "" };
                  return (
                    <li key={booking.id} className="workers-record-card">
                      <div className="workers-record-header">
                        <strong>{booking.requestTitle}</strong>
                        <span className="workers-status-pill">{booking.status}</span>
                      </div>
                      <p className="workers-record-meta">
                        Provider: {booking.providerName} · {booking.currencyCode} {booking.amount.toFixed(2)} · {booking.locationName}
                      </p>
                      {booking.providerContactPhone && (
                        <p className="workers-record-meta">
                          Provider contact:{" "}
                          <a href={`tel:${booking.providerContactPhone}`}>{booking.providerContactPhone}</a>
                          {" "}(you initiate any call or message directly)
                        </p>
                      )}
                      <div className="workers-inline-actions">
                        {booking.status === "in_progress" && (
                          <button
                            type="button"
                            className="workers-search-button"
                            onClick={() => handleBookingStatus(booking.id, "completed")}
                          >
                            Confirm completed
                          </button>
                        )}
                        {booking.status === "confirmed" && (
                          <button
                            type="button"
                            className="workers-reset-button"
                            onClick={() => handleBookingStatus(booking.id, "cancelled")}
                          >
                            Cancel booking
                          </button>
                        )}
                      </div>

                      {booking.status === "completed" && !booking.review && (
                        <form
                          className="workers-review-form"
                          onSubmit={(event) => handleReviewSubmit(event, booking.id)}
                        >
                          <strong>
                            <Star size={14} aria-hidden="true" /> Leave a review
                          </strong>
                          <select
                            value={draft.rating}
                            onChange={(event) =>
                              setReviewDrafts((prev) => ({
                                ...prev,
                                [booking.id]: { ...draft, rating: Number(event.target.value) },
                              }))
                            }
                          >
                            {[5, 4, 3, 2, 1].map((score) => (
                              <option key={score} value={score}>
                                {score} / 5
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            value={draft.comment}
                            onChange={(event) =>
                              setReviewDrafts((prev) => ({
                                ...prev,
                                [booking.id]: { ...draft, comment: event.target.value },
                              }))
                            }
                            placeholder="Share feedback on completed work (optional)"
                            maxLength={1500}
                          />
                          <button type="submit" className="workers-profile-link">
                            Submit review
                          </button>
                        </form>
                      )}
                      {booking.review && (
                        <p className="workers-record-meta">
                          Your review: {booking.review.rating}/5 ({booking.review.status.replace("_", " ")})
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="workers-subpanel">
            <h3>Notifications ({notifications.length})</h3>
            {!notifications.length ? (
              <p className="workers-directory-description">No notifications yet.</p>
            ) : (
              <ul className="workers-record-list">
                {notifications.map((note) => (
                  <li key={note.id} className="workers-record-card">
                    <div className="workers-record-header">
                      <strong>{note.title}</strong>
                      {!note.readAt && (
                        <button
                          type="button"
                          className="workers-reset-button"
                          onClick={() => handleMarkRead(note.id)}
                        >
                          Mark read
                        </button>
                      )}
                    </div>
                    <p>{note.message}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
          </>}
        </div>
      )}
    </section>
  );
}
