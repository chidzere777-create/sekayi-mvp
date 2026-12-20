import { useEffect, useRef, useState } from "react";
import {
  Bell,
  BriefcaseBusiness,
  Building2,
  CircleHelp,
  ClipboardList,
  Compass,
  Moon,
  Sun,
  UserRound,
  X,
} from "lucide-react";

const SUPPORT_HREF = "https://wa.me/263779701742";

export default function WorkersDrawer({
  open,
  onClose,
  activeTab,
  activeSection,
  account,
  transactionsEnabled,
  theme,
  onThemeChange,
  onNavigate,
}) {
  const [rendered, setRendered] = useState(open);
  const [closing, setClosing] = useState(false);
  const closeButtonRef = useRef(null);

  useEffect(() => {
    if (open) {
      setRendered(true);
      setClosing(false);
      if (!rendered) return undefined;
      const focusTimeout = window.setTimeout(() => closeButtonRef.current?.focus(), 0);
      return () => window.clearTimeout(focusTimeout);
    }
    if (!rendered) return undefined;
    setClosing(true);
    const timeout = window.setTimeout(() => {
      setRendered(false);
      setClosing(false);
    }, 210);
    return () => window.clearTimeout(timeout);
  }, [open, rendered]);

  if (!rendered) return null;

  const destinations = [
    { label: "Discover Services", icon: Compass, tab: "discover", section: "discover" },
    { label: "Sekayi Jobs", icon: Building2, tab: "jobs", section: "jobs" },
    { label: "Provider Studio", icon: BriefcaseBusiness, tab: "provider", section: "provider" },
    ...(account && transactionsEnabled
      ? [
          { label: "My Requests", icon: ClipboardList, tab: "customer", section: "requests" },
          { label: "My Bookings", icon: BriefcaseBusiness, tab: "customer", section: "bookings" },
        ]
      : []),
    ...(account
      ? [{ label: "Notifications", icon: Bell, tab: "customer", section: "notifications" }]
      : []),
    {
      label: "Night Mode",
      icon: theme === "dark" ? Sun : Moon,
      tab: null,
      section: "theme",
      themeToggle: true,
    },
    { label: "My Account", icon: UserRound, tab: "customer", section: "account" },
  ];

  return (
    <div
      className="workers-drawer-overlay"
      data-closing={closing ? "true" : undefined}
      data-testid="workers-drawer-backdrop"
      aria-hidden={!open}
      inert={!open}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside
        id="workers-side-drawer"
        className="workers-drawer"
        data-closing={closing ? "true" : undefined}
        role="dialog"
        aria-modal="true"
        aria-label="SekayiWorkers navigation"
        data-testid="workers-drawer"
      >
        <div className="workers-drawer-heading">
          <div>
            <span className="workers-drawer-kicker">SekayiWorkers</span>
            <h2>Where to?</h2>
          </div>
          <button
            type="button"
            ref={closeButtonRef}
            className="workers-icon-button"
            aria-label="Close menu"
            data-testid="button-close-workers-drawer"
            onClick={onClose}
          >
            <X size={19} aria-hidden="true" />
          </button>
        </div>
        <nav className="workers-drawer-nav" aria-label="Workers destinations">
          {destinations.map(({ label, icon: Icon, tab, section }) => {
            const themeToggle = section === "theme";
            const active = !themeToggle && activeTab === tab && activeSection === section;
            return (
              <button
                key={section}
                type="button"
                className={`workers-drawer-item${active ? " is-active" : ""}`}
                aria-current={active ? "page" : undefined}
                aria-pressed={themeToggle ? theme === "dark" : undefined}
                data-testid={`workers-destination-${section}`}
                onClick={() =>
                  themeToggle
                    ? onThemeChange((current) => (current === "dark" ? "light" : "dark"))
                    : onNavigate(tab, section)
                }
              >
                <Icon size={19} strokeWidth={1.9} aria-hidden="true" />
                <span>{label}</span>
                {themeToggle && (
                  <span className="workers-drawer-theme-state">
                    {theme === "dark" ? "On" : "Off"}
                  </span>
                )}
                {active && <span className="workers-drawer-active-mark" aria-hidden="true" />}
              </button>
            );
          })}
        </nav>
        <div className="workers-drawer-footer">
          <a
            className="workers-drawer-item"
            href={SUPPORT_HREF}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="link-workers-support"
            onClick={onClose}
          >
            <CircleHelp size={19} strokeWidth={1.9} aria-hidden="true" />
            <span>Help &amp; Support</span>
          </a>
        </div>
      </aside>
    </div>
  );
}
