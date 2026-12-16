# Security Policy

## Scope

This repository contains the open-source client portal application and its fictional-data public demo.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Use **Security → Advisories → Report a vulnerability** in this repository to submit a private report through GitHub.

Include:
- A clear description of the issue and potential impact.
- Step-by-step reproduction instructions (or a minimal proof-of-concept).
- Any affected routes, files, or configurations.

## Response Timeline

- **Acknowledgment:** within 72 hours.
- **Triage & fix target:** critical and high-severity issues are prioritized for immediate remediation; medium and low issues are scheduled in the next release.
- **Disclosure:** coordinated disclosure after a fix is published.

## Demo Environment Boundaries

- The public demo runs with **fictional data only** and resets automatically every 24 hours.
- Stripe payments in the demo are **test-mode only**; live keys and live webhook events are rejected in code.
- Please do not run automated denial-of-service or volumetric stress tests against the hosted demo instance.
