import {
  ArrowLeft,
  MapPin,
  BriefcaseBusiness,
  Building2,
} from "lucide-react";
import VerificationBadge from "./VerificationBadge.jsx";

function supplied(value) {
  return typeof value === "string" && value.trim() ? value : "Not supplied";
}

function initials(name) {
  const words = (typeof name === "string" ? name : "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return words.length
    ? words.slice(0, 2).map((word) => word[0].toLocaleUpperCase()).join("")
    : "—";
}

export default function ProviderProfile({
  provider,
  onBack,
  onRequestService,
}) {
  const skills = Array.isArray(provider.skills) ? provider.skills : [];
  const primaryLocation =
    provider.primaryLocation || provider.generalLocation || "";
  const areas = Array.isArray(provider.serviceAreas)
    ? provider.serviceAreas
        .filter((area) => typeof area === "string" && area.trim())
        .filter((area) => area !== primaryLocation)
    : [];
  const modes = Array.isArray(provider.deliveryModes)
    ? provider.deliveryModes
    : [];
  const qualifications = Array.isArray(provider.qualifications)
    ? provider.qualifications.filter(
        (item) => typeof item === "string" && item.trim(),
      )
    : [];
  const publicContact = provider.publicContact || null;
  const whatsappNumber = publicContact?.whatsapp?.replace(/\D/g, "") || "";
  const introduction =
    typeof provider.introduction === "string" ? provider.introduction.trim() : "";
  const businessInformation =
    typeof provider.businessInformation === "string"
      ? provider.businessInformation.trim()
      : "";
  const availability =
    typeof provider.availability === "string" ? provider.availability.trim() : "";
  const hasExperience =
    Number.isFinite(provider.experience) && provider.experience >= 0;
  const hasCoverage = Boolean(primaryLocation || areas.length || modes.length);
  const hasProfessionalInformation = Boolean(
    hasExperience || businessInformation,
  );
  const reviewSummary =
    provider.reviewSummary && typeof provider.reviewSummary === "object"
      ? provider.reviewSummary
      : null;
  const reviewCount =
    Number.isInteger(reviewSummary?.count) && reviewSummary.count > 0
      ? reviewSummary.count
      : 0;
  const averageRating =
    Number.isFinite(reviewSummary?.averageRating) &&
    reviewSummary.averageRating >= 1 &&
    reviewSummary.averageRating <= 5
      ? reviewSummary.averageRating
      : null;
  const publishedReviews = Array.isArray(provider.reviews)
    ? provider.reviews.filter(
        (review) =>
          Number.isFinite(review?.rating) &&
          review.rating >= 1 &&
          review.rating <= 5,
      )
    : [];
  const hasReviewInformation = reviewCount > 0 || publishedReviews.length > 0;
  const isBusiness =
    provider.providerTypeCode === "business" ||
    /business/i.test(provider.providerType || "");
  const providerName = supplied(provider.identity?.name);
  const providerType =
    provider.providerType ||
    (provider.providerTypeCode === "business"
      ? "Business provider"
      : provider.providerTypeCode === "individual"
        ? "Independent provider"
        : "");

  return (
    <section
      className="workers-profile-view"
      aria-labelledby="workers-profile-title"
    >
      <div className="workers-profile-toolbar">
        <button
          className="workers-back-button"
          data-testid="button-back-to-provider-directory"
          type="button"
          onClick={onBack}
        >
          <ArrowLeft size={16} aria-hidden="true" /> Back to directory
        </button>
      </div>
      <div className="workers-profile-hero">
        <div className="workers-profile-identity">
          <span className="workers-profile-avatar" aria-hidden="true">
            {provider.identity?.image ? (
              <img src={provider.identity.image} alt="" />
            ) : (
              <span className="workers-profile-initials">
                {initials(provider.identity?.name)}
              </span>
            )}
          </span>
          <div>
            {providerType && (
              <p className="workers-profile-kicker">{providerType}</p>
            )}
            <h2 id="workers-profile-title">
              {providerName}
            </h2>
            {isBusiness &&
              provider.businessName &&
              provider.businessName !== provider.identity?.name && (
                <p className="workers-profile-location">
                  <Building2 size={15} aria-hidden="true" />
                  {provider.businessName}
                </p>
              )}
            {primaryLocation && (
              <p className="workers-profile-location">
                <MapPin size={16} aria-hidden="true" />
                {primaryLocation}
              </p>
            )}
          </div>
        </div>
        {provider.verificationStatus && (
          <VerificationBadge status={provider.verificationStatus} compact />
        )}
      </div>

      <div className="workers-profile-grid">
        <div className="workers-profile-core" data-testid="provider-profile-core">
          {skills.length > 0 && (
            <section className="workers-profile-section">
              <p className="workers-profile-kicker">What they do</p>
              <h3>Skills & services</h3>
              <ul className="workers-profile-skills">
                {skills.map((skill, index) => (
                  <li
                    key={`${skill.categoryId || "skill"}-${skill.serviceName || index}`}
                  >
                    <strong>
                      {supplied(skill.serviceName || skill.categoryName)}
                    </strong>
                    {skill.serviceName &&
                      skill.categoryName &&
                      skill.serviceName !== skill.categoryName && (
                        <span>{skill.categoryName}</span>
                      )}
                    {skill.subcategory && <small>{skill.subcategory}</small>}
                    {Number.isFinite(skill.experienceYears) &&
                      skill.experienceYears >= 0 && (
                        <small>
                          {skill.experienceYears} years in this service
                        </small>
                      )}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {introduction && (
            <section className="workers-profile-section">
              <p className="workers-profile-kicker">Introduction</p>
              <h3>About this provider</h3>
              <p>{introduction}</p>
            </section>
          )}
        </div>
        <aside className="workers-profile-side-column">
          <section
            className="workers-profile-actions"
            aria-labelledby="workers-profile-contact-title"
          >
            <p className="workers-profile-kicker">Direct contact</p>
            <h3 id="workers-profile-contact-title">Contact provider</h3>
            {publicContact?.phone || publicContact?.whatsapp ? (
              <div className="workers-direct-contact-actions">
                {publicContact.phone && (
                  <a
                    className="workers-action-enabled"
                    href={`tel:${publicContact.phone}`}
                    data-testid="link-provider-phone"
                  >
                    Call {publicContact.phone}
                  </a>
                )}
                {whatsappNumber && (
                  <a
                    className="workers-action-enabled"
                    href={`https://wa.me/${whatsappNumber}`}
                    target="_blank"
                    rel="noreferrer"
                    data-testid="link-provider-whatsapp"
                  >
                    Message on WhatsApp
                  </a>
                )}
                <small className="workers-unverified-contact-note">
                  Contact details were supplied by the provider and have not
                  been verified by Sekayi.
                </small>
              </div>
            ) : (
              <p>No direct contact details are available for this provider.</p>
            )}
            {onRequestService ? (
              <>
                <p>
                  You can also send a service request through Sekayi. Your exact
                  address stays private until you confirm a booking.
                </p>
                <button
                  className="workers-action-enabled"
                  data-testid="button-request-service-live"
                  type="button"
                  onClick={() => onRequestService(provider)}
                >
                  Request a Service <span>Direct</span>
                </button>
              </>
            ) : (
              <>
                <p>
                  Requests, quotations, bookings, payments and reviews are
                  unavailable in this pilot.
                </p>
                <button
                  data-testid="button-request-service-placeholder"
                  type="button"
                  disabled
                >
                  Request a Service <span>Coming later</span>
                </button>
                <button
                  data-testid="button-request-quotation-placeholder"
                  type="button"
                  disabled
                >
                  Request a Quotation <span>Coming later</span>
                </button>
                <small>
                  Contact details are shown only when the provider has chosen
                  to publish them.
                </small>
              </>
            )}
          </section>
        </aside>
      </div>

      <div className="workers-profile-details" data-testid="provider-profile-details">
        {hasProfessionalInformation && (
          <section className="workers-profile-section workers-profile-information">
            <p className="workers-profile-kicker">Professional information</p>
            <h3>Experience & details</h3>
            {hasExperience && (
              <p>
                <BriefcaseBusiness size={16} aria-hidden="true" />{" "}
                {`${provider.experience} years’ experience`}
              </p>
            )}
            {businessInformation && (
              <p>
                <Building2 size={16} aria-hidden="true" />{" "}
                {businessInformation}
              </p>
            )}
          </section>
        )}
        {availability && (
          <section className="workers-profile-section">
            <p className="workers-profile-kicker">Availability</p>
            <h3>When they work</h3>
            <p>{availability}</p>
          </section>
        )}
        {qualifications.length > 0 && (
          <section className="workers-profile-section">
            <p className="workers-profile-kicker">Qualifications and training</p>
            <h3>Provider-supplied qualifications</h3>
            <p className="workers-provider-supplied-note">
              Supplied by this provider; not verified by Sekayi.
            </p>
            <ul className="workers-qualification-list">
              {qualifications.map((item, index) => (
                <li key={`${item}-${index}`}>{item}</li>
              ))}
            </ul>
          </section>
        )}
        {hasCoverage && (
          <section className="workers-profile-section">
            <p className="workers-profile-kicker">Coverage</p>
            <h3>Service delivery and areas</h3>
            <dl className="workers-profile-facts">
              {modes.length > 0 && (
                <div>
                  <dt>Service delivery</dt>
                  <dd>{modes.join(", ")}</dd>
                </div>
              )}
              {primaryLocation && (
                <div>
                  <dt>Primary location</dt>
                  <dd>{primaryLocation}</dd>
                </div>
              )}
              {areas.length > 0 && (
                <div>
                  <dt>Additional areas</dt>
                  <dd>{areas.join(", ")}</dd>
                </div>
              )}
            </dl>
          </section>
        )}
        {provider.verificationStatus ? (
          <VerificationBadge status={provider.verificationStatus} />
        ) : (
          <p className="workers-verification-empty" role="status">
            No verification status supplied. No level is shown as earned.
          </p>
        )}
        {hasReviewInformation && (
          <section
            className="workers-profile-section workers-profile-reviews"
            aria-labelledby="workers-profile-reviews-title"
          >
            <p className="workers-profile-kicker">Customer feedback</p>
            <h3 id="workers-profile-reviews-title">Ratings and reviews</h3>
            {reviewCount > 0 && (
              <p className="workers-review-summary">
                {averageRating !== null && (
                  <strong>{averageRating.toFixed(1)} / 5</strong>
                )}
                {averageRating !== null && " · "}
                {reviewCount} {reviewCount === 1 ? "review" : "reviews"}
              </p>
            )}
            {publishedReviews.length > 0 && (
              <ul className="workers-published-reviews">
                {publishedReviews.map((review, index) => {
                  const comment =
                    typeof review.comment === "string" ? review.comment.trim() : "";
                  return (
                    <li key={review.id ?? `${review.rating}-${index}`}>
                      <strong>{review.rating} / 5</strong>
                      {comment && <p>{comment}</p>}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}
      </div>
    </section>
  );
}
