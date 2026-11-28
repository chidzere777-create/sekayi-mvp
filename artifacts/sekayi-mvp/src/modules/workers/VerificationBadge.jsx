import { BadgeCheck, CircleHelp } from "lucide-react";
import { VERIFICATION_LEVELS } from "./providerData.js";

export default function VerificationBadge({ status, compact = false }) {
  const activeLevel = VERIFICATION_LEVELS.find((level) => level.id === status);

  if (compact) {
    if (!activeLevel) return null;
    return (
      <span
        className={`workers-verification-chip workers-verification-${activeLevel.id}`}
      >
        <BadgeCheck size={14} aria-hidden="true" />
        {activeLevel.label}
      </span>
    );
  }

  return (
    <section
      className="workers-verification-panel"
      aria-labelledby="workers-verification-title"
    >
      <div className="workers-profile-section-heading">
        <div>
          <p className="workers-profile-kicker">Trust & checks</p>
          <h3 id="workers-verification-title">Verification status</h3>
        </div>
        <CircleHelp size={19} aria-hidden="true" />
      </div>
      <p className="workers-verification-caveat">
        A check describes only the step completed. Identity verification does
        not guarantee service quality.
      </p>
      <ol className="workers-verification-levels">
        {VERIFICATION_LEVELS.map((level, index) => {
          const earned = level.id === status;
          return (
            <li className={earned ? "is-earned" : ""} key={level.id}>
              <span className="workers-verification-mark" aria-hidden="true">
                {earned ? <BadgeCheck size={17} /> : index + 1}
              </span>
              <span>
                <strong>{level.label}</strong>
                <small>{level.description}</small>
              </span>
              <span className="workers-verification-state">
                {earned
                  ? "Completed"
                  : status
                    ? "Status not supplied"
                    : "Not supplied"}
              </span>
            </li>
          );
        })}
      </ol>
      {!activeLevel && (
        <p className="workers-verification-empty" role="status">
          No verification status supplied. No level is shown as earned.
        </p>
      )}
    </section>
  );
}
