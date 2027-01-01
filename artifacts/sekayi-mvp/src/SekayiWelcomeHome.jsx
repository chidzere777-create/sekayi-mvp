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
        <nav className="sekayi-service-cards" aria-label="Sekayi services">
          {services.map(({ name, href, tone, image }) => (
            <a
              className={`sekayi-service-card sekayi-service-card--${tone}`}
              href={href}
              aria-label={`${name}${name === "Jobs" ? ", coming soon" : ""}`}
              key={name}
              data-testid={`service-card-${tone}`}
            >
              <img src={image} alt="" aria-hidden="true" />
            </a>
          ))}
        </nav>
      </section>
    </main>
  );
}
