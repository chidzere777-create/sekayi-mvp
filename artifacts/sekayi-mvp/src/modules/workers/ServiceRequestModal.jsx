import { useState } from "react";
import { X } from "lucide-react";
import { SERVICE_CATEGORIES } from "./serviceCategories.js";
import { workersApi } from "./workersApi.js";

function createUuid() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
    const rand = Math.floor(Math.random() * 16);
    const value = char === "x" ? rand : (rand & 0x3) | 0x8;
    return value.toString(16);
  });
}

export default function ServiceRequestModal({
  selectedProviders,
  locations,
  defaultCategorySlug,
  account,
  onAccountCreated,
  onSuccess,
  onClose,
}) {
  const [categorySlug, setCategorySlug] = useState(
    defaultCategorySlug || SERVICE_CATEGORIES[0].id,
  );
  const [locationSlug, setLocationSlug] = useState("harare");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [exactAddress, setExactAddress] = useState("");
  const [idempotencyKey] = useState(createUuid);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const selectableLocations = locations.filter(
    (loc) => loc.locationType === "city" || loc.locationType === "suburb",
  );

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      if (!account) {
        const created = await workersApi.createAccount();
        onAccountCreated?.(created);
      }
      const result = await workersApi.createServiceRequest({
        categorySlug,
        locationSlug,
        title: title.trim(),
        description: description.trim(),
        exactAddress: exactAddress.trim() || null,
        recipientProviderIds: selectedProviders.map((provider) => provider.id),
        idempotencyKey,
      });
      onSuccess?.(result);
    } catch (err) {
      setError(err.message || "Unable to send your service request.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="workers-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="workers-request-modal-title">
      <div className="workers-modal-card">
        <div className="workers-modal-header">
          <div>
            <p className="workers-section-kicker">Direct request (max 5 providers)</p>
            <h2 id="workers-request-modal-title">Send service request</h2>
          </div>
          <button
            type="button"
            className="workers-icon-button"
            onClick={onClose}
            aria-label="Close service request form"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <p className="workers-directory-description">
          Sending to {selectedProviders.length} selected provider{selectedProviders.length === 1 ? "" : "s"}:{" "}
          <strong>{selectedProviders.map((p) => p.identity?.name).join(", ")}</strong>. Your exact
          address stays private until you accept a quotation and confirm a booking.
        </p>

        {error && <p className="workers-error-banner" role="alert">{error}</p>}

        <form className="workers-form-stack" onSubmit={handleSubmit}>
          <label className="workers-form-field">
            <span>Service category</span>
            <select
              value={categorySlug}
              onChange={(event) => setCategorySlug(event.target.value)}
              required
            >
              {SERVICE_CATEGORIES.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>

          <label className="workers-form-field">
            <span>General service area</span>
            <select
              value={locationSlug}
              onChange={(event) => setLocationSlug(event.target.value)}
              required
            >
              {selectableLocations.length ? (
                selectableLocations.map((loc) => (
                  <option key={loc.slug} value={loc.slug}>
                    {loc.name}
                  </option>
                ))
              ) : (
                <option value="harare">Harare</option>
              )}
            </select>
          </label>

          <label className="workers-form-field">
            <span>Short job title</span>
            <input
              type="text"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="e.g. Solar inverter fault inspection"
              minLength={3}
              maxLength={160}
              required
            />
          </label>

          <label className="workers-form-field">
            <span>Job details</span>
            <textarea
              rows={4}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Describe what needs to be done and your preferred timing."
              minLength={5}
              maxLength={2500}
              required
            />
          </label>

          <label className="workers-form-field">
            <span>Exact address (private until booking is confirmed)</span>
            <input
              type="text"
              value={exactAddress}
              onChange={(event) => setExactAddress(event.target.value)}
              placeholder="Optional street address or stand number"
              maxLength={300}
            />
          </label>

          <div className="workers-modal-actions">
            <button type="button" className="workers-reset-button" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="workers-search-button"
              disabled={submitting}
              data-testid="button-submit-service-request"
            >
              {submitting ? "Sending…" : "Send request"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
