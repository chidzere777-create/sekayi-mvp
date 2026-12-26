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
  const [account, setAccount] = useState(null);
  const [locations, setLocations] = useState([]);

  useEffect(() => {
    let active = true;

    workersApi
      .getAccountMe()
      .then((result) => {
        if (active) setAccount(result?.account ?? null);
      })
      .catch(() => {
        if (active) setAccount(null);
      });

    workersApi
      .listLocations()
      .then((result) => {
        if (active && Array.isArray(result)) setLocations(result);
      })
      .catch(() => {
        if (active) setLocations([]);
      });

    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="sekayi-jobs-app" data-testid="sekayi-jobs-app">
      <header className="sekayi-jobs-app-header">
        <a className="sekayi-jobs-app-brand" href={getHomeHref(basePath)}>
          SEKAYI <span>JOBS</span>
        </a>
        <nav aria-label="Sekayi navigation">
          <a href={getWorkersHref(basePath)}>Workers</a>
          <a href={getHomeHref(basePath)}>Home</a>
        </nav>
      </header>
      <main className="sekayi-jobs-app-main">
        <SekayiJobs
          account={account}
          locations={locations}
          accountHref={getWorkersAccountHref(basePath)}
          workersHref={getWorkersHref(basePath)}
        />
      </main>
    </div>
  );
}
