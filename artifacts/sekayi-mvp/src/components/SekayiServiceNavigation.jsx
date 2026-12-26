import { useEffect, useRef, useState } from "react";
import { BriefcaseBusiness, Grid2X2, HardHat, Home, ShoppingBag } from "lucide-react";
import { getHomeHref, getJobsHref, getMarketHref, getWorkersHref } from "../appRouting.js";
import "./SekayiServiceNavigation.css";

const SERVICES = [
  {
    id: "market",
    label: "SekayiMarket",
    href: getMarketHref,
    mascot: "sekayi-market-mascot.webp",
    icon: ShoppingBag,
    color: "market",
  },
  {
    id: "workers",
    label: "SekayiWorkers",
    href: getWorkersHref,
    mascot: "sekayi-workers-mascot.webp",
    icon: HardHat,
    color: "workers",
  },
  {
    id: "jobs",
    label: "SekayiJobs",
    href: getJobsHref,
    mascot: "sekayi-jobs-mascot.webp",
    icon: BriefcaseBusiness,
    color: "jobs",
  },
];

export function SekayiHomeControl({ basePath = "" }) {
  return (
    <a
      className="sekayi-home-control"
      href={getHomeHref(basePath)}
      aria-label="Sekayi home"
      title="Sekayi home"
      data-testid="sekayi-home-control"
    >
      <Home aria-hidden="true" size={20} />
    </a>
  );
}

export function SekayiServiceSwitcher({
  activeSurface,
  basePath = "",
  jobsEnabled = false,
  navigate = (href) => window.location.assign(href),
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const services = SERVICES.filter((service) => service.id !== "jobs" || jobsEnabled);

  useEffect(() => {
    if (!open) return undefined;

    const firstItem = menuRef.current?.querySelector("button");
    firstItem?.focus();

    function closeOnOutsidePointer(event) {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    }

    function closeOnEscape(event) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    }

    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  function handleMenuKeyDown(event) {
    const items = Array.from(menuRef.current?.querySelectorAll("button") || []);
    const currentIndex = items.indexOf(document.activeElement);
    let nextIndex = currentIndex;

    if (event.key === "ArrowDown") nextIndex = (currentIndex + 1) % items.length;
    else if (event.key === "ArrowUp") nextIndex = (currentIndex - 1 + items.length) % items.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = items.length - 1;
    else return;

    event.preventDefault();
    items[nextIndex]?.focus();
  }

  function selectService(service) {
    setOpen(false);
    if (service.id === activeSurface) return;
    navigate(service.href(basePath));
  }

  return (
    <div className="sekayi-service-navigation">
      <SekayiHomeControl basePath={basePath} />
      <div className="sekayi-service-switcher" ref={rootRef}>
        {open && (
          <div
            className="sekayi-service-menu"
            id="sekayi-service-menu"
            role="menu"
            aria-label="Sekayi services"
            ref={menuRef}
            onKeyDown={handleMenuKeyDown}
          >
            {services.map((service) => {
              const ServiceIcon = service.icon;
              return (
                <button
                  className={`sekayi-service-option ${service.color}`}
                  type="button"
                  role="menuitem"
                  key={service.id}
                  aria-current={service.id === activeSurface ? "page" : undefined}
                  onClick={() => selectService(service)}
                >
                  <img src={`${basePath || ""}/${service.mascot}`} alt="" aria-hidden="true" />
                  <span>{service.label}</span>
                  <ServiceIcon size={17} aria-hidden="true" />
                </button>
              );
            })}
          </div>
        )}
        <button
          className="sekayi-service-trigger"
          type="button"
          ref={triggerRef}
          aria-label={open ? "Close Sekayi service menu" : "Choose Sekayi service"}
          aria-expanded={open}
          aria-controls="sekayi-service-menu"
          onClick={() => setOpen((value) => !value)}
        >
          {open ? <span aria-hidden="true">×</span> : <Grid2X2 aria-hidden="true" size={22} />}
        </button>
      </div>
    </div>
  );
}
