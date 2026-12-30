# Security Policy

## Supported Versions

Security fixes are applied to the latest release on the `main` branch.

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues.**

If you discover a security issue — especially involving `.zip` archive extraction, filesystem
containment, Tauri CSP/capabilities, BYOK API key handling, or network request validation — please
report it privately using one of the following methods:

1. **GitHub Private Vulnerability Reporting** (preferred): Go to the repository's **Security** tab
   and select **Report a vulnerability**.
2. Contact the maintainer directly via GitHub: [@anpc849](https://github.com/anpc849).

Please include:

- A clear description of the vulnerability and its potential impact.
- Minimal reproduction steps or a proof-of-concept fixture (never include real user secrets or
  personal data).
- Affected operating system and HODOI Dictation version.

We will acknowledge reports promptly, coordinate a fix before public disclosure, and credit
reporters who wish to be acknowledged.

## Security Design Highlights

- Vault operations (`import_youtube_to_vault`, `delete_vault_item_files`, `delete_managed_vault`,
  `export_vault_zip`, `open_folder_in_file_manager`) enforce direct-child containment inside the
  managed `vaults_data` directory.
- Community `.zip` imports run through a 6-layer validation pipeline (zip-slip/symlink rejection,
  zip-bomb size & compression ratio caps, strict extension allowlist, audio magic-byte validation,
  subtitle content validation, and atomic staging directory promotion).
- Optional BYOK AI API keys are stored strictly in the OS app config directory (`0600` on
  Unix/macOS) and are never exported into `.zip` archives.
