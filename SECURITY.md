# Security Policy

## Supported Versions

Security updates are applied to the latest release of the W5CDN Amateur Radio Desktop Suite (`w5cdn-suite-core`, `w5cdn-net-logger`, `w5cdn-nts-traffic`, and `w5cdn-radio-planner`).

| Version | Supported |
| :--- | :---: |
| Latest (`main` / latest GitHub Release) | ✅ |
| Older versions | ❌ |

## Security Architecture

- **Electron Process Hardening**: All W5CDN desktop windows run with `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`.
- **Zero Localhost Port Exposure**: Production desktop runtime communicates strictly in-process via Electron IPC / privileged `app://` protocol.
- **Input & Archive Guards**:
  - `safeChildPath()` prevents path traversal outside designated data directories.
  - `csvSafeCell()` neutralizes spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`).
  - `assertSafeXml()` blocks XML `<!DOCTYPE` and `<!ENTITY` (XXE) declarations.
  - Backup `.zip` archives are validated against Zip-Slip path traversal and uncompressed size limits.
  - Self-updates verify `SHA256SUMS.txt` cryptographic digests before execution.

## Reporting a Vulnerability

Please report security vulnerabilities privately via [GitHub Security Advisories](https://github.com/edenhare/w5cdn-suite-core/security/advisories/new) rather than opening a public issue.
