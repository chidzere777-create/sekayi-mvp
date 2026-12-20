import { MapPin, UserRound } from "lucide-react";
import VerificationBadge from "./VerificationBadge.jsx";

export default function ProviderCard({
  provider,
  onViewProfile,
  selected = false,
  onToggleSelect,
  disableSelect = false,
}) {
  const skills = Array.isArray(provider.skills) ? provider.skills : [];
  const name = provider.identity?.name || "Not supplied";
  const primarySkill = skills[0];
  const skillName =
    primarySkill?.serviceName ||
    primarySkill?.categoryName ||
    "Skills not supplied";
  const experienceYears =
    typeof primarySkill?.experienceYears === "number" &&
    primarySkill.experienceYears > 0
      ? primarySkill.experienceYears
      : typeof provider.experience === "number" && provider.experience > 0
        ? provider.experience
        : null;
  const serviceAreas = Array.isArray(provider.serviceAreas)
    ? provider.serviceAreas.filter(
        (area) => typeof area === "string" && area.trim(),
      )
    : [];
  const location =
    provider.generalLocation ||
    provider.primaryLocation ||
    serviceAreas[0] ||
    "Location not supplied";
  const additionalAreas = serviceAreas.filter((area) => area !== location);

  return (
    <article
      className="workers-provider-card"
      data-testid={`provider-card-${provider.id || name}`}
    >
      <div className="workers-provider-card-top">
        <span className="workers-provider-avatar" aria-hidden="true">
          {provider.identity?.image ? (
            <img src={provider.identity.image} alt="" />
          ) : (
            <UserRound size={25} aria-hidden="true" />
          )}
        </span>
        <div className="workers-provider-card-heading">
          <h3>{name}</h3>
          {provider.providerType && (
            <p className="workers-provider-type">{provider.providerType}</p>
          )}
        </div>
      </div>
      <div className="workers-provider-primary-skill">
        <strong>{skillName}</strong>
        {primarySkill?.serviceName &&
          primarySkill.categoryName &&
          primarySkill.serviceName !== primarySkill.categoryName && (
            <span>{primarySkill.categoryName}</span>
          )}
      </div>
      <p className="workers-provider-location">
        <MapPin size={15} aria-hidden="true" />
        {location}
      </p>
      {additionalAreas.length > 0 && (
        <p className="workers-provider-coverage">
          Also covers {additionalAreas.join(", ")}
        </p>
      )}
      <div className="workers-provider-card-details">
        {experienceYears && (
          <span>{experienceYears} yrs experience</span>
        )}
        {provider.availability && <span>{provider.availability}</span>}
        {skills.length > 1 && <span>{skills.length} services</span>}
        {provider.verificationStatus && (
          <VerificationBadge status={provider.verificationStatus} compact />
        )}
      </div>
      <div className="workers-card-actions">
        <button
          className="workers-profile-link"
          data-testid={`button-view-provider-profile-${provider.id || name}`}
          type="button"
          onClick={() => onViewProfile?.(provider)}
        >
          View profile
        </button>
        {onToggleSelect && (
          <button
            className={`workers-select-button${selected ? " is-selected" : ""}`}
            data-testid={`button-select-provider-${provider.id || name}`}
            type="button"
            aria-pressed={selected}
            disabled={!selected && disableSelect}
            onClick={() => onToggleSelect(provider)}
          >
            {selected ? "Selected" : "Select"}
          </button>
        )}
      </div>
    </article>
  );
}
