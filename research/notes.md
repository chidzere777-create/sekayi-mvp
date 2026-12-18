# Research Notes: Sekayi Phone-and-Email OTP Design

**Status:** complete
**Depth:** Standard

## Plan

- **Question:** What verified phone-and-email passwordless architecture is suitable for Zimbabwe launch without changing current Sekayi accounts?
- **Scope:** OTP providers, Zimbabwe SMS and email delivery, costs, verification and recovery controls, rollout and legacy-account transition. No implementation.
- **Audience:** Sekayi product owner and engineering team.
- **Deliverable:** Detailed design report with sourced provider and cost comparisons (research/sekayi-phone-email-otp-design.md).

## Focus Areas

| # | Area | Status | Sources |
|---|---|---|---|
| 1 | Zimbabwe SMS providers and pricing | done | 8 |
| 2 | Email OTP delivery options and costs | done | 5 |
| 3 | OTP security, SIM-swap and account recovery controls | done | 2 |
| 4 | Zimbabwe privacy and telecom considerations | done | 3 |
| 5 | Architecture, verification workflow and legacy migration | done | synthesized |

## Coverage Checklist

- [x] Compare SMS providers that can deliver OTP to Zimbabwean numbers and identify public pricing limits.
- [x] Compare email providers, current pricing, and deliverability considerations.
- [x] Define phone-primary and email-alternative sign-in with independent channel verification.
- [x] Define SIM-swap, compromised-email, lost-device, recovery, and contact-change safeguards.
- [x] Describe non-disruptive transition for existing passwordless Sekayi accounts.
- [x] Identify Zimbabwe privacy, data residency, and telecom issues requiring legal/vendor confirmation.
- [x] Estimate costs for launch-scale message volumes with assumptions.

## Outcome

Final design report rendered with 18 cited sources at research/sekayi-phone-email-otp-design.md. Zero application code, authentication, database, or deployment changes were made.
