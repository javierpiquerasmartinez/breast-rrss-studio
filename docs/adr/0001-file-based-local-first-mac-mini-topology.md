---
status: superseded by ADR-0003
---

# File-based local-first architecture on a Mac Mini node

The system stores all editorial data as Markdown files with YAML frontmatter inside the Git repository, with heavy video files stored locally outside Git (`media/` gitignored), and uses no database and no integrated chat. The Mac Mini runs as the single primary node hosting the repo, local media, scheduled jobs, and the web app; secondary devices (such as a MacBook Air) access the web UI over LAN or Tailscale rather than syncing media or managing concurrent Git clones.

## Consequences

- External agentic clients (Antigravity, Claude Code) and the web UI share a single source of truth on disk with zero schema translation layer.
- Avoids multi-machine Git merge conflicts and heavy video sync across laptops.
- Remote access away from home relies on Tailscale (or a future VPS deployment if needed).
