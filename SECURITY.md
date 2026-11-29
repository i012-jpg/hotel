# Security Policy

## Reporting a vulnerability

Please do not report security vulnerabilities in public issues. If private
vulnerability reporting is enabled for this repository, use GitHub's
**Report a vulnerability** option. Otherwise, contact the repository
maintainer privately through GitHub.

Include the affected component, impact, and steps to reproduce. Do not include
passwords, access tokens, guest data, or other sensitive information in a
report. Please do not test against the live hotel service or access other
people's data without explicit permission.

## Deployment and secrets

- Never commit Supabase `service_role` keys, database passwords, or other
  private credentials. The browser-facing publishable key is not a substitute
  for access controls.
- Keep row-level security enabled and review database policies and RPC
  permissions before deployment.
- Order tracking tokens grant read-only status access to one order. Keep them
  out of QR URLs, public links, and logs.
- Limit staff accounts to the role they need, and disable public account
  sign-ups after staff accounts are created.
- Do not expose orders, staff records, or guest feedback to unauthenticated
  users.
