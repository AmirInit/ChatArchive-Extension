# Reporting security problems

For the 2.2.0 manual installation prerelease, review [the threat model](docs/security.md) and [privacy policy](docs/privacy.md). Only use code and packages from a trusted revision.

Use GitHub's private vulnerability reporting option on this repository when available. If unavailable, open a public issue requesting a private contact channel without disclosing vulnerability details. Do not post real transcripts, URLs, credentials, repository names, raw page dumps or identifying screenshots. Reproduce with synthetic examples. Include extension version, browser family, minimum steps, expected behavior and impact.

If a token may be exposed, revoke it on GitHub immediately, disconnect the profile and review repository access and history. Deleting a file from the tip does not erase older commits. Follow GitHub's [sensitive data removal guidance](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository). Coordinate any history repair with repository owners. This extension never force-updates a branch.

For a capture failure, inspect **Sanitized diagnostics** before sharing. Only share the allowlisted report and browser version. Do not send DevTools output, storage exports or raw errors. Release validation runs with read access. Only the publisher can write a GitHub prerelease after tag and package checks. Report unexpected release assets or mismatched checksums privately and stop installation.
