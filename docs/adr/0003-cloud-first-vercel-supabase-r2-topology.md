---
status: accepted
---

# Cloud-first architecture on Vercel Pro, Supabase, and Cloudflare R2

Supersedes [ADR-0001](0001-file-based-local-first-mac-mini-topology.md). To let the creator work seamlessly from both her Mac Mini and laptop anywhere without depending on being at home or resolving multi-machine Git conflicts, the system moves to a single cloud source of truth: **Supabase** (Postgres + Auth + Realtime) stores **Piezas** and **Base de Conocimiento**, a private **Cloudflare R2** bucket stores portable media assets (`raw.*`, `edited.*`, `thumbnail.png`, `thumbnail-config.json`), and **Vercel Pro** hosts both the React frontend and serverless API routes. Local agentic CLIs (`studio-pieces`, `studio-video-editor`) authenticate via a per-machine API token against the remote API instead of reading or writing local Markdown files, while heavy video editing (Whisper, ffmpeg, HyperFrames, CapCut) remains on-demand on whichever Mac the creator uses, pulling raw video from R2 and uploading final outputs back to R2.

## Considered Options

- **Git-backed Markdown via GitHub API**: preserves Markdown files in Git, but introduces merge-conflict risk across two Macs, slower writes, and awkward media linking.
- **Dedicated VPS backend**: avoids serverless limits, but adds server maintenance when Vercel Pro + R2 presigned URLs already handle large video uploads and `Range` streaming directly between browser/CLI and R2.
- **Supabase Storage instead of Cloudflare R2**: simpler single-vendor setup, but R2 avoids egress fees for large raw and edited 9:16 videos.
- **Dual storage (local disk + cloud)**: rejected to avoid maintaining two parallel persistence engines; tests use in-memory/test repositories while production uses only Supabase + R2.

## Consequences

- **Private access**: Supabase Auth uses email/password with public sign-up disabled (1–2 pre-created accounts); local agent CLIs use a dedicated API token (`STUDIO_API_URL` + `STUDIO_API_TOKEN`).
- **Private media**: R2 stays private with short-lived presigned URLs for uploads, **Negatoscopio** playback, and CLI downloads; intermediate CapCut and HyperFrames caches remain local to the editing Mac.
- **Optimistic concurrency and live sync**: Postgres version checks preserve `409 Conflict` protection when web and agent edit concurrently, and Supabase Realtime replaces local `fs.watch` + SSE.
- **Free-tier resilience**: A lightweight Vercel Cron keepalive prevents Supabase Free Tier auto-pause after 7 days of inactivity.
- **Zero-risk migration**: Existing unsynced local work on the Mac Mini (`content/`, `context/`, `media/`) will be migrated via a local backup step followed by an idempotent direct-to-cloud import script (`migrate:to-cloud`) and step-by-step guide before updating Git on both Macs.
- **Deferred scope**: The daily Radar cron (not currently in active use) is left decoupled for now; Gemini API key integration for direct image generation is scoped as Phase 2.
