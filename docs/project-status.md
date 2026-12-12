# Engineering handoff

Starting revision 078cd23. Audit completed, see [baseline](reference-audit.md). Preserve upstream fixture behavior while replacing the broken distribution path. First priorities are typed portable archives, explicit completeness, private-only atomic GitHub writes and an on-demand review page. Require isolated Chromium smoke tests and a package inspection before considering a candidate. Live Vivaldi and authenticated services need separate manual acceptance. Never use personal data for regression tests.

## Initial integration

The production entry points now use a standalone review page, a bounded capture port, portable v1 model and private GitHub adapter. Legacy fixture tests still run. Isolated Chromium exercised Quick Archive, downloads, redaction, mocked GitHub publication and simulated same-path updates. The API permission prompt, Vivaldi and signed-in providers are unverified. Keep these gates explicit in any release notes.
