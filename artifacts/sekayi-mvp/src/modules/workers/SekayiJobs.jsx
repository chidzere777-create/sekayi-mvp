import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  BriefcaseBusiness,
  Building2,
  CalendarDays,
  ClipboardCheck,
  FileText,
  MapPin,
  Search,
  UsersRound,
} from "lucide-react";

const normalize = (value) =>
  String(value ?? "")
    .trim()
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

const JOBS_API = `${(import.meta.env.BASE_URL || "/").replace(/\/$/, "")}/api/jobs`;
async function jobsRequest(path, options = {}) {
  const response = await fetch(`${JOBS_API}${path}`, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  const body = response.status === 204 ? null : await response.json();
  if (!response.ok) throw new Error(body?.error || `Request failed (${response.status})`);
  return body;
}

function vacancyType(vacancy) {
  return vacancy.employmentType || vacancy.type || "";
}

export function filterJobVacancies(vacancies, { searchQuery, location, employmentType }) {
  const query = String(searchQuery || "").trim().toLocaleLowerCase();
  const selectedLocation = normalize(location);

  return vacancies.filter((vacancy) => {
    const skills = Array.isArray(vacancy.requiredSkills)
      ? vacancy.requiredSkills
      : Array.isArray(vacancy.skills)
        ? vacancy.skills
        : [];
    const searchable = [
      vacancy.title,
      vacancy.employerName,
      vacancy.employer,
      vacancy.location,
      vacancy.locationName,
      vacancy.category,
      vacancy.description,
      vacancy.summary,
      vacancyType(vacancy),
      ...skills,
    ]
      .filter(Boolean)
      .join(" ")
      .toLocaleLowerCase();
    const vacancyLocation = normalize(vacancy.location || vacancy.locationName);
    const type = normalize(vacancyType(vacancy));
    const typeMatches =
      employmentType === "all" ||
      type === employmentType ||
      (employmentType === "contract" && type.startsWith("contract"));

    return (
      (!query || searchable.includes(query)) &&
      (!selectedLocation || vacancyLocation.includes(selectedLocation)) &&
      typeMatches
    );
  });
}

function EmptyState({ title, children, testId }) {
  return (
    <div className="workers-empty-state" role="status" data-testid={testId}>
      <span className="workers-empty-icon">
        <BriefcaseBusiness size={25} aria-hidden="true" />
      </span>
      <div>
        <h3>{title}</h3>
        <p>{children}</p>
      </div>
    </div>
  );
}

function VacancyCard({ vacancy, onOpen }) {
  const employer = vacancy.employerName || vacancy.employer || "Employer";
  const location = vacancy.location || vacancy.locationName || "Location not supplied";
  const type = vacancyType(vacancy) || "Work type not supplied";

  return (
    <article className="workers-jobs-vacancy-card">
      <div className="workers-jobs-vacancy-icon" aria-hidden="true">
        <BriefcaseBusiness size={20} />
      </div>
      <div className="workers-jobs-vacancy-copy">
        <p className="workers-section-kicker">
          {[vacancy.category, type].filter(Boolean).join(" · ")}
        </p>
        <h3>{vacancy.title || "Untitled vacancy"}</h3>
        <p className="workers-jobs-vacancy-employer">{employer}</p>
        <p className="workers-jobs-vacancy-meta">
          <span><MapPin size={14} aria-hidden="true" />{location}</span>
          {vacancy.closingDate && (
            <span><CalendarDays size={14} aria-hidden="true" />Closes {vacancy.closingDate}</span>
          )}
        </p>
      </div>
      <button
        type="button"
        className="workers-profile-link"
        aria-label={`View ${vacancy.title || "vacancy"} at ${employer}`}
        data-testid={`button-view-vacancy-${vacancy.id}`}
        onClick={() => onOpen(vacancy)}
      >
        View details
      </button>
    </article>
  );
}

function VacancyDetails({ vacancy, onBack }) {
  if (!vacancy) {
    return (
      <div className="workers-dashboard-stack" role="tabpanel" id="panel-jobs-details" data-testid="panel-jobs-details">
        <div className="workers-subpanel">
          <div className="workers-section-heading">
            <div>
              <p className="workers-section-kicker">Vacancy details</p>
              <h2>No vacancy selected</h2>
            </div>
          </div>
          <p className="workers-directory-description">
            Choose a published vacancy from the public listings to see its details.
            Applications are not available until Sekayi Jobs supports submissions.
          </p>
          <button type="button" className="workers-profile-link" onClick={onBack}>
            <ArrowLeft size={15} aria-hidden="true" /> Browse vacancies
          </button>
        </div>
      </div>
    );
  }

  const employer = vacancy.employerName || vacancy.employer || "Employer details not supplied";
  const location = vacancy.location || vacancy.locationName || "Location not supplied";
  const type = vacancyType(vacancy) || "Work type not supplied";
  const skills = Array.isArray(vacancy.requiredSkills)
    ? vacancy.requiredSkills
    : Array.isArray(vacancy.skills)
      ? vacancy.skills
      : [];

  return (
    <div className="workers-dashboard-stack" role="tabpanel" id="panel-jobs-details" data-testid="panel-jobs-details">
      <button type="button" className="workers-reset-button" onClick={onBack}>
        <ArrowLeft size={15} aria-hidden="true" /> Back to vacancies
      </button>
      <article className="workers-subpanel workers-jobs-detail">
        <p className="workers-section-kicker">Vacancy details</p>
        <h2>{vacancy.title || "Untitled vacancy"}</h2>
        <p className="workers-jobs-detail-employer">{employer}</p>
        <div className="workers-jobs-detail-facts">
          <span><MapPin size={15} aria-hidden="true" />{location}</span>
          <span><BriefcaseBusiness size={15} aria-hidden="true" />{type}</span>
          {vacancy.closingDate && (
            <span><CalendarDays size={15} aria-hidden="true" />Closes {vacancy.closingDate}</span>
          )}
        </div>
        <section className="workers-jobs-detail-section">
          <h3>About this role</h3>
          <p>{vacancy.description || vacancy.summary || "No role description was supplied."}</p>
        </section>
        {skills.length > 0 && (
          <section className="workers-jobs-detail-section">
            <h3>Skills and requirements</h3>
            <ul>{skills.map((skill) => <li key={skill}>{skill}</li>)}</ul>
          </section>
        )}
      </article>
      <section className="workers-subpanel workers-jobs-application" aria-labelledby="jobs-application-title">
        <div className="workers-section-heading">
          <div>
            <p className="workers-section-kicker">Job seeker</p>
            <h3 id="jobs-application-title">Apply for this vacancy</h3>
          </div>
          <span className="workers-status-pill">Not open yet</span>
        </div>
        <p className="workers-directory-description">
          Application submission is not connected yet. This form is a preview only;
          no personal information is collected or sent.
        </p>
        <fieldset className="workers-jobs-application-fields" disabled>
          <label className="workers-form-field">
            <span>Your name</span>
            <input type="text" placeholder="Available when applications open" />
          </label>
          <label className="workers-form-field">
            <span>Short note</span>
            <textarea rows={3} placeholder="Introduce your experience for this role" />
          </label>
          <button type="button" className="workers-search-button" disabled>
            Submit application
          </button>
        </fieldset>
      </section>
    </div>
  );
}

function EmployerDashboard({ onBrowseVacancies }) {
  return (
    <div className="workers-dashboard-stack" role="tabpanel" id="panel-jobs-employer" data-testid="panel-jobs-employer">
      <section className="workers-subpanel workers-jobs-employer">
        <div className="workers-section-heading">
          <div>
            <p className="workers-section-kicker">Employer workspace</p>
            <h2>Hiring tools are not open yet</h2>
          </div>
          <span className="workers-status-pill">Pilot phase</span>
        </div>
        <p className="workers-directory-description">
          Vacancy publishing and candidate management will become available after
          the employer workflow is approved and connected. No employer profile,
          vacancy, or applicant is created by visiting this screen.
        </p>
      </section>
      <div className="workers-jobs-grid">
        <section className="workers-subpanel">
          <div className="workers-record-header">
            <h3>Your vacancies</h3>
            <ClipboardCheck size={18} aria-hidden="true" />
          </div>
          <p className="workers-directory-description">
            Posting, editing, and closing vacancies are not available yet.
          </p>
          <button type="button" className="workers-reset-button" disabled>
            Post a vacancy
          </button>
        </section>
        <section className="workers-subpanel">
          <div className="workers-record-header">
            <h3>Applications</h3>
            <UsersRound size={18} aria-hidden="true" />
          </div>
          <p className="workers-directory-description">
            Candidate applications and status updates are not available yet.
          </p>
        </section>
      </div>
      <button type="button" className="workers-profile-link" onClick={onBrowseVacancies}>
        <BriefcaseBusiness size={15} aria-hidden="true" /> Browse public vacancies
      </button>
    </div>
  );
}

export default function SekayiJobs({
  locations = [],
  onBrowseServices,
  vacancies = null,
  loading = false,
  error = "",
  onRetry,
}) {
  const [section, setSection] = useState("vacancies");
  const [liveVacancies, setLiveVacancies] = useState(null);
  const [liveLoading, setLiveLoading] = useState(true);
  const [liveError, setLiveError] = useState("");
  const refreshVacancies = async () => {
    setLiveLoading(true);
    setLiveError("");
    try { setLiveVacancies(await jobsRequest("/vacancies")); }
    catch (err) { setLiveError(err.message || "Unable to load vacancies."); }
    finally { setLiveLoading(false); }
  };
  useEffect(() => { refreshVacancies(); }, []);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedLocation, setSelectedLocation] = useState("Harare");
  const [employmentType, setEmploymentType] = useState("all");
  const [selectedVacancyId, setSelectedVacancyId] = useState(null);
  const cityOptions = locations.filter((loc) => loc.locationType === "city");
  const hasVacancySource = Array.isArray(vacancies) || Array.isArray(liveVacancies);
  const publishedVacancies = Array.isArray(vacancies) ? vacancies : (liveVacancies || []);
  loading = loading || (vacancies === null && liveLoading);
  error = error || (vacancies === null && liveError);
  onRetry = onRetry || refreshVacancies;
  const visibleVacancies = useMemo(
    () =>
      filterJobVacancies(publishedVacancies, {
        searchQuery,
        location: selectedLocation,
        employmentType,
      }),
    [publishedVacancies, searchQuery, selectedLocation, employmentType],
  );
  const selectedVacancy = publishedVacancies.find(
    (vacancy) => String(vacancy.id) === String(selectedVacancyId),
  );

  function resetFilters() {
    setSearchQuery("");
    setSelectedLocation("");
    setEmploymentType("all");
  }

  function showVacancy(vacancy) {
    setSelectedVacancyId(vacancy.id);
    setSection("details");
  }

  return (
    <section
      className="workers-section workers-jobs-module"
      aria-labelledby="workers-jobs-title"
      data-testid="section-sekayi-jobs"
    >
      <div className="workers-jobs-hero">
        <div className="workers-service-hero-copy">
          <p className="workers-eyebrow">Sekayi Jobs</p>
          <h1 id="workers-jobs-title">Local jobs and vacancies in Zimbabwe</h1>
          <p className="workers-positioning">Work • Skills • Opportunities</p>
          <p className="workers-intro">
            Find real vacancies or create an employer profile. Candidate details stay private unless you consent to share them with an application.
          </p>
        </div>

        <div className="workers-jobs-subnav" role="tablist" aria-label="Sekayi Jobs sections">
          <button
            type="button"
            role="tab"
            aria-selected={section === "vacancies"}
            aria-controls="panel-jobs-vacancies"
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
            aria-controls="panel-jobs-details"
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
            aria-controls="panel-jobs-employer"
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
        <div className="workers-dashboard-stack" role="tabpanel" id="panel-jobs-vacancies" data-testid="panel-jobs-vacancies">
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

          {loading ? (
            <p className="workers-subpanel" role="status" data-testid="status-jobs-loading">
              Loading public vacancies…
            </p>
          ) : error ? (
            <div className="workers-subpanel" role="alert" data-testid="status-jobs-error">
              <p>{error}</p>
              {onRetry && (
                <button type="button" className="workers-reset-button" onClick={onRetry}>
                  Try again
                </button>
              )}
            </div>
          ) : !hasVacancySource ? (
            <EmptyState title="Job listings are not connected yet" testId="status-jobs-unavailable">
              Sekayi Jobs does not have a live vacancy source yet. Published roles
              will appear here when one is available.
            </EmptyState>
          ) : publishedVacancies.length === 0 ? (
            <EmptyState title="No live vacancies posted yet" testId="status-jobs-empty">
              No published employer vacancies are available right now. Sekayi Jobs
              shows real listings only; it does not invent employers, salaries, or
              openings.
            </EmptyState>
          ) : visibleVacancies.length === 0 ? (
            <div className="workers-dashboard-stack">
              <EmptyState title="No vacancies match these filters" testId="status-jobs-no-results">
                Try changing the search, location, or work type.
              </EmptyState>
              <button type="button" className="workers-reset-button" onClick={resetFilters}>
                Clear filters
              </button>
            </div>
          ) : (
            <div className="workers-jobs-results" data-testid="list-jobs-results">
              <div className="workers-jobs-results-heading">
                <p className="workers-section-kicker" aria-live="polite">
                  {visibleVacancies.length} {visibleVacancies.length === 1 ? "vacancy" : "vacancies"}
                  {selectedLocation ? ` · ${selectedLocation}` : ""}
                </p>
                <button type="button" className="workers-reset-button" onClick={resetFilters}>
                  Clear filters
                </button>
              </div>
              <div className="workers-jobs-list">
                {visibleVacancies.map((vacancy) => (
                  <VacancyCard
                    key={vacancy.id}
                    vacancy={vacancy}
                    onOpen={showVacancy}
                  />
                ))}
              </div>
            </div>
          )}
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
      )}

      {section === "details" && (
        <VacancyDetails
          vacancy={selectedVacancy}
          onBack={() => setSection("vacancies")}
        />
      )}

      {section === "employer" && (
        <EmployerDashboard onBrowseVacancies={() => setSection("vacancies")} />
      )}
    </section>
  );
}
