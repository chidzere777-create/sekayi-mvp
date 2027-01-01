import { BriefcaseBusiness, Plus, ShoppingBasket, Wrench, X } from "lucide-react";
import { useState } from "react";
import { getJobsHref, getMarketHref, getWorkersHref } from "../appRouting.js";
import "./ServiceSwitcher.css";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

const destinations = [
  { id: "market", label: "Market", href: getMarketHref(basePath), icon: ShoppingBasket },
  { id: "workers", label: "Workers", href: getWorkersHref(basePath), icon: Wrench },
  { id: "jobs", label: "Jobs", href: getJobsHref(basePath), icon: BriefcaseBusiness },
];

export default function ServiceSwitcher({ active, variant = "floating", className = "" }) {
  const [open, setOpen] = useState(false);
  const navVariant = variant === "nav";
  const menuId = `sekayi-services-menu-${active}-${navVariant ? "nav" : "floating"}`;

  return (
    <div className={`sekayi-service-switcher ${navVariant ? "sekayi-service-switcher--nav" : "sekayi-service-switcher--floating"} ${className}`.trim()}>
      <button
        type="button"
        className={navVariant ? "nav-item services-nav-trigger" : "services-floating-trigger"}
        aria-label={open ? "Close services" : "Open services"}
        aria-expanded={open}
        aria-controls={menuId}
        aria-pressed={open}
        data-testid={`services-toggle-${active}-${navVariant ? "nav" : "floating"}`}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? <X size={20} aria-hidden="true" /> : <Plus size={20} aria-hidden="true" />}
        <span>Services</span>
      </button>
      {open && (
        <nav id={menuId} className="sekayi-service-switcher-menu" aria-label="Choose a Sekayi service">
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
      )}
    </div>
  );
}
