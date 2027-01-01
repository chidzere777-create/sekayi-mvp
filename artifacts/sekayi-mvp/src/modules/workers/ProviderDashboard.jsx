import { useEffect, useRef, useState } from "react";
import { Plus, Send, ShieldCheck, Trash2 } from "lucide-react";
import { workersApi } from "./workersApi.js";

const PROVIDER_STATUS_COPY = {
  draft: {
    tone: "neutral",
    title: "Draft application",
    body: "Add your skills and service coverage areas below, then click Submit for review so a Sekayi administrator can review your profile before publication.",
  },
  pending_review: {
    tone: "pending",
    title: "Application pending review",
    body: "Your provider application is in the administrator review queue. It will appear in the public directory only after approval. Keep your one-time recovery code saved.",
  },
  changes_requested: {
    tone: "warning",
    title: "Changes requested by administrator",
    body: "Please review your profile details, skills, service areas, or public-contact choice below, save your updates, and click Submit for review again.",
  },
  rejected: {
    tone: "danger",
    title: "Application not approved",
    body: "This application was not approved for publication in its current form. Your profile is hidden from the public directory.",
  },
  published: {
    tone: "success",
    title: "Published provider profile",
    body: "Your profile is live in the public SekayiWorkers directory. Private phone and email remain hidden; public phone or WhatsApp appears only if you explicitly opted in.",
  },
  paused: {
    tone: "warning",
    title: "Provider profile paused",
    body: "Your profile is temporarily hidden from the public directory while paused.",
  },
  suspended: {
    tone: "danger",
    title: "Provider profile suspended",
    body: "Your profile has been suspended by an administrator and is hidden from the public directory.",
  },
};

const DELIVERY_MODE_OPTIONS = [
  "Travels to customers",
  "Works from own premises",
];

function normalizeSkill(skill) {
  return {
    categorySlug: String(skill.categorySlug ?? skill.categoryId ?? "").trim(),
    skillName: String(skill.skillName ?? skill.serviceName ?? "").trim(),
    ...(skill.subcategoryId === null || skill.subcategoryId === undefined
      ? {}
      : { subcategoryId: Number(skill.subcategoryId) }),
    experienceYears: skill.experienceYears ?? null,
  };
}

function skillSetFingerprint(skills) {
  const seen = new Set();
  return skills
    .map(normalizeSkill)
    .filter((skill) => skill.categorySlug && skill.skillName)
    .filter((skill) => {
      const identity = `${skill.categorySlug.toLowerCase()}:${skill.skillName.toLowerCase()}`;
      if (seen.has(identity)) return false;
      seen.add(identity);
      return true;
    })
    .map((skill) =>
      JSON.stringify([
        skill.categorySlug.toLowerCase(),
        skill.skillName.toLowerCase(),
        skill.subcategoryId,
        skill.experienceYears,
      ]),
    )
    .sort();
}

function stringListMatches(expected, returned) {
  return (
    Array.isArray(returned) &&
    expected.length === returned.length &&
    expected.every((value, index) => value === returned[index])
  );
}

function serviceAreaListMatches(expected, returned) {
  if (!Array.isArray(returned) || returned.length !== expected.length) {
    return false;
  }
  const returnedBySlug = new Map(
    returned.map((area) => [area?.slug, area?.coverageType]),
  );
  return expected.every(
    (area) => returnedBySlug.get(area.locationSlug) === area.coverageType,
  );
}

function locationLabel(location, locations) {
  const parent = location.parentId
    ? locations.find((item) => item.id === location.parentId)
    : null;
  return location.locationType === "suburb" && parent
    ? `${location.name}, ${parent.name}`
    : location.name;
}

export default function ProviderDashboard({
  account,
  locations,
  onAccountReady,
  onGoToCustomerTab,
  onSkillsSaved,
  onProviderProfileSaved,
  transactionsEnabled = false,
  latestRecoveryCode = "",
  onRecoveryCode,
}) {
  const [provider, setProvider] = useState(null);
  const [requests, setRequests] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [disputes, setDisputes] = useState([]);
  const [disputeDetails, setDisputeDetails] = useState({});
  const [disputeReplies, setDisputeReplies] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saveConfirmation, setSaveConfirmation] = useState(null);
  const [saveErrors, setSaveErrors] = useState({});
  const [saving, setSaving] = useState({
    profile: false,
    skills: false,
    areas: false,
  });
  const saveLocks = useRef({ profile: false, skills: false, areas: false });
  const confirmationTimer = useRef(null);
  const [visibleRecoveryCode, setVisibleRecoveryCode] = useState(latestRecoveryCode);

  // Profile form fields
  const [providerType, setProviderType] = useState("individual");
  const [publicName, setPublicName] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [introduction, setIntroduction] = useState("");
  const [availability, setAvailability] = useState("");
  const [generalLocationSlug, setGeneralLocationSlug] = useState("harare");
  const [privatePhone, setPrivatePhone] = useState("");
  const [privateEmail, setPrivateEmail] = useState("");
  const [publicPhone, setPublicPhone] = useState("");
  const [publicWhatsApp, setPublicWhatsApp] = useState("");
  const [publicContactOptIn, setPublicContactOptIn] = useState(false);
  const [website, setWebsite] = useState("");
  const [qualifications, setQualifications] = useState([]);
  const [qualificationDraft, setQualificationDraft] = useState("");
  const [deliveryModes, setDeliveryModes] = useState([]);
  const [providerCategories, setProviderCategories] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [categoriesError, setCategoriesError] = useState("");

  // Skills & service areas
  const [skills, setSkills] = useState([]);
  const [newSkillCategory, setNewSkillCategory] = useState("");
  const [newSkillSubcategoryId, setNewSkillSubcategoryId] = useState("");
  const [newSkillName, setNewSkillName] = useState("");
  const [newSkillYears, setNewSkillYears] = useState("");
  const [selectedAreaSlugs, setSelectedAreaSlugs] = useState(["harare"]);

  // Quote draft per requestId
  const [quoteDrafts, setQuoteDrafts] = useState({});

  const selectableLocations = locations.filter(
    (loc) => loc.locationType === "city" || loc.locationType === "suburb",
  );
  const newSkillCategoryDetails = providerCategories.find(
    (category) => category.id === newSkillCategory,
  );
  const newSkillSubcategories = Array.isArray(
    newSkillCategoryDetails?.subcategories,
  )
    ? newSkillCategoryDetails.subcategories
    : [];

  async function loadProviderWorkspace(hasAccount = Boolean(account)) {
    if (!hasAccount) {
      setProvider(null);
      setRequests([]);
      setBookings([]);
      setDisputes([]);
      setQualifications([]);
      setDeliveryModes([]);
      setQualificationDraft("");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const profile = await workersApi.getMyProvider();
      setProvider(profile);
      setProviderType(profile.providerTypeCode || "individual");
      setPublicName(profile.identity?.name || "");
      setBusinessName(profile.businessName || "");
      setIntroduction(profile.introduction || "");
      setAvailability(profile.availability || "");
      const hydratedSlug =
        profile.generalLocationSlug ||
        locations.find((loc) => loc.id === profile.generalLocationId)?.slug ||
        "harare";
      setGeneralLocationSlug(hydratedSlug);
      setPrivatePhone(profile.privatePhone || "");
      setPrivateEmail(profile.privateEmail || "");
      setPublicPhone(profile.publicPhone || "");
      setPublicWhatsApp(profile.publicWhatsApp || "");
      setPublicContactOptIn(profile.publicContactOptIn === true);
      setQualifications(
        Array.isArray(profile.qualifications) ? profile.qualifications : [],
      );
      setDeliveryModes(
        Array.isArray(profile.deliveryModes) ? profile.deliveryModes : [],
      );
      setSkills(
        (profile.skills || []).map((skill) => ({
          categorySlug: skill.categoryId,
          skillName: skill.serviceName,
          subcategoryId: skill.subcategoryId ?? null,
          subcategory: skill.subcategory ?? null,
          experienceYears: skill.experienceYears ?? null,
        })),
      );
      const serviceAreaDetails = Array.isArray(profile.serviceAreaDetails)
        ? profile.serviceAreaDetails
        : [];
      const primaryAreas = serviceAreaDetails.filter(
        (area) => area.coverageType === "primary",
      );
      const otherAreas = serviceAreaDetails.filter(
        (area) => area.coverageType !== "primary",
      );
      setSelectedAreaSlugs(
        [...primaryAreas, ...otherAreas].map((area) => area.slug),
      );

      const [reqRows, bookingRows, disputeData] = transactionsEnabled
        ? await Promise.all([
            workersApi.listMyProviderRequests(),
            workersApi.listMyProviderBookings(),
            workersApi.listMyDisputes(),
          ])
        : [[], [], { disputes: [] }];
      setRequests(reqRows);
      setBookings(bookingRows);
      setDisputes(Array.isArray(disputeData?.disputes) ? disputeData.disputes : []);
    } catch (err) {
      if (err.status === 404) {
        setProvider(null);
      } else {
        setError(err.message || "Unable to load Provider Studio.");
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleViewDispute(disputeId) {
    setError("");
    try {
      const detail = await workersApi.getMyDispute(disputeId);
      setDisputeDetails((prev) => ({ ...prev, [disputeId]: detail }));
    } catch (err) {
      setError(err.message || "Unable to load this dispute.");
    }
  }

  async function handleDisputeReply(event, disputeId) {
    event.preventDefault();
    const body = (disputeReplies[disputeId] || "").trim();
    if (!body) return;
    setError("");
    setMessage("");
    try {
      await workersApi.sendDisputeMessage(disputeId, { body });
      setDisputeReplies((prev) => ({ ...prev, [disputeId]: "" }));
      setMessage("Your response was added to the dispute.");
      const detail = await workersApi.getMyDispute(disputeId);
      setDisputeDetails((prev) => ({ ...prev, [disputeId]: detail }));
      await loadProviderWorkspace();
    } catch (err) {
      setError(err.message || "Unable to send your response.");
    }
  }

  useEffect(() => {
    loadProviderWorkspace();
  }, [account?.publicId, transactionsEnabled]);

  useEffect(() => {
    let active = true;
    workersApi
      .listCategories()
      .then((rows) => {
        if (!active) return;
        if (!Array.isArray(rows)) {
          throw new Error("Active service categories are unavailable.");
        }
        setProviderCategories(rows);
        setCategoriesError("");
        setNewSkillCategory((current) =>
          current && rows.some((category) => category.id === current)
            ? current
            : rows[0]?.id || "",
        );
        setCategoriesLoading(false);
      })
      .catch((error) => {
        if (!active) return;
        setCategoriesError(
          error.message || "Active service categories are unavailable.",
        );
        setCategoriesLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setVisibleRecoveryCode(latestRecoveryCode || "");
  }, [latestRecoveryCode]);

  useEffect(
    () => () => {
      if (confirmationTimer.current) clearTimeout(confirmationTimer.current);
    },
    [],
  );

  function clearSaveFeedback() {
    if (confirmationTimer.current) {
      clearTimeout(confirmationTimer.current);
      confirmationTimer.current = null;
    }
    setSaveConfirmation(null);
  }

  function beginSave(section) {
    if (saveLocks.current[section]) return false;
    saveLocks.current[section] = true;
    setSaving((current) => ({ ...current, [section]: true }));
    clearSaveFeedback();
    setSaveErrors((current) => ({ ...current, [section]: "" }));
    setError("");
    setMessage("");
    return true;
  }

  function finishSave(section) {
    saveLocks.current[section] = false;
    setSaving((current) => ({ ...current, [section]: false }));
  }

  function showSaveConfirmation(section, text) {
    clearSaveFeedback();
    setSaveConfirmation({ section, text });
    confirmationTimer.current = setTimeout(() => {
      setSaveConfirmation(null);
      confirmationTimer.current = null;
    }, 3000);
  }

  async function handleSaveProfile(event) {
    event.preventDefault();
    if (!beginSave("profile")) return;
    try {
      let createdAccount = null;
      if (!account) {
        createdAccount = await workersApi.createAccount();
        setVisibleRecoveryCode(createdAccount?.recoveryCode || "");
        onRecoveryCode?.(createdAccount?.recoveryCode);
        onAccountReady?.(createdAccount);
      }
      const payload = {
        providerType,
        publicName: publicName.trim(),
        businessName: businessName.trim() || null,
        introduction: introduction.trim(),
        availability: availability.trim(),
        generalLocationSlug,
        privatePhone: privatePhone.trim() || null,
        privateEmail: privateEmail.trim() || null,
        publicPhone: publicPhone.trim() || null,
        publicWhatsApp: publicWhatsApp.trim() || null,
        publicContactOptIn,
        qualifications: qualifications.map((item) => item.trim()).filter(Boolean),
        deliveryModes,
        website,
      };
      const saved = provider
        ? await workersApi.updateMyProvider(payload)
        : await workersApi.createMyProvider(payload);
      if (
        !stringListMatches(payload.qualifications, saved?.qualifications) ||
        !stringListMatches(payload.deliveryModes, saved?.deliveryModes)
      ) {
        throw new Error(
          "The server did not confirm your qualifications and service delivery details. Your entries are still here; refresh and try again.",
        );
      }
      setProvider(saved);
      setQualifications(saved.qualifications);
      setDeliveryModes(saved.deliveryModes);
      onProviderProfileSaved?.();
      showSaveConfirmation("profile", "Profile saved successfully.");
    } catch (err) {
      setSaveErrors((current) => ({
        ...current,
        profile: err.message || "Unable to save provider profile. Please try again.",
      }));
    } finally {
      finishSave("profile");
    }
  }

  async function handleSubmitForReview() {
    setError("");
    setMessage("");
    try {
      await workersApi.updateMyProvider({ status: "pending_review" });
      setMessage("Profile submitted for administrator review.");
      await loadProviderWorkspace();
    } catch (err) {
      setError(err.message || "Unable to submit profile for review.");
    }
  }

  async function handleSaveSkills() {
    if (!beginSave("skills")) return;
    try {
      const result = await workersApi.replaceMySkills(skills.map(normalizeSkill));
      if (
        !Array.isArray(result?.skills) ||
        JSON.stringify(skillSetFingerprint(skills)) !==
          JSON.stringify(skillSetFingerprint(result.skills))
      ) {
        throw new Error(
          "The server did not confirm the selected skills. Your selections are still here; refresh and try again.",
        );
      }
      setSkills(
        result.skills.map((skill) => ({
          ...normalizeSkill(skill),
          subcategory: skill.subcategory ?? null,
        })),
      );
      onSkillsSaved?.();
      showSaveConfirmation("skills", "Skills saved successfully.");
    } catch (err) {
      setSaveErrors((current) => ({
        ...current,
        skills: err.message || "Unable to save skills. Please try again.",
      }));
    } finally {
      finishSave("skills");
    }
  }

  function handleAddSkill() {
    if (!newSkillName.trim()) return;
    setSkills((prev) => [
      ...prev,
      {
        categorySlug: newSkillCategory,
        skillName: newSkillName.trim(),
        subcategoryId: newSkillSubcategoryId
          ? Number(newSkillSubcategoryId)
          : null,
        experienceYears: newSkillYears ? Number(newSkillYears) : null,
      },
    ]);
    setNewSkillName("");
    setNewSkillYears("");
    setNewSkillSubcategoryId("");
  }

  function handleAddQualification() {
    const qualification = qualificationDraft.trim();
    if (!qualification || qualifications.length >= 15) return;
    setQualifications((current) => [...current, qualification]);
    setQualificationDraft("");
  }

  async function handleSaveAreas() {
    if (!beginSave("areas")) return;
    try {
      const expectedAreas = selectedAreaSlugs.map((slug, idx) => ({
        locationSlug: slug,
        coverageType: idx === 0 ? "primary" : "serves",
      }));
      const saved = await workersApi.replaceMyServiceAreas(expectedAreas);
      if (!serviceAreaListMatches(expectedAreas, saved?.serviceAreaDetails)) {
        throw new Error(
          "The server did not confirm the selected service areas. Your selections are still here; refresh and try again.",
        );
      }
      showSaveConfirmation("areas", "Service coverage areas saved successfully.");
    } catch (err) {
      setSaveErrors((current) => ({
        ...current,
        areas: err.message || "Unable to save service coverage areas. Please try again.",
      }));
    } finally {
      finishSave("areas");
    }
  }

  async function handleSendQuote(event, requestId) {
    event.preventDefault();
    const draft = quoteDrafts[requestId] || { amount: "", currencyCode: "USD", summary: "" };
    setError("");
    setMessage("");
    try {
      await workersApi.createQuote(requestId, {
        amount: Number(draft.amount),
        currencyCode: draft.currencyCode || "USD",
        summary: draft.summary.trim(),
      });
      setMessage("Quotation sent to customer.");
      await loadProviderWorkspace();
    } catch (err) {
      setError(err.message || "Unable to send quotation.");
    }
  }

  async function handleProviderBookingStatus(bookingId, status) {
    setError("");
    setMessage("");
    try {
      await workersApi.updateProviderBookingStatus(bookingId, status);
      setMessage(`Booking marked ${status.replace("_", " ")}.`);
      await loadProviderWorkspace();
    } catch (err) {
      setError(err.message || "Unable to update booking.");
    }
  }

  return (
    <section className="workers-section workers-dashboard" aria-labelledby="workers-provider-studio-title">
      <div className="workers-section-heading">
        <div>
          <p className="workers-section-kicker">Provider Studio</p>
          <h2 id="workers-provider-studio-title">
            {provider ? `Manage ${provider.identity?.name}` : "Register as a service provider"}
          </h2>
        </div>
        {provider && <span className="workers-status-pill">{provider.status.replace("_", " ")}</span>}
      </div>

      {!account && (
        <p className="workers-directory-description">
          Creating a provider profile automatically creates a server-verified Sekayi account (or you can{" "}
          <button type="button" className="workers-inline-link" onClick={onGoToCustomerTab}>
            recover an existing account
          </button>
          ).
        </p>
      )}

      {error && <p className="workers-error-banner" role="alert">{error}</p>}
      {message && <p className="workers-success-banner" role="status">{message}</p>}
      {provider && PROVIDER_STATUS_COPY[provider.status] && (
        <div
          className={`workers-status-banner is-${PROVIDER_STATUS_COPY[provider.status].tone}`}
          role="status"
          data-testid="status-provider-application-banner"
        >
          <strong>{PROVIDER_STATUS_COPY[provider.status].title}</strong>
          <p>{PROVIDER_STATUS_COPY[provider.status].body}</p>
          {provider.publicContactPendingReview && (
            <p>
              <strong>Public contact update pending review:</strong> Your
              updated public phone or WhatsApp details stay hidden until an
              administrator approves them.
            </p>
          )}
        </div>
      )}
      {visibleRecoveryCode && (
        <div className="workers-recovery-box" data-testid="box-provider-recovery-code">
          <div className="workers-recovery-heading">
            <ShieldCheck size={16} aria-hidden="true" />
            <strong>One-time recovery code — save this now</strong>
          </div>
          <code>{visibleRecoveryCode}</code>
          <p>This code is shown once and replaces contact-based recovery for this pilot. Save it somewhere private before leaving; it is needed to recover access on another device.</p>
        </div>
      )}
      {loading && <p className="workers-directory-description">Loading provider workspace…</p>}

      <div className="workers-dashboard-stack">
        <form className="workers-subpanel workers-form-stack" onSubmit={handleSaveProfile}>
          <h3>Profile details</h3>
          {saveErrors.profile && <p className="workers-error-banner" role="alert">{saveErrors.profile}</p>}
          {saveConfirmation?.section === "profile" && (
            <p className="workers-success-banner" role="status" data-testid="provider-save-feedback-profile">
              {saveConfirmation.text}
            </p>
          )}
          <label className="workers-honeypot" aria-hidden="true">
            Leave this field blank
            <input
              type="text"
              name="website"
              tabIndex={-1}
              autoComplete="off"
              value={website}
              onChange={(event) => setWebsite(event.target.value)}
            />
          </label>
          <div className="workers-form-row">
            <label className="workers-form-field">
              <span>Provider type</span>
              <select value={providerType} onChange={(e) => setProviderType(e.target.value)}>
                <option value="individual">Individual professional</option>
                <option value="business">Business</option>
              </select>
            </label>
            <label className="workers-form-field">
              <span>Public display name</span>
              <input
                type="text"
                value={publicName}
                onChange={(e) => setPublicName(e.target.value)}
                placeholder="Name shown in directory"
                minLength={2}
                maxLength={120}
                required
              />
            </label>
          </div>

          {providerType === "business" && (
            <label className="workers-form-field">
              <span>Business name</span>
              <input
                type="text"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                placeholder="Registered or trading business name"
                maxLength={120}
                required
              />
            </label>
          )}

          <div className="workers-form-row">
            <label className="workers-form-field">
              <span>Primary general area</span>
              <select
                value={generalLocationSlug}
                onChange={(e) => setGeneralLocationSlug(e.target.value)}
              >
                {selectableLocations.length ? (
                  selectableLocations.map((loc) => (
                    <option key={loc.slug} value={loc.slug}>
                      {locationLabel(loc, locations)}
                    </option>
                  ))
                ) : (
                  <option value="harare">Harare</option>
                )}
              </select>
            </label>
            <label className="workers-form-field">
              <span>Availability</span>
              <input
                type="text"
                value={availability}
                onChange={(e) => setAvailability(e.target.value)}
                placeholder="e.g. Mon–Sat, 08:00–17:00"
              />
            </label>
          </div>

          <label className="workers-form-field">
            <span>Introduction</span>
            <textarea
              rows={3}
              value={introduction}
              onChange={(e) => setIntroduction(e.target.value)}
              placeholder="Summarize your skills and service approach."
            />
          </label>

          <fieldset className="workers-profile-completeness-fieldset">
            <legend>Qualifications and training</legend>
            <p>
              These are provider-supplied details and are not verified by
              Sekayi.
            </p>
            <div className="workers-form-row">
              <input
                type="text"
                value={qualificationDraft}
                onChange={(event) => setQualificationDraft(event.target.value)}
                placeholder="e.g. Trade certificate or relevant training"
                maxLength={160}
                aria-label="Add a qualification or training"
              />
              <button
                type="button"
                className="workers-reset-button"
                onClick={handleAddQualification}
                disabled={!qualificationDraft.trim() || qualifications.length >= 15}
              >
                <Plus size={14} aria-hidden="true" /> Add qualification
              </button>
            </div>
            {qualifications.length > 0 ? (
              <ul className="workers-qualification-editor">
                {qualifications.map((qualification, index) => (
                  <li key={`qualification-${index}`}>
                    <input
                      type="text"
                      value={qualification}
                      onChange={(event) =>
                        setQualifications((current) =>
                          current.map((item, itemIndex) =>
                            itemIndex === index ? event.target.value : item,
                          ),
                        )
                      }
                      maxLength={160}
                      aria-label={`Qualification or training ${index + 1}`}
                    />
                    <button
                      type="button"
                      className="workers-reset-button"
                      aria-label={`Remove qualification ${index + 1}`}
                      onClick={() =>
                        setQualifications((current) =>
                          current.filter((_, itemIndex) => itemIndex !== index),
                        )
                      }
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="workers-directory-description">
                No qualifications or training added.
              </p>
            )}
          </fieldset>

          <fieldset className="workers-profile-completeness-fieldset">
            <legend>Service delivery</legend>
            <p>Select one or both options. Only selected arrangements are shown publicly.</p>
            <div className="workers-area-checkboxes">
              {DELIVERY_MODE_OPTIONS.map((mode) => (
                <label key={mode} className="workers-checkbox-pill">
                  <input
                    type="checkbox"
                    checked={deliveryModes.includes(mode)}
                    onChange={() =>
                      setDeliveryModes((current) =>
                        current.includes(mode)
                          ? current.filter((item) => item !== mode)
                          : [...current, mode],
                      )
                    }
                  />
                  <span>{mode}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="workers-form-row">
            <label className="workers-form-field">
              <span>Private phone (hidden from public directory)</span>
              <input
                type="tel"
                value={privatePhone}
                onChange={(e) => setPrivatePhone(e.target.value)}
                placeholder="Revealed only for confirmed bookings"
              />
            </label>
            <label className="workers-form-field">
              <span>Private email (never shown publicly)</span>
              <input
                type="email"
                value={privateEmail}
                onChange={(e) => setPrivateEmail(e.target.value)}
                placeholder="Optional private email"
              />
            </label>
          </div>

          <fieldset className="workers-public-contact">
            <legend>Optional public contact</legend>
            <p>
              These details appear on your public profile only if you give
              permission. Sekayi does not verify them.
            </p>
            <div className="workers-form-row">
              <label className="workers-form-field">
                <span>Public phone</span>
                <input
                  type="tel"
                  value={publicPhone}
                  onChange={(event) => setPublicPhone(event.target.value)}
                  placeholder="+263771234567"
                  autoComplete="tel"
                />
              </label>
              <label className="workers-form-field">
                <span>Public WhatsApp</span>
                <input
                  type="tel"
                  value={publicWhatsApp}
                  onChange={(event) => setPublicWhatsApp(event.target.value)}
                  placeholder="+263771234567"
                  autoComplete="tel"
                />
              </label>
            </div>
            <label className="workers-public-contact-consent">
              <input
                type="checkbox"
                checked={publicContactOptIn}
                onChange={(event) => setPublicContactOptIn(event.target.checked)}
              />
              <span>
                I agree to show the public phone and WhatsApp details I entered
                on my provider profile.
              </span>
            </label>
          </fieldset>

          <div className="workers-inline-actions">
            <button
              type="submit"
              className="workers-search-button"
              data-testid="button-save-provider-profile"
              disabled={saving.profile}
            >
              {saving.profile ? "Saving profile…" : provider ? "Save profile" : "Create draft profile"}
            </button>
            {provider && (provider.status === "draft" || provider.status === "changes_requested") && (
              <button
                type="button"
                className="workers-profile-link"
                onClick={handleSubmitForReview}
              >
                <ShieldCheck size={15} aria-hidden="true" /> Submit for review
              </button>
            )}
          </div>
        </form>

        {provider && (
          <>
            <div className="workers-subpanel workers-form-stack">
              <h3>Skills & categories</h3>
              <p className="workers-directory-description">
                Add your services and experience so customers can understand your work.
              </p>
              {saveErrors.skills && <p className="workers-error-banner" role="alert">{saveErrors.skills}</p>}
              {saveConfirmation?.section === "skills" && (
                <p className="workers-success-banner" role="status" data-testid="provider-save-feedback-skills">
                  {saveConfirmation.text}
                </p>
              )}
              {categoriesLoading && (
                <p className="workers-directory-description" role="status">
                  Loading active service categories and subcategories…
                </p>
              )}
              {categoriesError && (
                <p className="workers-error-banner" role="alert">
                  Active service taxonomy is unavailable. Existing skills are
                  preserved, but category and subcategory edits are disabled.
                </p>
              )}
              {!categoriesLoading &&
                !categoriesError &&
                providerCategories.length === 0 && (
                  <p className="workers-directory-description" role="status">
                    No active service categories are available.
                  </p>
                )}
              <div className="workers-form-row">
                <select
                  aria-label="Skill category"
                  value={newSkillCategory}
                  disabled={categoriesLoading || Boolean(categoriesError) || !providerCategories.length}
                  onChange={(e) => {
                    setNewSkillCategory(e.target.value);
                    setNewSkillSubcategoryId("");
                  }}
                >
                  {providerCategories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="New skill subcategory"
                  value={newSkillSubcategoryId}
                  disabled={
                    categoriesLoading ||
                    Boolean(categoriesError) ||
                    !newSkillCategory
                  }
                  onChange={(event) =>
                    setNewSkillSubcategoryId(event.target.value)
                  }
                >
                  <option value="">No subcategory</option>
                  {newSkillSubcategories.map((subcategory) => (
                    <option key={subcategory.id} value={String(subcategory.id)}>
                      {subcategory.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={newSkillName}
                  onChange={(e) => setNewSkillName(e.target.value)}
                  placeholder="Specific skill (e.g. Solar installation)"
                />
                <input
                  type="number"
                  min={0}
                  max={80}
                  value={newSkillYears}
                  onChange={(e) => setNewSkillYears(e.target.value)}
                  placeholder="Years"
                  aria-label="Years of experience for new skill"
                />
                <button
                  type="button"
                  className="workers-reset-button"
                  onClick={handleAddSkill}
                  disabled={
                    !newSkillCategory ||
                    categoriesLoading ||
                    Boolean(categoriesError)
                  }
                >
                  <Plus size={14} aria-hidden="true" /> Add skill
                </button>
              </div>
              <ul className="workers-chip-edit-list workers-skill-editor-list">
                {skills.map((skill, idx) => {
                  const category = providerCategories.find(
                    (item) => item.id === skill.categorySlug,
                  );
                  const subcategories = Array.isArray(category?.subcategories)
                    ? category.subcategories
                    : [];
                  const currentSubcategoryIsActive = subcategories.some(
                    (item) => Number(item.id) === Number(skill.subcategoryId),
                  );
                  return (
                    <li
                      key={`${skill.categorySlug}-${skill.skillName}-${idx}`}
                      className="workers-skill-chip workers-skill-editor-row"
                    >
                      <span>
                        {skill.skillName} (
                        {category?.name || skill.categorySlug})
                      </span>
                      <label>
                        Subcategory
                        <select
                          aria-label={`Subcategory for ${skill.skillName}`}
                          value={
                            skill.subcategoryId === null ||
                            skill.subcategoryId === undefined
                              ? ""
                              : String(skill.subcategoryId)
                          }
                          disabled={
                            categoriesLoading ||
                            Boolean(categoriesError) ||
                            !category
                          }
                          onChange={(event) =>
                            setSkills((current) =>
                              current.map((item, itemIndex) => {
                                if (itemIndex !== idx) return item;
                                const selected = subcategories.find(
                                  (subcategory) =>
                                    String(subcategory.id) === event.target.value,
                                );
                                return {
                                  ...item,
                                  subcategoryId: selected
                                    ? Number(selected.id)
                                    : null,
                                  subcategory: selected?.name ?? null,
                                };
                              }),
                            )
                          }
                        >
                          <option value="">No subcategory</option>
                          {skill.subcategoryId !== null &&
                            skill.subcategoryId !== undefined &&
                            !currentSubcategoryIsActive && (
                              <option value={String(skill.subcategoryId)}>
                                Existing unavailable:{" "}
                                {skill.subcategory || "subcategory"}
                              </option>
                            )}
                          {subcategories.map((subcategory) => (
                            <option
                              key={subcategory.id}
                              value={String(subcategory.id)}
                            >
                              {subcategory.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Years
                        <input
                          type="number"
                          min={0}
                          max={80}
                          step={1}
                          value={skill.experienceYears ?? ""}
                          aria-label={`Years of experience in ${skill.skillName}`}
                          onChange={(event) =>
                            setSkills((current) =>
                              current.map((item, itemIndex) =>
                                itemIndex === idx
                                  ? {
                                      ...item,
                                      experienceYears: event.target.value
                                        ? Number(event.target.value)
                                        : null,
                                    }
                                  : item,
                              ),
                            )
                          }
                        />
                      </label>
                      <button
                        type="button"
                        aria-label={`Remove ${skill.skillName}`}
                        onClick={() =>
                          setSkills((prev) =>
                            prev.filter((_, itemIndex) => itemIndex !== idx),
                          )
                        }
                      >
                        <Trash2 size={12} aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
              <div>
                <button
                  type="button"
                  className="workers-profile-link"
                  onClick={handleSaveSkills}
                  disabled={saving.skills}
                >
                  {saving.skills ? "Saving skills…" : "Save skills"}
                </button>
              </div>
            </div>

            <div className="workers-subpanel workers-form-stack">
              <h3>Service coverage areas</h3>
              <p className="workers-directory-description">
                Your first selected location is primary; the others are additional service areas.
              </p>
              {saveErrors.areas && <p className="workers-error-banner" role="alert">{saveErrors.areas}</p>}
              {saveConfirmation?.section === "areas" && (
                <p className="workers-success-banner" role="status" data-testid="provider-save-feedback-areas">
                  {saveConfirmation.text}
                </p>
              )}
              <div className="workers-area-checkboxes">
                {selectableLocations.map((loc) => {
                  const checked = selectedAreaSlugs.includes(loc.slug);
                  return (
                    <label key={loc.slug} className="workers-checkbox-pill">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedAreaSlugs((prev) =>
                            checked ? prev.filter((item) => item !== loc.slug) : [...prev, loc.slug],
                          )
                        }
                      />
                      <span>{locationLabel(loc, locations)}</span>
                    </label>
                  );
                })}
              </div>
              <div>
                <button
                  type="button"
                  className="workers-profile-link"
                  onClick={handleSaveAreas}
                  disabled={saving.areas}
                >
                  {saving.areas ? "Saving service areas…" : "Save coverage areas"}
                </button>
              </div>
            </div>

            {transactionsEnabled && <><div className="workers-subpanel">
              <h3>Incoming service requests ({requests.length})</h3>
              {!requests.length ? (
                <p className="workers-directory-description">
                  Requests sent to your published profile will appear here.
                </p>
              ) : (
                <ul className="workers-record-list">
                  {requests.map((reqItem) => {
                    const draft = quoteDrafts[reqItem.requestId] || {
                      amount: "",
                      currencyCode: "USD",
                      summary: "",
                    };
                    return (
                      <li key={reqItem.requestId} className="workers-record-card">
                        <div className="workers-record-header">
                          <strong>{reqItem.title}</strong>
                          <span className="workers-status-pill">{reqItem.recipientStatus}</span>
                        </div>
                        <p className="workers-record-meta">
                          {reqItem.categoryName} · {reqItem.generalLocation} (exact address stays private until booked)
                        </p>
                        <p>{reqItem.description}</p>

                        {(reqItem.requestStatus === "open" || reqItem.requestStatus === "quoted") && (
                          <form
                            className="workers-quote-form"
                            onSubmit={(event) => handleSendQuote(event, reqItem.requestId)}
                          >
                            <select
                              value={draft.currencyCode}
                              onChange={(e) =>
                                setQuoteDrafts((prev) => ({
                                  ...prev,
                                  [reqItem.requestId]: { ...draft, currencyCode: e.target.value },
                                }))
                              }
                            >
                              <option value="USD">USD</option>
                              <option value="ZWG">ZWG</option>
                              <option value="ZAR">ZAR</option>
                            </select>
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              required
                              placeholder="Amount"
                              value={draft.amount}
                              onChange={(e) =>
                                setQuoteDrafts((prev) => ({
                                  ...prev,
                                  [reqItem.requestId]: { ...draft, amount: e.target.value },
                                }))
                              }
                            />
                            <input
                              type="text"
                              required
                              minLength={3}
                              placeholder="Scope & quote summary"
                              value={draft.summary}
                              onChange={(e) =>
                                setQuoteDrafts((prev) => ({
                                  ...prev,
                                  [reqItem.requestId]: { ...draft, summary: e.target.value },
                                }))
                              }
                            />
                            <button type="submit" className="workers-search-button">
                              <Send size={14} aria-hidden="true" /> Send quote
                            </button>
                          </form>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="workers-subpanel">
              <h3>My provider bookings ({bookings.length})</h3>
              {!bookings.length ? (
                <p className="workers-directory-description">
                  Accepted quotations become bookings here.
                </p>
              ) : (
                <ul className="workers-record-list">
                  {bookings.map((booking) => (
                    <li key={booking.id} className="workers-record-card">
                      <div className="workers-record-header">
                        <strong>{booking.requestTitle}</strong>
                        <span className="workers-status-pill">{booking.status}</span>
                      </div>
                      <p className="workers-record-meta">
                        {booking.currencyCode} {booking.amount.toFixed(2)} · {booking.locationName}
                        {booking.exactAddress ? ` · Address: ${booking.exactAddress}` : ""}
                      </p>
                      <div className="workers-inline-actions">
                        {booking.status === "confirmed" && (
                          <button
                            type="button"
                            className="workers-search-button"
                            onClick={() => handleProviderBookingStatus(booking.id, "in_progress")}
                          >
                            Start work
                          </button>
                        )}
                        {booking.status === "in_progress" && (
                          <button
                            type="button"
                            className="workers-search-button"
                            onClick={() => handleProviderBookingStatus(booking.id, "completed")}
                          >
                            Mark completed
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="workers-subpanel">
              <h3>Dispute cases ({disputes.length})</h3>
              {!disputes.length ? (
                <p className="workers-directory-description">
                  Disputes about your bookings will appear here.
                </p>
              ) : (
                <ul className="workers-record-list">
                  {disputes.map((dispute) => {
                    const detail = disputeDetails[dispute.id];
                    return (
                      <li key={dispute.id} className="workers-record-card">
                        <div className="workers-record-header">
                          <strong>{dispute.requestTitle}</strong>
                          <span className="workers-status-pill">
                            {dispute.status.replaceAll("_", " ")}
                          </span>
                        </div>
                        <p className="workers-record-meta">
                          Reason: {dispute.reasonCode.replaceAll("_", " ")}
                        </p>
                        <button
                          type="button"
                          className="workers-reset-button"
                          onClick={() => handleViewDispute(dispute.id)}
                        >
                          {detail ? "Refresh case" : "View case"}
                        </button>
                        {detail && (
                          <div className="workers-dispute-detail">
                            <p>{detail.description}</p>
                            <ol aria-label="Dispute history">
                              {detail.entries.map((entry) => (
                                <li key={entry.id}>
                                  <strong>{entry.actorRole.replaceAll("_", " ")}</strong>
                                  {entry.body && <p>{entry.body}</p>}
                                  <time dateTime={entry.createdAt}>
                                    {new Date(entry.createdAt).toLocaleString()}
                                  </time>
                                </li>
                              ))}
                            </ol>
                            {!["resolved", "dismissed"].includes(detail.status) && (
                              <form
                                className="workers-dispute-form"
                                onSubmit={(event) => handleDisputeReply(event, dispute.id)}
                              >
                                <label htmlFor={`provider-dispute-reply-${dispute.id}`}>
                                  Your response
                                </label>
                                <textarea
                                  id={`provider-dispute-reply-${dispute.id}`}
                                  value={disputeReplies[dispute.id] || ""}
                                  onChange={(event) =>
                                    setDisputeReplies((prev) => ({
                                      ...prev,
                                      [dispute.id]: event.target.value,
                                    }))
                                  }
                                  maxLength={3000}
                                  required
                                />
                                <small>Evidence uploads are not enabled yet.</small>
                                <button type="submit" className="workers-search-button">
                                  Send response
                                </button>
                              </form>
                            )}
                            {detail.resolutionSummary && (
                              <p>
                                Outcome: {detail.resolutionCode?.replaceAll("_", " ")}.
                                {" "}{detail.resolutionSummary}
                              </p>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            </>}
          </>
        )}
      </div>
    </section>
  );
}
