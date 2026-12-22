BEGIN;

CREATE TABLE jobs_employer_profiles (
  id serial PRIMARY KEY, public_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  account_id integer NOT NULL UNIQUE REFERENCES sekayi_accounts(id) ON DELETE CASCADE,
  employer_type text NOT NULL CHECK (employer_type IN ('company','individual')),
  display_name text NOT NULL, description text, contact_email text, contact_phone text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE jobs_candidate_profiles (
  id serial PRIMARY KEY, public_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  account_id integer NOT NULL UNIQUE REFERENCES sekayi_accounts(id) ON DELETE CASCADE,
  display_name text NOT NULL, summary text, skills jsonb NOT NULL DEFAULT '[]'::jsonb,
  experience text, education text, private_email text, private_phone text,
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility = 'private'),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE jobs_categories (
  id serial PRIMARY KEY, slug text NOT NULL UNIQUE, name text NOT NULL, active boolean NOT NULL DEFAULT true
);
CREATE TABLE jobs_vacancies (
  id serial PRIMARY KEY, public_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  employer_id integer NOT NULL REFERENCES jobs_employer_profiles(id) ON DELETE RESTRICT,
  category_id integer REFERENCES jobs_categories(id) ON DELETE SET NULL,
  title text NOT NULL, description text NOT NULL, location text,
  employment_type text NOT NULL CHECK (employment_type IN ('full_time','part_time','contract','temporary','internship')),
  workplace_type text NOT NULL CHECK (workplace_type IN ('onsite','hybrid','remote')),
  salary_type text NOT NULL DEFAULT 'not_disclosed', salary_min numeric(12,2), salary_max numeric(12,2),
  currency text NOT NULL DEFAULT 'USD',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending_review','published','rejected','paused','closed')),
  submitted_at timestamptz, published_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(), CHECK (salary_min IS NULL OR salary_max IS NULL OR salary_min <= salary_max)
);
CREATE INDEX jobs_vacancies_public_idx ON jobs_vacancies(status,published_at);
CREATE INDEX jobs_vacancies_employer_idx ON jobs_vacancies(employer_id,updated_at);
CREATE TABLE jobs_applications (
  id serial PRIMARY KEY, public_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  vacancy_id integer NOT NULL REFERENCES jobs_vacancies(id) ON DELETE RESTRICT,
  candidate_id integer NOT NULL REFERENCES jobs_candidate_profiles(id) ON DELETE RESTRICT,
  cover_note text, status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','under_review','shortlisted','interview','offered','hired','rejected','withdrawn')),
  contact_shared boolean NOT NULL DEFAULT false, contact_shared_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(vacancy_id,candidate_id),
  CHECK ((contact_shared = false AND contact_shared_at IS NULL) OR (contact_shared = true AND contact_shared_at IS NOT NULL))
);
CREATE INDEX jobs_applications_vacancy_idx ON jobs_applications(vacancy_id,created_at);
CREATE TABLE jobs_application_status_history (
  id serial PRIMARY KEY, application_id integer NOT NULL REFERENCES jobs_applications(id) ON DELETE CASCADE,
  from_status text, to_status text NOT NULL,
  actor_account_id integer REFERENCES sekayi_accounts(id) ON DELETE SET NULL,
  note text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX jobs_application_history_idx ON jobs_application_status_history(application_id,created_at);
CREATE TABLE jobs_vacancy_moderation_events (
  id serial PRIMARY KEY, vacancy_id integer NOT NULL REFERENCES jobs_vacancies(id) ON DELETE CASCADE,
  decision text NOT NULL, reason text, moderator_ref text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX jobs_moderation_vacancy_idx ON jobs_vacancy_moderation_events(vacancy_id,created_at);
CREATE TABLE jobs_notifications (
  id serial PRIMARY KEY, account_id integer NOT NULL REFERENCES sekayi_accounts(id) ON DELETE CASCADE,
  kind text NOT NULL, subject_id uuid, message text NOT NULL, read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX jobs_notifications_account_idx ON jobs_notifications(account_id,created_at);
CREATE TABLE jobs_audit_events (
  id serial PRIMARY KEY, actor_account_id integer REFERENCES sekayi_accounts(id) ON DELETE SET NULL,
  actor_type text NOT NULL, action text NOT NULL, subject_type text NOT NULL, subject_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX jobs_audit_subject_idx ON jobs_audit_events(subject_type,subject_id,created_at);

COMMIT;
