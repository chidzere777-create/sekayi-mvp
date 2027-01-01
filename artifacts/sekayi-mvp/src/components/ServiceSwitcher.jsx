import { BriefcaseBusiness, Grid2X2, House, ShoppingBasket, Wrench } from "lucide-react";
import { getHomeHref, getJobsHref, getMarketHref, getWorkersHref } from "../appRouting.js";
import "./ServiceSwitcher.css";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

const destinations = [
  { id: "home", label: "Sekayi home", href: getHomeHref(basePath), icon: House },
  { id: "market", label: "Market", href: getMarketHref(basePath), icon: ShoppingBasket },
  { id: "workers", label: "Workers", href: getWorkersHref(basePath), icon: Wrench },
  { id: "jobs", label: "Jobs", href: getJobsHref(basePath), icon: BriefcaseBusiness },
];

export default function ServiceSwitcher({ active }) {
  return (
    <details className="sekayi-service-switcher">
      <summary aria-label="Open Sekayi service navigation">
        <Grid2X2 size={18} aria-hidden="true" />
        <span>Services</span>
      </summary>
      <nav className="sekayi-service-switcher-menu" aria-label="Sekayi destinations">
        {destinations.map(({ id, label, href, icon: Icon }) => (
          <a
            href={href}
            key={id}
            aria-current={active === id ? "page" : undefined}
            data-testid={`service-switcher-${id}`}
          >
            <Icon size={17} aria-hidden="true" />
            <span>{label}</span>
          </a>
        ))}
      </nav>
    </details>
  );
}
