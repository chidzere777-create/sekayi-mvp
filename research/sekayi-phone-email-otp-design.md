# Sekayi Future Authentication Implementation Design: Verified Phone OTP & Verified Email OTP

**Research Date:** December 18, 2026
**Depth:** Standard
**Sources Consulted:** 18
**Implementation Status:** Design & specification only. No OTP code, SMS/email integration, login changes, database migrations, or deployments have been made. Stage 3D transaction workflows remain OFF by default.

---

## Executive Summary

This document specifies the future passwordless authentication architecture for Sekayi in Zimbabwe using **verified phone OTP as the primary sign-in channel** and **verified email OTP as an alternative sign-in and recovery channel**, while preserving existing passwordless Sekayi accounts and keeping SekayiMarket completely isolated from automatic account linking.

Two operational realities dominate the Zimbabwe launch economics and security posture. First, **Zimbabwe international SMS termination is expensive** — published pay-as-you-go rates range from roughly USD 0.10 to USD 0.33 per SMS segment depending on carrier and aggregator [[1]](https://www.twilio.com/en-us/sms/pricing/zw) [[2]](https://www.plivo.com/sms/pricing/zw) [[3]](https://www.budgetsms.net/sms-gateway-pricing/zw/zimbabwe/) [[4]](https://bird.com/pricing/sms/zw), whereas transactional email costs fractions of a cent (USD 0.00010 to USD 0.0018 per message) [[5]](https://aws.amazon.com/ses/pricing/) [[6]](https://resend.com/pricing) [[7]](https://postmarkapp.com/pricing). Consequently, SMS OTP abuse controls, strict resend throttling, and long-lived server-verified sessions are essential cost controls, not just security features.

Second, **security standards draw a sharp line between SMS and email**: NIST SP 800-63B-4 classifies SMS/PSTN OTP as a restricted authenticator due to SIM-swap and porting risks, and explicitly states that email SHALL NOT be used as an out-of-band authentication factor (allowing email only for recovery-code delivery or non-authentication notifications) [[8]](https://pages.nist.gov/800-63-4/sp800-63b/authenticators). Because Sekayi's product direction includes email OTP for accessibility and recovery in Zimbabwe, the design below compensates with **independent channel verification states, re-authentication + cooling-off delays on contact changes, cross-channel security alerts, single-use backup recovery codes, and strict session revocation** aligned with OWASP MFA guidance [[9]](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html). Finally, because phone numbers and email addresses are personal data under Zimbabwe's Cyber and Data Protection Act (Cap. 12:07) and S.I. 155 of 2024, routing OTP traffic through foreign SMS or email processors triggers POTRAZ cross-border transfer notification, DPIA, and processor-agreement obligations that should be confirmed with Zimbabwean counsel prior to go-live [[10]](https://www.potraz.gov.zw/wp-content/uploads/2025/02/Cyber-and-Data-Protection-Act-Chapter-1207.pdf) [[11]](https://www.potraz.gov.zw/wp-content/uploads/2025/02/sI-155-of-2024-Cyber-and-Data-Protection-Normal_250217_145108.pdf) [[12]](https://www.potraz.gov.zw/wp-content/uploads/2026/03/Guideline-on-cross-border-transfer-final.pdf).

---

## Background & Approved Architectural Constraints

SekayiWorkers currently operates on a non-Clerk, server-verified account foundation (sekayi_accounts, sekayi_account_roles, sekayi_account_sessions, sekayi_account_recovery_codes) with HttpOnly/SameSite=Lax cookies and single-use SHA-256 recovery codes. This future design extends that foundation without replacing it or touching SekayiMarket:

1. **Phone OTP is primary** for Zimbabwe launch; **email OTP** is supported as an alternative sign-in and recovery channel.
2. Users are encouraged to verify **both channels**, but users without an email address can register and operate with a verified phone number alone.
3. Phone and email carry **independent verification statuses** and timestamps.
4. Recovery and contact-change flows include explicit safeguards against SIM swaps, compromised inboxes, and unauthorized takeovers.
5. **Existing passwordless accounts remain unaffected** until an explicitly approved opt-in transition flow is built.
6. **Zero automatic Market linking:** sekayi_identity_links stays inactive; matching phone numbers or emails in Market sellers/buyers tables are never auto-linked.

---

## Key Findings

### Finding 1: Zimbabwe SMS Delivery Providers, Routing & Pricing

Delivering reliable OTP SMS across Zimbabwe's three mobile network operators — **Econet, NetOne, and Telecel** — requires careful vendor evaluation because rates vary more than 3x across networks and aggregators, and **alphanumeric sender ID preregistration is mandatory** [[13]](https://www.twilio.com/en-us/guidelines/zw/sms) [[3]](https://www.budgetsms.net/sms-gateway-pricing/zw/zimbabwe/) [[14]](https://smsala.com/country/zw). Twilio notes that generic alphanumeric sender IDs are strictly prohibited, Telecel Zimbabwe does not support numeric sender IDs, two-way SMS is unsupported, and sender ID/content registration is required (with Twilio noting it does not currently perform Zimbabwe sender ID registration itself) [[13]](https://www.twilio.com/en-us/guidelines/zw/sms). BudgetSMS reports a 2 to 5+ week lead time for Zimbabwe sender ID whitelisting [[3]](https://www.budgetsms.net/sms-gateway-pricing/zw/zimbabwe/).

| Provider | Published Zimbabwe Rate (per SMS segment) | Network Coverage / Notes | Sender ID & Operational Notes |
|---|---|---|---|
| **Twilio** | USD 0.3212/SMS + USD 0.001 failed-message fee (as of Nov 2026) [[1]](https://www.twilio.com/en-us/sms/pricing/zw) | International & alphanumeric routes; possible carrier surcharges [[1]](https://www.twilio.com/en-us/sms/pricing/zw) | Alphanumeric preregistration required; Twilio notes it does not handle ZW sender registration [[13]](https://www.twilio.com/en-us/guidelines/zw/sms) |
| **Plivo** | Econet USD 0.2941; NetOne USD 0.1015; Telecel USD 0.3289 (observed Dec 2026) [[2]](https://www.plivo.com/sms/pricing/zw) | Explicit carrier-level pricing across all 3 MNOs [[2]](https://www.plivo.com/sms/pricing/zw) | Confirm OTP route priority and sender ID registration workflow directly |
| **BudgetSMS** | Econet EUR 0.158; NetOne EUR 0.059; Telecel EUR 0.161 (observed Dec 2026) [[3]](https://www.budgetsms.net/sms-gateway-pricing/zw/zimbabwe/) | Covers Econet, NetOne, Telecel; offers HLR/NP lookup add-ons [[3]](https://www.budgetsms.net/sms-gateway-pricing/zw/zimbabwe/) | Arranges alphanumeric sender ID whitelisting (2–5+ weeks lead time) [[3]](https://www.budgetsms.net/sms-gateway-pricing/zw/zimbabwe/) |
| **Bird** | USD 0.25/SMS alphanumeric (snippet captured Dec 2026) [[4]](https://bird.com/pricing/sms/zw) | Long-code/short-code prices unpublished [[4]](https://bird.com/pricing/sms/zw) | Confirm direct MNO routing, carrier fees, and sender registration directly |
| **eSMS Africa** | Local/regional marketing snippets list ZIG 7.2875–8.25/SMS or USD 0.25–0.30/SMS (snippets conflict; Aug–Dec 2026) [[15]](https://esmsafrica.io/sms/zimbabwe) [[16]](https://esmsafrica.io/blog/zw-pricing) | Markets direct routes to Econet, NetOne, Telecel + local Harare hub & Verify API [[15]](https://esmsafrica.io/sms/zimbabwe) | Request dated written quote & live delivery test across all 3 MNOs before budgeting |

**Architecture implication:** Because no single aggregator guarantees identical deliverability and pricing across Econet, NetOne, and Telecel, Sekayi should wrap SMS sending behind a **provider-agnostic SmsDeliveryAdapter interface** with a primary Zimbabwe-tested aggregator (such as a local/regional direct-route provider or Plivo/BudgetSMS after live carrier testing) and a configurable secondary fallback provider. Before signing any contract, run a 3-network live delivery benchmark measuring p50/p95 arrival latency, delivery-receipt (DLR) accuracy, and alphanumeric sender ID rendering ("Sekayi") on Econet, NetOne, and Telecel SIMs.

### Finding 2: Transactional Email Delivery Options & Pricing

Email OTP is dramatically cheaper than SMS and supports multi-device sign-in and security alerts at negligible marginal cost. Deliverability depends on clean **SPF, DKIM, and DMARC** configuration on a dedicated subdomain (for example, auth.sekayi.co.zw) and strict separation of authentication mail from marketing mail.

| Provider | Free Allowance | Entry Paid Tier | Cost at 50,000 emails/mo | Cost at 100,000 emails/mo | Operational Fit for Sekayi |
|---|---|---|---|---|---|
| **Amazon SES** | AWS credits only; no standard recurring free volume tier on cited page [[5]](https://aws.amazon.com/ses/pricing/) | Pay-as-you-go: USD 0.10/1,000 (à la carte) or USD 0.16/1,000 (Essentials) [[5]](https://aws.amazon.com/ses/pricing/) | USD 5.00 – USD 8.00 [[5]](https://aws.amazon.com/ses/pricing/) | USD 10.00 – USD 16.00 [[5]](https://aws.amazon.com/ses/pricing/) | Lowest unit cost at scale; requires AWS account setup and sandbox exit |
| **Resend** | 3,000/month (100/day) [[6]](https://resend.com/pricing) | Pro: USD 20/month for 50,000 (+USD 0.90/1,000 overage) [[6]](https://resend.com/pricing) | USD 20.00 [[6]](https://resend.com/pricing) | USD 65.00 (Pro+overage) or USD 90.00 (Scale) [[6]](https://resend.com/pricing) | Fastest developer setup; generous free tier for early Preview/pilot |
| **Postmark** | 100/month [[7]](https://postmarkapp.com/pricing) | Basic: USD 15/month for 10,000 (+USD 1.80/1,000 overage) [[7]](https://postmarkapp.com/pricing) | USD 87.00 (Basic+overage) [[7]](https://postmarkapp.com/pricing) | Higher tier required | Strong reputation for fast transactional OTP delivery |
| **SendGrid** | 60-day trial (100/day) [[17]](https://askgpu.com/transactional-email-pricing-sendgrid-mailgun-ses/) | Essentials: USD 19.95/month (50,000) [[17]](https://askgpu.com/transactional-email-pricing-sendgrid-mailgun-ses/) | USD 19.95 [[17]](https://askgpu.com/transactional-email-pricing-sendgrid-mailgun-ses/) | USD 34.95 (verify live checkout; snippets conflict) [[17]](https://askgpu.com/transactional-email-pricing-sendgrid-mailgun-ses/) | Established API; confirm current Twilio checkout pricing |
| **Mailgun** | 100/day [[18]](https://www.mailgun.com/pricing.md) | Provisional secondary reports: ~USD 15/10k to USD 35/50k | Verify directly with Mailgun | Verify directly with Mailgun | Mature routing; confirm current paid tiers directly |

**Recommendation:** Start with **Resend** (free up to 3,000/month for pilot/launch, USD 20/month up to 50,000) or **Amazon SES** (USD 0.10–0.16 per 1,000) behind a provider-agnostic EmailDeliveryAdapter so Sekayi can switch to Amazon SES seamlessly once monthly volume exceeds 20,000–30,000 emails.

### Finding 3: Estimated Monthly Operating Costs

Assumptions for budgeting (all figures USD, excluding taxes, sender-ID registration fees, and carrier surcharges):
- **SMS unit cost range:** Low = **USD 0.16/SMS** (blended regional/BudgetSMS/NetOne-weighted estimate), High = **USD 0.32/SMS** (Twilio Zimbabwe tariff) [[1]](https://www.twilio.com/en-us/sms/pricing/zw) [[3]](https://www.budgetsms.net/sms-gateway-pricing/zw/zimbabwe/).
- **OTP messages per active user per month:** Assume **1.5 SMS OTPs** (initial sign-in/re-login + 20% resend/retry buffer with 30-day sessions) and **2.0 emails** (alternative sign-in, email verification, and security alerts).
- **Email provider:** Resend Free/Pro for launch, Amazon SES Essentials (USD 0.16/1,000) at scale [[5]](https://aws.amazon.com/ses/pricing/) [[6]](https://resend.com/pricing).

| Scenario | Monthly Active Auth Users | Est. SMS Segments / mo | Est. SMS Cost (Low – High) | Est. Emails / mo | Est. Email Cost | Combined Monthly Total |
|---|---|---|---|---|---|---|
| **Pilot / Soft Launch** | 500 | 750 | USD 120 – USD 240 | 1,000 | USD 0 (Resend Free) – USD 0.16 (SES) | **USD 120 – USD 240** |
| **Harare Launch** | 2,500 | 3,750 | USD 600 – USD 1,200 | 5,000 | USD 0.80 (SES) – USD 20.00 (Resend Pro) | **USD 601 – USD 1,220** |
| **National Growth** | 10,000 | 15,000 | USD 2,400 – USD 4,800 | 20,000 | USD 3.20 (SES) – USD 20.00 (Resend Pro) | **USD 2,403 – USD 4,820** |
| **Scale** | 50,000 | 75,000 | USD 12,000 – USD 24,000 | 100,000 | USD 16.00 (SES Essentials) | **USD 12,016 – USD 24,016** |

**Key takeaway:** SMS accounts for **98%+ of total authentication operating cost**. Every unnecessary OTP resend or unthrottled SMS-pumping bot directly burns cash. Strict IP/phone/account rate limits, single-segment GSM-7 message templates (<160 ASCII characters, zero emojis), and persistent 30-day HttpOnly sessions are mandatory cost safeguards.

### Finding 4: Security Standards Alignment & Zimbabwe Regulatory Compliance

1. **NIST SP 800-63B-4 & OWASP MFA guidance:** NIST classifies SMS/PSTN OTP as a **restricted authenticator** requiring risk disclosure, consideration of SIM-change/porting signals, and a non-restricted roadmap (e.g., passkeys/TOTP later) [[8]](https://pages.nist.gov/800-63-4/sp800-63b/authenticators). NIST also explicitly states that **email SHALL NOT be used for out-of-band authentication**, permitting email for recovery-code delivery rather than treating inbox access as equivalent to strong authentication [[8]](https://pages.nist.gov/800-63-4/sp800-63b/authenticators). OWASP emphasizes that recovery flows must never become a weaker bypass around primary authentication, and that changing authentication factors is a high-risk operation requiring re-authentication, optional delay, and out-of-band user notification [[9]](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html).
2. **Zimbabwe Cyber and Data Protection Act (Cap. 12:07), S.I. 155 of 2024 & POTRAZ Cross-Border Guideline:** Phone numbers and email addresses linked to user accounts are personal information. S.I. 155 of 2024 requires data controllers to notify POTRAZ of any intention to transfer or share data subject information outside Zimbabwe and to implement appropriate technical and organizational security measures [[11]](https://www.potraz.gov.zw/wp-content/uploads/2025/02/sI-155-of-2024-Cyber-and-Data-Protection-Normal_250217_145108.pdf). POTRAZ's Cross-Border Transfer Guideline (CDPG 5 of 2024) further describes prior authorization/notification, conducting and submitting a Data Protection Impact Assessment (DPIA), verifying destination adequacy, obtaining informed consent (unless a statutory exception applies), and executing data-processing agreements with external processors [[12]](https://www.potraz.gov.zw/wp-content/uploads/2026/03/Guideline-on-cross-border-transfer-final.pdf). Before integrating any foreign SMS or email API, Zimbabwean legal counsel should confirm licensing, DPIA, and notification steps with POTRAZ [[10]](https://www.potraz.gov.zw/wp-content/uploads/2025/02/Cyber-and-Data-Protection-Act-Chapter-1207.pdf) [[12]](https://www.potraz.gov.zw/wp-content/uploads/2026/03/Guideline-on-cross-border-transfer-final.pdf).

---

## Future System Architecture & Workflows (Design Only)

### 1. Proposed Additive Database Tables (Isolated under sekayi_*)

No existing Market tables are touched, and existing sekayi_accounts rows remain valid without requiring phone or email immediately:
- **sekayi_account_channels**: (id, account_id FK → sekayi_accounts.id, channel_type CHECK IN ('phone', 'email'), normalized_value, display_value, is_primary boolean, verified_at timestamptz nullable, added_at, revoked_at). Partial unique index on (channel_type, normalized_value) WHERE verified_at IS NOT NULL AND revoked_at IS NULL — guarantees one verified phone or email belongs to at most one active Sekayi account while preventing unverified squatting.
- **sekayi_otp_challenges**: (id, public_id uuid, account_id nullable FK, channel_type, normalized_target, purpose CHECK IN ('sign_in', 'verify_channel', 'change_contact', 'recovery'), code_hash text — HMAC-SHA256 with server pepper + per-challenge salt, attempts smallint default 0, max_attempts smallint default 5, expires_at timestamptz, consumed_at, delivery_provider, delivery_status, created_at).
- **sekayi_contact_change_requests**: (id, account_id FK, channel_type, new_normalized_value, status CHECK IN ('pending_verification', 'cooling_off', 'completed', 'cancelled'), cooling_off_until timestamptz, cancelled_by_token_hash, created_at).

### 2. Verification & Sign-In Workflows

- **Phone-First Registration & Sign-In (Primary):**
  1. User enters Zimbabwe phone number (normalized to E.164, e.g., +26377xxxxxxx).
  2. Server enforces per-IP, per-phone, and global SMS-pumping budgets, generates a 6-digit CSPRNG OTP valid for **5 minutes**, stores only its salted HMAC-SHA256 hash, and sends a single-segment GSM-7 SMS ("Your Sekayi code is 123456. Expires in 5 minutes. Never share this code.").
  3. On valid submission (max 5 attempts, constant-time hash comparison), the challenge is atomically marked consumed. If the verified phone belongs to an existing account, a fresh session is issued; otherwise a new sekayi_accounts row is created with channel_type='phone' marked verified.
  4. Users without an email address can immediately proceed. The UI gently encourages adding a verified email address as a backup sign-in and security-alert channel.
- **Email OTP Alternative Sign-In & Independent Channel Verification:**
  1. A user may sign in with a **verified** email address via a 6-digit email OTP (valid 10 minutes, max 5 attempts) or add an email from Account Settings while signed in.
  2. Phone and email verification statuses are stored independently: verifying email never marks phone verified, and vice versa.
  3. Because NIST flags email as weaker than dedicated authenticators [[8]](https://pages.nist.gov/800-63-4/sp800-63b/authenticators), email-only sign-in should clearly display the account's security status and prompt adding a verified phone number (and future passkey/TOTP) before high-trust actions.

### 3. Recovery Procedures & Anti-Takeover Safeguards

| Threat Vector | Required Safeguard |
|---|---|
| **SIM Swap / Recycled Number** | 1. **Dual-channel alerts:** Every new-device SMS sign-in triggers an immediate alert to the account's verified email (if enrolled) with a one-click "Not me — lock account & revoke all sessions" action.<br>2. **Step-up on sensitive actions:** Changing email, removing recovery codes, or editing provider payout/profile details requires either a fresh OTP + verified secondary channel check or a cooling-off period.<br>3. **Recycled number protection:** If a phone number was inactive for an extended period or is claimed by a new user, require explicit new-account creation rather than silently exposing prior account history unless secondary verification passes. |
| **Compromised Email Inbox** | 1. **Cannot silently replace phone:** An attacker with only email OTP access **cannot** immediately replace or remove a verified phone number.<br>2. **24–48 hour cooling-off window** on primary contact replacement: when a verified phone exists, any phone-change request initiated from an email-only session enters cooling_off, immediately sends an SMS alert to the existing phone number with a single-click cancellation link, and completes only if uncontested [[9]](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html). |
| **Unauthorized Contact Changes** | Require fresh re-authentication (not merely an existing cookie), verify ownership of the **new** contact via OTP, notify the **old** contact immediately, revoke all other sessions upon completion, and record an immutable workers_audit_events entry [[9]](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html). |
| **Lost Device (Phone Lost, Email Accessible — or Vice Versa)** | 1. Sign in using the surviving verified channel (email OTP or phone OTP), or use the account's single-use 256-bit backup recovery code.<br>2. Revoke the lost device's session immediately from active sessions.<br>3. If **both** phone and email and backup recovery code are lost, do **not** allow automated self-service takeover; route to a separately specified, Clerk-administrator-assisted identity-verification procedure with mandatory audit logging. |

### 4. Security Controls Summary

- **OTP cryptography:** 6-digit numeric codes generated via Node crypto.randomInt(0, 1_000_000), stored only as HMAC-SHA256(pepper, challengeId + ":" + code) with timingSafeEqual verification; single-use atomic consumption; 5-minute TTL (SMS) / 10-minute TTL (email); max 5 guesses per challenge.
- **Anti-enumeration:** Public sign-in endpoints return uniform generic responses ("If this contact can receive a code, we have sent one") and uniform timing so attackers cannot enumerate registered Sekayi phone numbers or emails.
- **SMS-pumping & cost controls:** Strict per-phone cooldown (60 seconds between resends, max 3–5 sends per hour, max 10 per day), per-IP and ASN/prefix velocity caps, Zimbabwe (+263) country allowlist at launch, and a hard daily SMS spend circuit-breaker with operator alerting.
- **Session hygiene:** Rotate session token on sign-in and privilege elevation; store device/user-agent label for user-visible session revocation; retain HttpOnly, SameSite=Lax, Secure cookies and strict Origin/Referer/Sec-Fetch-Site CSRF enforcement.

### 5. Non-Disruptive Transition for Existing Passwordless Accounts & Market Isolation

- **Existing passwordless accounts:** Continue functioning with their existing session cookies and single-use recovery codes with zero forced logout or lockout. When OTP is later approved and rolled out, signed-in passwordless users see an optional **"Secure your account with phone or email"** prompt: they prove control of their existing session (or recovery code), verify their phone and/or email via OTP, and attach the verified channel(s) to their existing sekayi_accounts.id.
- **Market isolation:** Never run background jobs or sign-in hooks that match verified phone numbers or emails against Market buyers or sellers tables. sekayi_identity_links remains inactive until a separate, explicit account-claim specification is approved.

---

## Limitations & Pre-Implementation Checklist

1. **Vendor quotes & carrier tests:** Published Zimbabwe SMS rates vary widely and omit negotiated volume tiers, sender-ID fees, and carrier surcharges; dated written quotes and live tests on Econet, NetOne, and Telecel are required before vendor selection.
2. **Legal verification:** POTRAZ cross-border transfer, DPIA, and data-controller licensing obligations under Cap. 12:07 and S.I. 155 of 2024 should be confirmed with Zimbabwean legal counsel before transmitting user phone numbers or emails to foreign processors [[10]](https://www.potraz.gov.zw/wp-content/uploads/2025/02/Cyber-and-Data-Protection-Act-Chapter-1207.pdf) [[11]](https://www.potraz.gov.zw/wp-content/uploads/2025/02/sI-155-of-2024-Cyber-and-Data-Protection-Normal_250217_145108.pdf) [[12]](https://www.potraz.gov.zw/wp-content/uploads/2026/03/Guideline-on-cross-border-transfer-final.pdf).
3. **NIST assurance tradeoff:** Using email OTP as a sign-in channel deviates from NIST SP 800-63B-4's prohibition on email out-of-band authentication [[8]](https://pages.nist.gov/800-63-4/sp800-63b/authenticators); if Sekayi later introduces financial wallets (SekayiPay), higher-assurance authenticators (passkeys/WebAuthn or TOTP) should be layered above SMS/email OTP.

---

## Recommended Next Steps (Awaiting Owner Approval)

1. **Approve legal & vendor discovery** (no code): request written Zimbabwe OTP quotes and sender-ID lead times from 2–3 shortlisted SMS providers (e.g., eSMS Africa, Plivo, BudgetSMS) and confirm POTRAZ cross-border transfer obligations.
2. **Confirm assurance boundaries:** Decide whether email OTP is permitted for full sign-in on all accounts or restricted to recovery + low-risk sign-in when a verified phone is already attached.
3. **Keep current workspace unchanged** (Stage 3D OFF by default, no OTP implementation, no App Storage, no Admin UI, no Market linking, no deploy) until you explicitly approve the next build phase.

---

## Sources

1. [SMS Pricing in Zimbabwe for Text Messaging | Twilio](https://www.twilio.com/en-us/sms/pricing/zw) — Current as of November 2026 (accessed 2026-12-18), Tier 3 (evidence: research/sources/zimbabwe-sms-otp-pricing-01-twilio-pricing.md)
2. [SMS Messaging API Pricing - Zimbabwe | Plivo](https://www.plivo.com/sms/pricing/zw) — Accessed 2026-12-18, Tier 3 (evidence: research/sources/zimbabwe-sms-otp-pricing-06-plivo-pricing.md)
3. [SMS Gateway for Zimbabwe | BudgetSMS](https://www.budgetsms.net/sms-gateway-pricing/zw/zimbabwe/) — Accessed 2026-12-18, Tier 3 (evidence: research/sources/zimbabwe-budget-sms-pricing.md)
4. [SMS Pricing for Zimbabwe | Bird](https://bird.com/pricing/sms/zw) — Snippet captured 2026-12-18, Tier 3 (evidence: research/sources/zimbabwe-sms-otp-pricing-snippets.md)
5. [Amazon SES Pricing](https://aws.amazon.com/ses/pricing/) — Accessed 2026-12-18, Tier 3 (evidence: research/sources/email-otp-delivery-costs-01-amazon-ses-pricing.md)
6. [Pricing | Resend](https://resend.com/pricing) — Accessed 2026-12-18, Tier 3 (evidence: research/sources/email-otp-delivery-costs-02-resend-pricing.md)
7. [Postmark Pricing and Free Trial](https://postmarkapp.com/pricing) — Accessed 2026-12-18, Tier 3 (evidence: research/sources/email-otp-delivery-costs-03-postmark-pricing.md)
8. [NIST SP 800-63B-4: Digital Identity Guidelines — Authentication and Authenticator Management](https://pages.nist.gov/800-63-4/sp800-63b/authenticators) — 2025 edition (accessed 2026-12-18), Tier 1 (evidence: research/sources/otp-recovery-zimbabwe-01-nist-authenticators.md)
9. [Multifactor Authentication Cheat Sheet | OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html) — Accessed 2026-12-18, Tier 2 (evidence: research/sources/otp-recovery-zimbabwe-02-owasp-mfa.md)
10. [Cyber and Data Protection Act, Chapter 12:07 (Act No. 5/2021)](https://www.potraz.gov.zw/wp-content/uploads/2025/02/Cyber-and-Data-Protection-Act-Chapter-1207.pdf) — 2021, Tier 1 (evidence: research/sources/otp-recovery-zimbabwe-snippets.md)
11. [Statutory Instrument 155 of 2024: Cyber and Data Protection (Licensing of Data Controllers and Appointment of Data Protection Officers) Regulations](https://www.potraz.gov.zw/wp-content/uploads/2025/02/sI-155-of-2024-Cyber-and-Data-Protection-Normal_250217_145108.pdf) — 2024, Tier 1 (evidence: research/sources/zimbabwe-data-protection-si-155-2024.md)
12. [Cyber and Data Protection Implementation Guideline on Cross-border Transfer of Personal Information | POTRAZ](https://www.potraz.gov.zw/wp-content/uploads/2026/03/Guideline-on-cross-border-transfer-final.pdf) — CDPG 5 of 2024 (uploaded 2026-03), Tier 1 (evidence: research/sources/zimbabwe-potraz-cross-border-guideline.md)
13. [Zimbabwe: SMS Guidelines | Twilio](https://www.twilio.com/en-us/guidelines/zw/sms) — Accessed 2026-12-18, Tier 3 (evidence: research/sources/zimbabwe-sms-otp-pricing-07-twilio-guidelines.md)
14. [Zimbabwe — SMS Sender ID Regulations | SMSala](https://smsala.com/country/zw) — 2026-12-10, Tier 3 (evidence: research/sources/zimbabwe-sms-otp-pricing-snippets.md)
15. [Bulk SMS Zimbabwe: SMS API, OTP, SMPP | eSMS Africa](https://esmsafrica.io/sms/zimbabwe) — Snippet captured 2026-12-18, Tier 3 (evidence: research/sources/zimbabwe-sms-otp-pricing-snippets.md)
16. [Bulk SMS Prices in Zimbabwe: Rates per SMS | eSMS Africa](https://esmsafrica.io/blog/zw-pricing) — 2026-08-07, Tier 3 (evidence: research/sources/zimbabwe-sms-otp-pricing-snippets.md)
17. [SendGrid Pricing vs Mailgun, Postmark, SES and Resend | AskGPU](https://askgpu.com/transactional-email-pricing-sendgrid-mailgun-ses/) — Checked 2026-12-05, Tier 3 (evidence: research/sources/email-otp-delivery-costs-snippets.md)
18. [Mailgun Pricing](https://www.mailgun.com/pricing.md) — Snippet captured 2026-12-18, Tier 3 (evidence: research/sources/email-otp-delivery-costs-snippets.md)
