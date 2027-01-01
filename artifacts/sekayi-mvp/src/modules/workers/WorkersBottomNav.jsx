import { BriefcaseBusiness, House, UserRound, UsersRound } from "lucide-react";
import ServiceSwitcher from "../../components/ServiceSwitcher.jsx";

const destinations = [
  { id: "home", label: "Home", icon: House },
  { id: "workers", label: "Workers", icon: UsersRound },
  { id: "jobs", label: "Jobs", icon: BriefcaseBusiness },
  { id: "account", label: "Account", icon: UserRound },
];

export default function WorkersBottomNav({ activeDestination, onNavigate }) {
  return (
    <nav className="workers-bottom-nav" aria-label="SekayiWorkers customer navigation">
      {destinations.map(({ id, label, icon: Icon }) => {
        const active = activeDestination === id;
        return (
          <button
            key={id}
            type="button"
            className={`workers-bottom-nav-item${active ? " is-active" : ""}`}
            aria-current={active ? "page" : undefined}
            aria-label={label}
            data-testid={`bottom-nav-${id}`}
            onClick={() => onNavigate(id)}
          >
            <Icon size={20} strokeWidth={active ? 2.2 : 1.8} aria-hidden="true" />
            <span>{label}</span>
          </button>
        );
      })}
      <ServiceSwitcher
        active={activeDestination === "jobs" ? "jobs" : "workers"}
        variant="nav"
        className="sekayi-service-switcher--workers-nav"
      />
    </nav>
  );
}
