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
          <p>{provider.providerType || "Provider type not supplied"}</p>
        </div>
      </div>
      <p className="workers-provider-intro">
        {provider.introduction || "Introduction not supplied."}
      </p>
      <div className="workers-provider-skills" aria-label="Skills and services">
        {skills.map((skill, index) => (
          <span
            className="workers-skill-chip"
            key={`${skill.categoryId || "skill"}-${skill.serviceName || index}`}
          >
            {skill.serviceName || skill.categoryName || "Service not supplied"}
          </span>
        ))}
        {!skills.length && (
          <span className="workers-profile-not-supplied">
            Skills not supplied
          </span>
        )}
      </div>
      <p className="workers-provider-location">
        <MapPin size={15} aria-hidden="true" />
        {provider.generalLocation ||
          provider.primaryLocation ||
          "Location not supplied"}
      </p>
      <p className="workers-provider-coverage">
        Service coverage:{" "}
        {(provider.serviceAreas || []).length
          ? provider.serviceAreas.join(", ")
          : "Not supplied"}
      </p>
      {provider.verificationStatus && (
        <VerificationBadge status={provider.verificationStatus} compact />
      )}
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
