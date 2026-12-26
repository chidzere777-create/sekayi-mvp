import { useEffect, useState } from "react";
import SekayiJobs from "../workers/SekayiJobs.jsx";
import { workersApi } from "../workers/workersApi.js";
import {
  getHomeHref,
  getWorkersAccountHref,
  getWorkersHref,
} from "../../appRouting.js";
import "./SekayiJobsApp.css";

export default function SekayiJobsApp() {
  const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");
  const [accountState, setAccountState] = useState({
    status: "loading",
    account: null,
  });
  const [locationsState, setLocationsState] = useState({
    status: "loading",
    locations: [],
  });
  const [accountAttempt, setAccountAttempt] = useState(0);
  const [locationsAttempt, setLocationsAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setAccountState({ status: "loading", account: null });

    workersApi
      .getAccountMe()
      .then((result) => {
        if (active) {
          if (result?.account === null) {
            setAccountState({ status: "anonymous", account: null });
          } else if (result?.account && typeof result.account === "object") {
            setAccountState({ status: "authenticated", account: result.account });
          } else {
            setAccountState({ status: "error", account: null });
          }
        }
      })
      .catch((error) => {
        if (!active) return;
        setAccountState({
          status: error?.status === 401 ? "expired" : "error",
          account: null,
        });
      });

    return () => {
      active = false;
    };
  }, [accountAttempt]);

  useEffect(() => {
    let active = true;
    setLocationsState({ status: "loading", locations: [] });

    workersApi
      .listLocations()
      .then((result) => {
        if (active) {
          setLocationsState(Array.isArray(result)
            ? { status: "ready", locations: result }
            : { status: "error", locations: [] });
        }
      })
      .catch(() => {
        if (active) setLocationsState({ status: "error", locations: [] });
      });

    return () => {
      active = false;
    };
  }, [locationsAttempt]);

  return (
    <div className="sekayi-jobs-app" data-testid="sekayi-jobs-app">
      <header className="sekayi-jobs-app-header">
        <a className="sekayi-jobs-app-brand" href={getHomeHref(basePath)}>
          SEKAYI <span>JOBS</span>
        </a>
        <nav aria-label="Sekayi navigation">
          <a href={getWorkersHref(basePath)}>Workers</a>
          <a href={getWorkersAccountHref(basePath)}>Account</a>
          <a href={getHomeHref(basePath)}>Home</a>
        </nav>
      </header>
      <main className="sekayi-jobs-app-main">
        <SekayiJobs
          account={accountState.account}
          accountStatus={accountState.status}
          onRetryAccount={() => setAccountAttempt((attempt) => attempt + 1)}
          locations={locationsState.locations}
          locationsStatus={locationsState.status}
          onRetryLocations={() => setLocationsAttempt((attempt) => attempt + 1)}
          accountHref={getWorkersAccountHref(basePath)}
          workersHref={getWorkersHref(basePath)}
        />
      </main>
    </div>
  );
}
