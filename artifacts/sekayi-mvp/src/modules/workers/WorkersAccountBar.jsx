import { BriefcaseBusiness, ClipboardList, Compass, Bell, Building2 } from "lucide-react";

export default function WorkersAccountBar({
  activeTab,
  onTabChange,
  account,
  unreadCount = 0,
  transactionsEnabled = false,
}) {
  return (
    <nav className="workers-workspace-nav" aria-label="SekayiWorkers workspace">
      <div className="workers-tab-list" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "discover"}
          data-testid="tab-workers-discover"
          className={`workers-tab-button${activeTab === "discover" ? " is-active" : ""}`}
          onClick={() => onTabChange("discover")}
        >
          <Compass size={16} aria-hidden="true" />
          Discover
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "jobs"}
          data-testid="tab-workers-jobs"
          className={`workers-tab-button${activeTab === "jobs" ? " is-active" : ""}`}
          onClick={() => onTabChange("jobs")}
        >
          <Building2 size={16} aria-hidden="true" />
          Sekayi Jobs
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "customer"}
          data-testid="tab-workers-customer"
          className={`workers-tab-button${activeTab === "customer" ? " is-active" : ""}`}
          onClick={() => onTabChange("customer")}
        >
          <ClipboardList size={16} aria-hidden="true" />
          {transactionsEnabled ? "My Requests & Account" : "Account"}
          {unreadCount > 0 && (
            <span className="workers-badge-pill" aria-label={`${unreadCount} unread notifications`}>
              <Bell size={11} aria-hidden="true" /> {unreadCount}
            </span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "provider"}
          data-testid="tab-workers-provider"
          className={`workers-tab-button${activeTab === "provider" ? " is-active" : ""}`}
          onClick={() => onTabChange("provider")}
        >
          <BriefcaseBusiness size={16} aria-hidden="true" />
          Provider Studio
        </button>
      </div>
      <div className="workers-account-chip" data-testid="status-workers-account">
        {account ? (
          <span>Sekayi account active</span>
        ) : (
          <span>Guest browsing</span>
        )}
      </div>
    </nav>
  );
}
