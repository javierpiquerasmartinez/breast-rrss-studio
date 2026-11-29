## Agent skills

### Issue tracker

Issues and specs are tracked in GitHub Issues (`javierpiquerasmartinez/breast-rrss-studio`) via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default canonical triage labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`GLOSSARY.md` and `docs/adr/` at the repo root). See `docs/agents/domain.md`.

### Living documentation

The operational living docs (`docs/architecture.md`, `docs/agents-and-skills.md`, and `docs/creator-playbook.md`) are the single source of truth rendered in the web app's read-only **Guía** tab. Whenever you add, remove, or modify an agent, a skill (`.agents/skills/`), a CLI command (`src/cli/`), an automated pipeline, or an invocation flow, you MUST update the affected living docs (including their Mermaid diagrams and tables) in the same change so they never drift from the repository.
