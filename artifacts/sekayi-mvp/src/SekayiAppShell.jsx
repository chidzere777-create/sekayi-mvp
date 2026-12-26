import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { getHomeHref } from "./appRouting.js";
import { SekayiServiceSwitcher } from "./components/SekayiServiceNavigation.jsx";

const MarketApp = lazy(() => import("./App.jsx"));
const AdminAuthApp = lazy(() => import("./AdminAuthApp.jsx"));
const WorkersApp = lazy(() => import("./modules/workers/WorkersApp.jsx"));
const JobsApp = lazy(() => import("./modules/jobs/SekayiJobsApp.jsx"));
const HomeApp = lazy(() => import("./modules/home/SekayiHome.jsx"));
const RouteNotice = lazy(() => import("./modules/home/SekayiHome.jsx").then((module) => ({ default: module.SekayiRouteNotice })));

function UnavailableJobs({ basePath, retry, checking = false, unableToCheck = false }) {
  if (checking) {
    return <main className="sekayi-jobs-unavailable" role="status"><p>Checking SekayiJobs availability…</p></main>;
  }
  return (
    <main className="sekayi-jobs-unavailable" aria-labelledby="jobs-unavailable-title">
      <h1 id="jobs-unavailable-title">SekayiJobs is unavailable</h1>
      <p>{unableToCheck
        ? "We couldn't confirm that SekayiJobs is available. Please try again later."
        : "SekayiJobs is not available right now."}</p>
      {unableToCheck && <button type="button" onClick={retry}>Retry availability check</button>}
      <a href={getHomeHref(basePath)}>Sekayi home</a>
    </main>
  );
}

export default function SekayiAppShell({ activeSurface, basePath = "", navigate }) {
  const [featureState, setFeatureState] = useState("loading");
  const [jobsEnabled, setJobsEnabled] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const checkJobsFeature = useCallback(async (signal) => {
    const response = await fetch(`${basePath}/api/features`, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal,
    });
    if (!response.ok) throw new Error("Feature availability could not be checked.");
    const features = await response.json();
    if (typeof features?.jobsEnabled !== "boolean") {
      throw new Error("Feature availability response was incomplete.");
    }
    setJobsEnabled(features.jobsEnabled);
    setFeatureState("ready");
  }, [basePath]);

  useEffect(() => {
    const controller = new AbortController();
    setFeatureState("loading");
    checkJobsFeature(controller.signal).catch(() => {
      if (!controller.signal.aborted) {
        setJobsEnabled(false);
        setFeatureState("error");
      }
    });
    return () => controller.abort();
  }, [checkJobsFeature, retryKey]);

  const retry = () => setRetryKey((value) => value + 1);
  const showServiceNavigation = ["market", "workers", "jobs"].includes(activeSurface);

  let content;
  if (activeSurface === "admin-auth") {
    content = <Suspense fallback={<p className="admin-auth-loading">Loading administrator access…</p>}><AdminAuthApp /></Suspense>;
  } else if (activeSurface === "workers") {
    content = <Suspense fallback={<p className="workers-loading">Loading SekayiWorkers…</p>}><WorkersApp /></Suspense>;
  } else if (activeSurface === "jobs") {
    content = featureState === "loading"
      ? <UnavailableJobs basePath={basePath} checking />
      : featureState === "error"
        ? <UnavailableJobs basePath={basePath} retry={retry} unableToCheck />
        : jobsEnabled
          ? <Suspense fallback={<p className="sekayi-route-loading" role="status">Loading SekayiJobs…</p>}><JobsApp /></Suspense>
          : <UnavailableJobs basePath={basePath} />;
  } else if (activeSurface === "market") {
    content = <Suspense fallback={<p className="market-loading">Loading SekayiMarket…</p>}><MarketApp /></Suspense>;
  } else if (activeSurface === "home") {
    content = <Suspense fallback={<p className="sekayi-route-loading" role="status">Loading Sekayi…</p>}><HomeApp /></Suspense>;
  } else {
    content = <Suspense fallback={<p className="sekayi-route-loading" role="status">Loading page…</p>}><RouteNotice kind={activeSurface} basePath={basePath} /></Suspense>;
  }

  return (
    <>
      {content}
      {showServiceNavigation && (
        <SekayiServiceSwitcher
          activeSurface={activeSurface}
          basePath={basePath}
          jobsEnabled={featureState === "ready" && jobsEnabled}
          navigate={navigate}
        />
      )}
    </>
  );
}
