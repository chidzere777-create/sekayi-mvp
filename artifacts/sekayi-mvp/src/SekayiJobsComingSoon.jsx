import ServiceSwitcher from "./components/ServiceSwitcher.jsx";
import "./SekayiJobsComingSoon.css";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

export default function SekayiJobsComingSoon({ embedded = false }) {
  const Container = embedded ? "section" : "main";

  return (
    <Container
      className={`sekayi-jobs-coming-soon${embedded ? " is-embedded" : ""}`}
      data-testid="sekayi-jobs-coming-soon"
    >
      {!embedded && <ServiceSwitcher active="jobs" />}
      <section className="sekayi-jobs-coming-soon-card" aria-labelledby="jobs-coming-soon-title">
        <span className="sekayi-jobs-coming-soon-mark" aria-hidden="true">
          <img src={`${import.meta.env.BASE_URL}sekayi-jobs-card.png`} alt="" />
        </span>
        <p className="sekayi-jobs-coming-soon-kicker">SEKAYI / EMPLOYMENT</p>
        <h1 id="jobs-coming-soon-title">SekayiJobs</h1>
        <p className="sekayi-jobs-coming-soon-status">Coming soon</p>
        <p className="sekayi-jobs-coming-soon-copy">
          We’re preparing SekayiJobs. Please check back soon.
        </p>
        {!embedded && (
          <a className="sekayi-jobs-coming-soon-home" href={`${basePath}/`}>
            Back to Sekayi home
          </a>
        )}
      </section>
    </Container>
  );
}
