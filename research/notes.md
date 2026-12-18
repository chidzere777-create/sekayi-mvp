# Research Notes: Sekayi Phone-and-Email OTP Design

**Status:** researching
**Depth:** Standard

## Plan

- **Question:** What verified phone-and-email passwordless architecture is suitable for Zimbabwe launch without changing current Sekayi accounts?
- **Scope:** OTP providers, Zimbabwe SMS and email delivery, costs, verification and recovery controls, rollout and legacy-account transition. No implementation.
- **Audience:** Sekayi product owner and engineering team.
- **Deliverable:** Detailed design report with sourced provider and cost comparisons.

## Focus Areas

| # | Area | Status | Sources |
|---|---|---|---|
| 1 | Zimbabwe SMS providers and pricing | pending | -- |
| 2 | Email OTP delivery options and costs | pending | -- |
| 3 | OTP security, SIM-swap and account recovery controls | pending | -- |
| 4 | Zimbabwe privacy and telecom considerations | pending | -- |
| 5 | Architecture, verification workflow and legacy migration | pending | -- |

## Coverage Checklist

- [ ] Compare SMS providers that can deliver OTP to Zimbabwean numbers and identify public pricing limits.
- [ ] Compare email providers, current pricing, and deliverability considerations.
- [ ] Define phone-primary and email-alternative sign-in with independent channel verification.
- [ ] Define SIM-swap, compromised-email, lost-device, recovery, and contact-change safeguards.
- [ ] Describe non-disruptive transition for existing passwordless Sekayi accounts.
- [ ] Identify Zimbabwe privacy, data residency, and telecom issues requiring legal/vendor confirmation.
- [ ] Estimate costs for launch-scale message volumes with assumptions.

## Findings Log

_[@key] markers reference sources in research/sources.json; they become numbered citations in the final report._

### Zimbabwe SMS providers and pricing

[Research pending]

### Email OTP delivery options and costs

[Research pending]

### OTP security, SIM-swap and recovery

[Research pending]

### Zimbabwe privacy and telecom considerations

[Research pending]

### Architecture, verification workflow and legacy migration

[Research pending]

## Conflicts & Open Questions

- Provider availability, Zimbabwe routes, sender ID support, and negotiated bulk rates may differ from public web pricing.
- Current 2026 exchange rates and local tax or regulatory costs require confirmation before a budget is approved.

## Gaps

- Verify Zimbabwe-specific message routes with providers using a test campaign before any future implementation.
- Public sources cannot confirm enterprise-negotiated delivery rates or local carrier acceptance guarantees.
