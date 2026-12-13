# CLAUDE.md — TickyTack

<!--
Maintainer's note: this file is an index. A rule that binds every change keeps one line here,
with its reason; a runbook or a reference lives in docs/ behind a row of the table below.
Keep it under 60 lines. On 2026-12-13 the Deployment and K8s placement sections (5.9 KB of the
6.9 KB) moved into docs/deployment.md, "Production on Kubernetes": their text word for word,
under new headings.
-->

Bun/Elysia.js API + Vue 3 SPA (Vuetify 3, Pinia, Vite). Live at https://tickytack.app.

## Client timesheet skills — not in this repo

The workflows that import real client hours into TickyTack live in the **private**
repo [`gjovanov/tickytack-skills`](https://github.com/gjovanov/tickytack-skills).
They carry client-identifying detail and must never be committed here.

Clone that repo beside this one and expose it at `.claude/skills/` (a junction or
symlink is fine); the path is gitignored here. Two of its scripts import this
repo's `parseTimesheetXLSX` from `packages/reporting/excel/` to verify staged
files before import: set `TT_REPO` if this checkout is not where those
scripts expect it (their default is in that repo).

**Do not commit anything under `.claude/skills/` to this repo**, and keep client
names, identifiers and file names out of this file.

## Production: what binds every change

- **Nothing but mongod runs inside `mongodb-0`**: its 512Mi limit holds mongod alone, and a `mongosh` or `mongodump` there has OOM-killed it. Run scripts in the app pod (`deploy/tickytack`). Back up first, on the operations host (its name is in the operator's notes): `bash ~/tickytack-deploy/scripts/backup/backup.sh --label pre-<what>`.
- **A data migration ships in `scripts/` (copied into the image) and is a dry run unless given `--execute`.** Of the repository's scripts, only `scripts/` reaches the pod.
- **ArgoCD deploys `master` of `roomler/tickytack-deploy`, with automated sync**: bumping `newTag` there and pushing ships an image already pushed. Never merge `gitops-pilot` into `master`: it is stale and would silently drop the `tier=high-performance` nodeAffinity.
- **Every Deployment and StatefulSet keeps the required `tier=high-performance` nodeAffinity** of the prod overlay (apps were split by tier on 2026-05-01, after a host overload). Hostname pins in `base/` stay where a PVC uses node-local storage; the tier requirement is an additional constraint, and both must match.
- **The image builds only from a clean context, and the Dockerfile keeps `bun install --linker hoisted`**: stale `packages/*/node_modules` (or the isolated linker) leave dangling symlinks and the pod crash-loops on `ENOENT elysia`. `.dockerignore` keeps them, and `.env`, out of the build context; keep it so.

## Before you X, read Y

| Before you | Read |
|---|---|
| build, push or deploy an image, bump the tag, change the Dockerfile, `.dockerignore`, the Kustomize manifests, the node placement (tiers, zones) or a sealed secret | `docs/deployment.md`, "Production on Kubernetes", its "Deployment Workflow" and "K8s deployment placement" |
| write or run a script or a migration, or a query against production data, or take a backup | `docs/deployment.md`, "Database access" and "Backups and restore" |
| erase a person's data on request (privacy@), or restore a backup | `docs/deployment.md`, "Erasing a person on request" and "Backups and restore" |
| replace the SendGrid key or look into mail that did not arrive | `docs/deployment.md`, "Mail" |
| run locally with Docker, set an environment variable, seed data, add a locale | `docs/deployment.md`, its first sections |
| change an endpoint or its authorization | `docs/api.md` |
| change a package's layering or the request flow | `docs/architecture.md` |
| change a model or a collection | `docs/data-model.md` |
| change the Excel or PDF export | `docs/export.md` |
| write or run a test | `docs/testing.md` |
| change a page, a route or a store of the UI | `docs/ui.md` |
| change roles, permissions or a user flow | `docs/use-cases.md` |
