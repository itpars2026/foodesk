# Validation and source provenance

- Source ZIP SHA256: `e80d7ed2575d63550ac99dcf2e2376959427dc2259b601445a7ab397b7f7e8aa` (matched operator output).
- Source revision as reported: `38e4642558ab4b6f35d26155a1f62e58386391a6`.
- Read actual README files, Compose, Dockerfiles, frontend Nginx, Django settings, lock/manifest files, workflow and deployment scripts, SQL role guards and prior docs.
- Compared frontend Nginx example byte-for-byte against source.
- Parsed YAML examples with PyYAML; checked internal Markdown links against overlay plus source tree.
- Rendered six combinations of Nginx mode/site and verified no unresolved domain tokens. `nginx -t` passed in local Nginx 1.26.3 using temporary certificate/log paths; frontend syntax passed with backend DNS substituted with loopback for local validation. These are syntax checks, not request-level or container tests.
- Staging Compose is reconstructed from source and supplied host inventory, not a byte-for-byte copy. Edge observed examples are semantic transcriptions of supplied config, with placeholder domains; portable examples differ intentionally (directory mount and Staging ACME exception).
- Docker Engine unavailable in validation environment. No Compose runtime, fresh database SQL, migration, TLS issuance, GHCR deployment, restore or production request tests performed.
- No application, workflow, actual server or database changed. The backup engine itself was not supplied. Historical docs retained in original checkout, not overwritten by this overlay.
