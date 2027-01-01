import { ArrowUpRight, BriefcaseBusiness, ShoppingBasket, Wrench } from "lucide-react";
import "./SekayiWelcomeHome.css";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

const services = [
  {
    name: "Market",
    label: "SekayiMarket",
    href: `${basePath}/market`,
    icon: ShoppingBasket,
    tone: "market",
  },
  {
    name: "Workers",
    label: "SekayiWorkers",
    href: `${basePath}/workers`,
    icon: Wrench,
    tone: "workers",
  },
  {
    name: "Jobs",
    label: "SekayiJobs",
    href: `${basePath}/jobs`,
    icon: BriefcaseBusiness,
    tone: "jobs",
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
          {services.map(({ name, label, href, icon: Icon, tone }) => (
            <a
              className={`sekayi-service-card sekayi-service-card--${tone}`}
              href={href}
              key={name}
              data-testid={`service-card-${tone}`}
            >
              <span className="sekayi-service-art" aria-hidden="true">
                <Icon size={44} strokeWidth={1.8} />
              </span>
              <span className="sekayi-service-name">{name}</span>
              <span className="sekayi-service-label">{label}</span>
              <ArrowUpRight className="sekayi-service-arrow" size={19} aria-hidden="true" />
            </a>
          ))}
        </nav>
      </section>
    </main>
  );
}
