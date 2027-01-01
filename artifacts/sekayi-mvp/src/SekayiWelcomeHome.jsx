import { useEffect, useRef, useState } from "react";
import "./SekayiWelcomeHome.css";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

const services = [
  {
    name: "Market",
    href: `${basePath}/market`,
    tone: "market",
    image: `${import.meta.env.BASE_URL}sekayi-market-card.png`,
  },
  {
    name: "Workers",
    href: `${basePath}/workers`,
    tone: "workers",
    image: `${import.meta.env.BASE_URL}sekayi-workers-card.png`,
  },
  {
    name: "Jobs",
    href: `${basePath}/jobs`,
    tone: "jobs",
    image: `${import.meta.env.BASE_URL}sekayi-jobs-card.png`,
  },
];

export default function SekayiWelcomeHome() {
  const [selectedService, setSelectedService] = useState(null);
  const navigationTimer = useRef(null);

  useEffect(
    () => () => {
      window.clearTimeout(navigationTimer.current);
    },
    [],
  );

  function handleServiceSelect(event, service) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }

    event.preventDefault();
    window.clearTimeout(navigationTimer.current);
    setSelectedService(service.tone);
    const reduceMotion = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    navigationTimer.current = window.setTimeout(
      () => window.location.assign(service.href),
      reduceMotion ? 80 : 260,
    );
  }

  return (
    <main className="sekayi-welcome">
      <section className="sekayi-welcome-content" aria-labelledby="sekayi-welcome-title">
        <img
          className="sekayi-welcome-logo"
          src={`${import.meta.env.BASE_URL}sekayi-logo.png`}
          alt="Sekayi"
          width="180"
          height="180"
        />
        <h1 id="sekayi-welcome-title">Welcome</h1>
        <nav
          className={`sekayi-service-cards${selectedService ? " has-selection" : ""}`}
          aria-label="Sekayi services"
        >
          {services.map(({ name, href, tone, image }) => (
            <a
              className={[
                "sekayi-service-card",
                `sekayi-service-card--${tone}`,
                selectedService === tone ? "is-selected" : "",
                selectedService && selectedService !== tone ? "is-dimmed" : "",
              ].filter(Boolean).join(" ")}
              href={href}
              aria-label={`${name}${name === "Jobs" ? ", coming soon" : ""}`}
              aria-current={selectedService === tone ? "true" : undefined}
              key={name}
              data-testid={`service-card-${tone}`}
              onClick={(event) => handleServiceSelect(event, { href, tone })}
            >
              <img src={image} alt="" aria-hidden="true" />
            </a>
          ))}
        </nav>
        <p className="sekayi-welcome-status" role="status" aria-live="polite">
          {selectedService
            ? `Opening ${services.find(({ tone }) => tone === selectedService)?.name}`
            : ""}
        </p>
      </section>
    </main>
  );
}
