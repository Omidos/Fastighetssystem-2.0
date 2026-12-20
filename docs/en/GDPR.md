# GDPR and privacy (English summary)

Swedish primary document: [../GDPR.md](../GDPR.md).

- Strict GDPR compliance under EU rules and in line with Malmö city rules.
- Privacy by design and by default: local-first operation, processing in
  RAM only, no cache/temp/index files in OneDrive or synced folders, no
  telemetry, no cloud AI, no sub-processors by default.
- Data minimisation and purpose limitation; the controller organisation
  determines the lawful basis.
- Data subject rights are supported through export/migration features
  (access, rectification, erasure, restriction, portability).
- Security: scrypt password hashing, HttpOnly cookies with CSRF checks,
  rate limiting, server-side module/permission enforcement, localhost
  binding by default. Passwordless coordinator login is optional, off by
  default, and only for trusted local networks.
- Hard rule: never commit real personal data or real files to the public
  repository or demo — invented data only. The old repository contained
  no real data, only inspiration from a way of working.
- The demo sets no cookies, uses no tracking or analytics, loads no
  external scripts or fonts, and stores nothing server-side.
- A DPIA is recommended before municipal production use.

## Bug reports ("Report a bug")

The discreet footer button creates a report that is automatically scrubbed
(email, phone, personal ID numbers, IP addresses, accounts, and the
organisation's own name/city/contact are removed) and previewed exactly.
It is stored only in a local queue in the database — nothing leaves the
system automatically. Only when an admin has enabled GitHub sync (default:
off) and approved the individual report can it sync, via a prefilled GitHub
issue link with no token in the client. No IP, no organisation/activity, no
personal data, property names or addresses are included.
