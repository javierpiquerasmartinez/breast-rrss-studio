# Headless agent CLI for automated pipelines

Scheduled background workflows (such as the daily morning Researcher) invoke the installed agentic CLI in headless mode (e.g. `claude -p`) rather than calling LLM provider HTTP APIs directly via an SDK. This reuses the creator's existing monthly subscription without requiring separate per-token API billing and guarantees a single definition of skills and context shared between interactive sessions and unattended runs.

## Consequences

- Automated runs require an authenticated CLI session on the Mac Mini (the primary node).
- The invocation is wrapped behind a thin runner interface so it can be swapped for a direct API client later if deployment moves to a stateless VPS.
