import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

const schemaPath = new URL("../src/schema/jobs.ts", import.meta.url);
const migrationPath = new URL(
  "../migrations/20261222_sekayijobs_foundation.sql",
  import.meta.url,
);

describe("SekayiJobs Drizzle names match immutable SQL constraints", () => {
  it("keeps all nine SQL-generated catalog names in the schema declarations", async () => {
    const schema = await readFile(schemaPath, "utf8");
    const migration = await readFile(migrationPath, "utf8");
    const definitions = [
      {
        name: "jobs_employer_profiles_employer_type_check",
        schema: 'check("jobs_employer_profiles_employer_type_check", sql`${t.employerType} IN (\'company\',\'individual\')`)',
        sql: "employer_type text NOT NULL CHECK (employer_type IN ('company','individual'))",
      },
      {
        name: "jobs_candidate_profiles_visibility_check",
        schema: 'check("jobs_candidate_profiles_visibility_check", sql`${t.visibility} = \'private\'`)',
        sql: "visibility text NOT NULL DEFAULT 'private' CHECK (visibility = 'private')",
      },
      {
        name: "jobs_vacancies_employment_type_check",
        schema: 'check("jobs_vacancies_employment_type_check", sql`${t.employmentType} IN (\'full_time\',\'part_time\',\'contract\',\'temporary\',\'internship\')`)',
        sql: "employment_type text NOT NULL CHECK (employment_type IN ('full_time','part_time','contract','temporary','internship'))",
      },
      {
        name: "jobs_vacancies_workplace_type_check",
        schema: 'check("jobs_vacancies_workplace_type_check", sql`${t.workplaceType} IN (\'onsite\',\'hybrid\',\'remote\')`)',
        sql: "workplace_type text NOT NULL CHECK (workplace_type IN ('onsite','hybrid','remote'))",
      },
      {
        name: "jobs_vacancies_status_check",
        schema: 'check("jobs_vacancies_status_check", sql`${t.status} IN (\'draft\',\'pending_review\',\'published\',\'rejected\',\'paused\',\'closed\')`)',
        sql: "status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending_review','published','rejected','paused','closed'))",
      },
      {
        name: "jobs_vacancies_check",
        schema: 'check("jobs_vacancies_check", sql`${t.salaryMin} IS NULL OR ${t.salaryMax} IS NULL OR ${t.salaryMin} <= ${t.salaryMax}`)',
        sql: "CHECK (salary_min IS NULL OR salary_max IS NULL OR salary_min <= salary_max)",
      },
      {
        name: "jobs_applications_status_check",
        schema: 'check("jobs_applications_status_check", sql`${t.status} IN (\'submitted\',\'under_review\',\'shortlisted\',\'interview\',\'offered\',\'hired\',\'rejected\',\'withdrawn\')`)',
        sql: "status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','under_review','shortlisted','interview','offered','hired','rejected','withdrawn'))",
      },
      {
        name: "jobs_applications_check",
        schema: 'check("jobs_applications_check", sql`(${t.contactShared} = false AND ${t.contactSharedAt} IS NULL) OR (${t.contactShared} = true AND ${t.contactSharedAt} IS NOT NULL)`)',
        sql: "CHECK ((contact_shared = false AND contact_shared_at IS NULL) OR (contact_shared = true AND contact_shared_at IS NOT NULL))",
      },
      {
        name: "jobs_applications_vacancy_id_candidate_id_key",
        schema: 'unique("jobs_applications_vacancy_id_candidate_id_key").on(t.vacancyId, t.candidateId)',
        sql: "UNIQUE(vacancy_id,candidate_id)",
      },
    ];

    for (const definition of definitions) {
      expect(schema, definition.name).toContain(definition.schema);
      expect(migration, definition.name).toContain(definition.sql);
    }
    expect(definitions.map(({ name }) => name)).toHaveLength(9);
  });
});
