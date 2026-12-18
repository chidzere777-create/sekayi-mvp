import { useState } from "react";
import {
  BriefcaseBusiness,
  Building2,
  ClipboardCheck,
  FileText,
  MapPin,
  Search,
  UsersRound,
} from "lucide-react";

export default function SekayiJobs({ locations = [], onBrowseServices }) {
  const [section, setSection] = useState("vacancies");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedLocation, setSelectedLocation] = useState("Harare");
  const [employmentType, setEmploymentType] = useState("all");

  const cityOptions = locations.filter((loc) => loc.locationType === "city");

  return (
    <section
      className="workers-section workers-jobs-module"
      aria-labelledby="workers-jobs-title"
      data-testid="section-sekayi-jobs"
    >
      <div className="workers-jobs-hero">
        <div className="workers-service-hero-copy">
          <p className="workers-eyebrow">SekayiWorkers · Sekayi Jobs</p>
          <h1 id="workers-jobs-title">Local jobs and vacancies in Zimbabwe</h1>
          <p className="workers-positioning">Work • Skills • Opportunities</p>
          <p className="workers-intro">
            Browse real employer vacancies, inspect role details, and apply
            directly inside SekayiWorkers. No fabricated job posts or employers
            are displayed.
          </p>
        </div>

        <div
          className="workers-jobs-subnav"
          role="tablist"
          aria-label="Sekayi Jobs sections"
        >
          <button
            type="button"
            role="tab"
            aria-selected={section === "vacancies"}
            data-testid="tab-jobs-vacancies"
            className={`workers-tab-button${section === "vacancies" ? " is-active" : ""}`}
            onClick={() => setSection("vacancies")}
          >
            <BriefcaseBusiness size={15} aria-hidden="true" />
            Public vacancies
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={section === "details"}
            data-testid="tab-jobs-details"
            className={`workers-tab-button${section === "details" ? " is-active" : ""}`}
            onClick={() => setSection("details")}
          >
            <FileText size={15} aria-hidden="true" />
            Vacancy details &amp; apply
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={section === "employer"}
            data-testid="tab-jobs-employer"
            className={`workers-tab-button${section === "employer" ? " is-active" : ""}`}
            onClick={() => setSection("employer")}
          >
            <Building2 size={15} aria-hidden="true" />
            Employer dashboard
          </button>
        </div>
      </div>

      {section === "vacancies" && (
        <div className="workers-dashboard-stack" data-testid="panel-jobs-vacancies">
          <div className="workers-subpanel workers-form-stack">
            <div className="workers-form-row">
              <label className="workers-form-field">
                <span>Search roles or employers</span>
                <span className="workers-location-control">
                  <Search size={17} aria-hidden="true" />
                  <input
                    type="search"
                    data-testid="input-jobs-search"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="Try electrician, driver, receptionist..."
                    autoComplete="off"
                  />
                </span>
              </label>
              <label className="workers-form-field">
                <span>Location</span>
                <span className="workers-location-control">
                  <MapPin size={17} aria-hidden="true" />
                  <select
                    data-testid="select-jobs-location"
                    value={selectedLocation}
                    onChange={(event) => setSelectedLocation(event.target.value)}
                  >
                    <option value="">Any location</option>
                    <option value="Harare">Harare, Zimbabwe</option>
                    {cityOptions
                      .filter((city) => city.name !== "Harare")
                      .map((city) => (
                        <option key={city.slug} value={city.name}>
                          {city.name}, Zimbabwe
                        </option>
                      ))}
                  </select>
                </span>
              </label>
              <label className="workers-form-field">
                <span>Work type</span>
                <select
                  data-testid="select-jobs-type"
                  value={employmentType}
                  onChange={(event) => setEmploymentType(event.target.value)}
                >
                  <option value="all">All work types</option>
                  <option value="full-time">Full-time</option>
                  <option value="part-time">Part-time</option>
                  <option value="contract">Contract / project</option>
                  <option value="apprenticeship">Apprenticeship</option>
                </select>
              </label>
            </div>
          </div>

          <div
            className="workers-empty-state"
            role="status"
            data-testid="status-jobs-empty"
          >
            <span className="workers-empty-icon">
              <BriefcaseBusiness size={25} aria-hidden="true" />
            </span>
            <div>
              <p className="workers-section-kicker">
                Public vacancies · {selectedLocation || "All locations"}
              </p>
              <h3>No live vacancies posted yet</h3>
              <p>
                There are currently 0 published job listings
                {searchQuery.trim() ? ` matching “${searchQuery.trim()}”` : ""}
                {selectedLocation ? ` in ${selectedLocation}` : ""}. Sekayi Jobs
                shows only real employer vacancies — no sample employers,
                salaries, or openings are invented.
              </p>
              <div className="workers-inline-actions" style={{ marginTop: 12 }}>
                <button
                  type="button"
                  className="workers-profile-link"
                  onClick={() => setSection("details")}
                >
                  Preview vacancy &amp; application layout
                </button>
                {onBrowseServices && (
                  <button
                    type="button"
                    className="workers-reset-button"
                    onClick={onBrowseServices}
                  >
                    Browse service providers
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {section === "details" && (
        <div className="workers-dashboard-stack" data-testid="panel-jobs-details">
          <div className="workers-subpanel">
            <div className="workers-section-heading">
              <div>
                <p className="workers-section-kicker">Vacancy detail &amp; application layout</p>
                <h3>How job details and applications work</h3>
              </div>
              <span className="workers-status-pill">No live vacancy selected</span>
            </div>
            <p className="workers-directory-description">
              When an employer publishes a real vacancy, visitors can inspect
              the full role summary, general location, work type, and closing
              date without creating an account, then submit an application
              directly.
            </p>
            <div className="workers-jobs-grid">
              <article className="workers-record-card">
                <h4>Vacancy information shown</h4>
                <ul className="workers-jobs-checklist">
                  <li>Role title, employer name, and general Zimbabwe location</li>
                  <li>Work type (full-time, part-time, contract, or apprenticeship)</li>
                  <li>Key responsibilities, required skills, and closing date</li>
                  <li>Honest verification status — never assumed without review</li>
                </ul>
              </article>
              <article className="workers-record-card">
                <h4>Job seeker application interface</h4>
                <p className="workers-record-meta">
                  Application submission activates once a live vacancy is open.
                </p>
                <div className="workers-form-stack" aria-disabled="true">
                  <label className="workers-form-field">
                    <span>Applicant name</span>
                    <input
                      type="text"
                      disabled
                      placeholder="Available when a live vacancy is selected"
                    />
                  </label>
                  <label className="workers-form-field">
                    <span>Short application note</span>
                    <textarea
                      rows={2}
                      disabled
                      placeholder="Introduce your experience relevant to the selected role"
                    />
                  </label>
                  <button
                    type="button"
                    className="workers-reset-button"
                    disabled
                  >
                    Submit application (no open vacancy)
                  </button>
                </div>
              </article>
            </div>
          </div>
        </div>
      )}

      {section === "employer" && (
        <div className="workers-dashboard-stack" data-testid="panel-jobs-employer">
          <div className="workers-subpanel">
            <div className="workers-section-heading">
              <div>
                <p className="workers-section-kicker">Employer workspace</p>
                <h3>Post vacancies &amp; manage applications</h3>
              </div>
              <span className="workers-status-pill">Pilot phase</span>
            </div>
            <p className="workers-directory-description">
              Employer vacancy posting and candidate application management live
              here inside SekayiWorkers. Live vacancy publishing will open after
              the initial guest-first service provider pilot is live.
            </p>
          </div>

          <div className="workers-jobs-grid">
            <div className="workers-subpanel">
              <div className="workers-record-header">
                <h3>Your posted vacancies (0)</h3>
                <ClipboardCheck size={18} aria-hidden="true" />
              </div>
              <p className="workers-directory-description">
                No employer vacancies have been created yet. Once employer
                posting is enabled, you will be able to draft, submit for
                review, pause, or close openings here.
              </p>
              <button type="button" className="workers-reset-button" disabled>
                Post a vacancy (opening after pilot)
              </button>
            </div>

            <div className="workers-subpanel">
              <div className="workers-record-header">
                <h3>Candidate applications (0)</h3>
                <UsersRound size={18} aria-hidden="true" />
              </div>
              <p className="workers-directory-description">
                Applications submitted to your published vacancies will appear
                here with status tracking (received, shortlisted, contacted, or
                closed). No placeholder candidates are shown.
              </p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
