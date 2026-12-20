import {
  ArrowLeft,
  MapPin,
  BriefcaseBusiness,
  Clock3,
  Building2,
  UserRound,
} from "lucide-react";
import VerificationBadge from "./VerificationBadge.jsx";

function supplied(value) {
  return value || "Not supplied";
}

export default function ProviderProfile({
  provider,
  preview = false,
  onBack,
  onRequestService,
}) {
  const skills = Array.isArray(provider.skills) ? provider.skills : [];
  const areas = Array.isArray(provider.serviceAreas)
    ? provider.serviceAreas
    : [];
  const modes = Array.isArray(provider.deliveryModes)
    ? provider.deliveryModes
    : [];
  const qualifications = Array.isArray(provider.qualifications)
    ? provider.qualifications
    : [];
  const publicContact = provider.publicContact || null;
  const whatsappNumber = publicContact?.whatsapp?.replace(/\D/g, "") || "";
  const isBusiness =
    provider.providerTypeCode === "business" ||
    /business/i.test(provider.providerType || "");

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
        {preview && (
          <span className="workers-preview-label">
            Generic profile layout preview
          </span>
        )}
      </div>
      <div className="workers-profile-hero">
        <div className="workers-profile-identity">
          <span className="workers-profile-avatar" aria-hidden="true">
            {provider.identity?.image ? (
              <img src={provider.identity.image} alt="" />
            ) : isBusiness ? (
              <Building2 size={32} aria-hidden="true" />
            ) : (
              <UserRound size={32} aria-hidden="true" />
            )}
          </span>
          <div>
            <p className="workers-profile-kicker">
              {supplied(provider.providerType)}
            </p>
            <h2 id="workers-profile-title">
              {supplied(provider.identity?.name)}
            </h2>
            {isBusiness &&
              provider.businessName &&
              provider.businessName !== provider.identity?.name && (
                <p className="workers-profile-location">
                  <Building2 size={15} aria-hidden="true" />
                  {provider.businessName}
                </p>
              )}
            <p className="workers-profile-location">
              <MapPin size={16} aria-hidden="true" />
              {supplied(provider.generalLocation)}
            </p>
          </div>
        </div>
        {provider.verificationStatus && (
          <VerificationBadge status={provider.verificationStatus} compact />
        )}
      </div>

      <div className="workers-profile-grid">
        <div className="workers-profile-main-column">
          <section className="workers-profile-section">
            <p className="workers-profile-kicker">Introduction</p>
            <h3>About this provider</h3>
            <p>{supplied(provider.introduction)}</p>
          </section>
          <section className="workers-profile-section">
            <p className="workers-profile-kicker">What they do</p>
            <h3>Skills & services</h3>
            {skills.length ? (
              <ul className="workers-profile-skills">
                {skills.map((skill, index) => (
                  <li
                    key={`${skill.categoryId || "skill"}-${skill.serviceName || index}`}
                  >
                    <strong>
                      {supplied(skill.serviceName || skill.categoryName)}
                    </strong>
                    <span>{supplied(skill.categoryName)}</span>
                    {skill.subcategory && <small>{skill.subcategory}</small>}
                    {typeof skill.experienceYears === "number" && (
                      <small>{skill.experienceYears} years in this service</small>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="workers-profile-not-supplied">
                Skills and services not supplied.
              </p>
            )}
          </section>
          <section className="workers-profile-section">
            <p className="workers-profile-kicker">Coverage</p>
            <h3>Service areas</h3>
            <dl className="workers-profile-facts">
              <div>
                <dt>Primary location</dt>
                <dd>{supplied(provider.primaryLocation)}</dd>
              </div>
              <div>
                <dt>Additional areas</dt>
                <dd>{areas.length ? areas.join(", ") : "Not supplied"}</dd>
              </div>
              <div>
                <dt>Service delivery</dt>
                <dd>{modes.length ? modes.join(", ") : "Not supplied"}</dd>
              </div>
            </dl>
          </section>
        </div>
        <aside className="workers-profile-side-column">
          <section className="workers-profile-section workers-profile-information">
            <p className="workers-profile-kicker">Professional information</p>
            <h3>Experience & details</h3>
            <p>
              <BriefcaseBusiness size={16} aria-hidden="true" />{" "}
              {provider.experience
                ? `${provider.experience} years’ experience`
                : "Experience not supplied"}
            </p>
            <p>
              <Building2 size={16} aria-hidden="true" />{" "}
              {supplied(provider.businessInformation)}
            </p>
            <p>
              <Clock3 size={16} aria-hidden="true" />{" "}
              {supplied(provider.availability)}
            </p>
            <div className="workers-qualification-list">
              <strong>Qualifications and training · provider-supplied</strong>
              <p className="workers-provider-supplied-note">
                Supplied by this provider; not verified by Sekayi.
              </p>
              {qualifications.length ? (
                <ul>
                  {qualifications.map((item, index) => (
                    <li key={`${item}-${index}`}>{item}</li>
                  ))}
                </ul>
              ) : (
                <p>Not supplied</p>
              )}
            </div>
          </section>
          <VerificationBadge status={provider.verificationStatus} />
          <section className="workers-profile-actions">
            <p className="workers-profile-kicker">Direct contact</p>
            <h3>Contact provider</h3>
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
            {onRequestService && !preview ? (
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
    </section>
  );
}
