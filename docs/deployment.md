# Deployment

## Docker

```bash
# Start everything (MongoDB + app)
docker compose up --build

# Start only MongoDB
docker compose up -d mongo
```

The app runs on port 3001 in production mode, serving both the API and the built Vue SPA.

### Docker Compose Services

| Service | Image | Port | Description |
|---------|-------|------|-------------|
| `mongo` | mongo:7 | 27017 | MongoDB database |
| `app` | Dockerfile | 3001 | API + static UI |

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `MONGODB_URI` | `mongodb://localhost:27017/tickytack` | MongoDB connection string |
| `JWT_SECRET` | `default_secret_change_me` | JWT signing secret |
| `HOST` | `localhost` | API server hostname |
| `PORT` | `3001` | API server port |
| `ACTIVATION_TOKEN_TTL_MINUTES` | `1440` | How long an emailed activation link lasts (24 hours); a sign-up holds its seat as long |
| `SENDGRID_API_KEY` | (none) | SendGrid key, Mail Send scope only. Unset, every email is skipped with a warning (see "Mail") |
| `FROM_EMAIL` | `noreply@tickytack.app` | The sender. SendGrid sends only from a verified sender identity |

### Environment Files

| File | Purpose |
|------|---------|
| `.env` | Development defaults |
| `.env.test` | Test overrides (separate DB, etc.) |

## Seed Data

The seed script populates the database with sample data for development:

```bash
bun run packages/tests/seed/seed.ts
```

### Seeded Entities

| Entity | Data |
|--------|------|
| **Organization** | Sample Co (slug: `sample-co`, 8h workday, week starts Monday) |
| **Users** | `gjovanov` (admin, password: `admin123`), `adoe` (member, password: `member123`) |
| **Projects** | Core Platform (`CORE`, blue `#1976D2`), Customer Portal (`PORTAL`, orange `#E65100`) |
| **Tickets** | `CORE-101` (high, in_progress), `CORE-102` (medium, open), `PORTAL-100` (high, done), `PORTAL-101` (highest, in_progress) |
| **Time Entries** | 10 entries across current week, mixed between both users and projects |

### Seed Data Flow

```mermaid
graph LR
    Seed["seed.ts"] --> Org["Create Sample Co org"]
    Org --> Users["Create 2 users<br/>gjovanov + adoe"]
    Users --> Projects["Create 2 projects<br/>CORE + PORTAL"]
    Projects --> Tickets["Create 4 tickets<br/>with auto-keys"]
    Tickets --> Entries["Create 10 time entries<br/>across current week"]

    style Seed fill:#e65100,color:#fff
```

## Internationalization (i18n)

### Supported Locales

| Locale | Language | Status |
|--------|----------|--------|
| `en` | English | Complete |
| `de` | German | Complete |

### Translation Files

Located in `packages/ui/src/locales/{en,de}/`:

| Module | Keys | Description |
|--------|------|-------------|
| `auth.ts` | login, register, fields | Authentication forms |
| `nav.ts` | menu items | Navigation labels |
| `common.ts` | actions, labels | Shared UI text |
| `timesheet.ts` | calendar, entries | Timesheet interface |
| `admin.ts` | CRUD labels | Admin panel |
| `export.ts` | preview, table headers | Export page + preview |
| `validation.ts` | field rules | Form validation messages |
| `errors.ts` | error messages | API error display |
| `messages.ts` | notifications | Success/info messages |

### Adding a New Locale

1. Create a new directory under `packages/ui/src/locales/` (e.g., `fr/`)
2. Copy the module structure from `en/` and translate all strings
3. Add the locale to `SUPPORTED_LOCALES` in `packages/ui/src/locales/index.ts`
4. Add column header translations to `packages/reporting/excel/timesheet.excel.ts` and `packages/reporting/pdf/timesheet.pdf.ts`

### Export Localization

Excel and PDF generators have their own locale maps for column headers:

```typescript
// packages/reporting/excel/timesheet.excel.ts
const columnHeaders = {
  en: { date: 'Date', start: 'Start', end: 'End', hours: 'Hours', ... },
  de: { date: 'Datum', start: 'Beginn', end: 'Ende', hours: 'Stunden', ... },
}
```

## Production Build

```bash
# Build the Vue SPA
bun run --filter '@ttt/ui' build

# Start the API (serves built UI from dist/)
bun run packages/api/src/index.ts
```

The Elysia server uses `@elysiajs/static` to serve the built Vue SPA alongside the API on port 3001.

## Production on Kubernetes

Deployment configuration lives in sibling repo `../tickytack-deploy/` (GitHub: `roomler/tickytack-deploy`). Kustomize manifests under `k8s/base/` + `k8s/overlays/prod/`, behind a NodePort.

The concrete names of the cluster (its nodes, zones and NodePort, the registry's and ArgoCD's hosts, the other applications it runs) and of the operations host are kept out of this public repository, in the operator's notes. Below, `<registry>` stands for the registry's host, and "the operations host" for the machine that holds the checkouts of both repositories, builds the images and runs the backups.

**GitOps**: ArgoCD reconciles the `tickytack` Application from `github.com/roomler/tickytack-deploy` path `k8s/overlays/prod`.

> Verified against the live cluster on 2026-08-30: `targetRevision` is **`master`**,
> not `gitops-pilot`, and the sync policy is **automated** (`prune: true`,
> `selfHeal: true`) — not manual. Bumping `newTag` on `master` and pushing is
> enough; ArgoCD rolls it out on its own. `gitops-pilot` is stale and, notably,
> is *missing the tier-policy patches below* — merging it into `master` would
> silently drop the `tier=high-performance` nodeAffinity.

**Image source**: `<registry>/tickytack:<tag>`, `imagePullPolicy: IfNotPresent`. Pull secret `regcred` in the `tickytack` namespace.

The Dockerfile uses `bun install --linker hoisted` in the builder stage so all deps materialize directly under `/app/node_modules/<pkg>` and the final-stage `COPY` picks everything up. Without `--linker hoisted`, Bun's default isolated install creates symlinks into `/root/.bun/install/cache/`, which isn't copied to the final stage — leading to `ENOENT elysia` at runtime.

**The hoisted linker alone is not sufficient — the build context must also be clean.**
`COPY . /app` runs before `bun install`, so a checkout that has ever had a plain
`bun install` run in it carries `packages/*/node_modules` symlink trees that
shadow the hoisted install and dangle in the final stage, reproducing the very
same `ENOENT reading "/app/packages/api/node_modules/elysia"` crash-loop. The
`.dockerignore` (added 2026-08-30) excludes them, along with `.env` — which was
previously being baked into the registry image even though the container gets
its configuration from the `tickytack-secret`.

Secrets (`tickytack-secret`, `mongodb-secret`) are sealed via Bitnami SealedSecrets and committed to git under `k8s/base/sealed/`.

### Database access

**Database access: nothing but mongod runs inside `mongodb-0`.** The container's 512Mi limit
holds mongod alone. On 2026-11-28 a `kubectl exec mongodb-0 -- mongosh …` OOM-killed mongod,
and so, at 21:01Z, did a `mongodump` run there, after seven had gone through that day (exit
137, a restart each, no loss). Run scripts in the app pod instead, which has its own
memory and the right `MONGODB_URI`:
`kubectl -n tickytack exec -i deploy/tickytack -- sh -c 'cd /app && bun run scripts/<x>.ts'`
(one-off code: pipe it in and `bun -e`). Data migrations ship in `scripts/` (copied into the
image) and are dry runs unless given `--execute`. Back up first, on the operations host:
`bash ~/tickytack-deploy/scripts/backup/backup.sh --label pre-<what>`. It runs mongodump there,
in a throwaway `mongo:7` container through a port-forward, and the dump joins the nightly
rotation and the encrypted offsite copy. Backups live on that host in `~/backups/tickytack/`: see
docs/deployment.md, "Backups and restore".
A person's request to erase their data (privacy@) is `scripts/erase-person.ts`, run the same way:
see docs/deployment.md, "Erasing a person on request".

### Deployment Workflow

```bash
ssh <operations host>
REGISTRY=<registry>   # the registry's host, from the operator's notes
cd ~/tickytack && git checkout master && git pull --ff-only
git status --short && git log --oneline -1    # clean, and the commit you mean to ship: a pull
                                               # refused over a local edit leaves the old code
rm -rf node_modules packages/*/node_modules   # see the build-context note above

docker build -t $REGISTRY/tickytack:build-$$ .
TAG="v$(date +%Y%m%d)-$(docker images -q $REGISTRY/tickytack:build-$$ | head -c 12)"

# smoke-test the image before pushing — catches the ENOENT-elysia crash-loop
docker run --rm --entrypoint sh $REGISTRY/tickytack:build-$$ -c 'ls -d /app/node_modules/elysia'

docker tag $REGISTRY/tickytack:build-$$ $REGISTRY/tickytack:$TAG
docker tag $REGISTRY/tickytack:build-$$ $REGISTRY/tickytack:latest
docker push $REGISTRY/tickytack:$TAG
docker push $REGISTRY/tickytack:latest

# master is the branch ArgoCD tracks — NOT gitops-pilot
cd ~/tickytack-deploy && git checkout master && git pull --ff-only
sed -i "s|^\( *\)newTag:.*|\1newTag: $TAG|" k8s/overlays/prod/kustomization.yaml
git diff --stat                                    # expect exactly 1 line changed
grep -c high-performance k8s/overlays/prod/kustomization.yaml   # tier policy intact
git commit -am "chore(k8s): bump tickytack to $TAG" && git push origin master

# sync policy is automated, so this is just to watch it land.
# `argocd` needs a live session; if it reports "Token is expired", use kubectl:
kubectl -n argocd annotate app tickytack argocd.argoproj.io/refresh=hard --overwrite
kubectl -n argocd get app tickytack -o jsonpath='{.status.sync.status} {.status.health.status}{"\n"}'
kubectl -n tickytack get pods
curl -sI https://tickytack.app/
```

### K8s deployment placement

Cluster has three zones via `topology.kubernetes.io/zone` (one master
and one worker VM per bare-metal host). Apps are split by tier (added
2026-05-01 after one host was overloaded):

  - `tier=high-performance` (the workers of two zones): this app, and
    most of the other applications on the cluster.
  - `tier=utility` (the worker of the third zone): two other
    applications, the monitoring stack, the docker registry and image
    builds.

Which zone holds which tier, and which applications share the cluster,
is in the operator's notes.

Enforced via a Kustomize patch in `tickytack-deploy/k8s/overlays/prod/
kustomization.yaml` that puts a required `nodeAffinity` on every
Deployment + StatefulSet. Hostname pins in `base/` are retained where
the StatefulSet PVC uses node-local storage; the tier requirement is
an *additional* constraint, and both must match.

## Erasing a person on request

The Data Deletion page tells people to email privacy@ from the address they sign in with; the
erasure is due within 30 days. Act only on a request that came from that address (or is otherwise
proven to be the person's). Facebook's own deletion requests need nothing: its callback erases at
once (`POST /facebook/data-deletion`).

`scripts/erase-person.ts` runs the same erasure (`packages/services/src/biz/identity/erasure.service.ts`).
In production, run it in the app pod, never in `mongodb-0`, and back up first:

```bash
# On the operations host: a dump that joins the rotation (see "Backups and restore").
bash ~/tickytack-deploy/scripts/backup/backup.sh --label pre-erasure
# What would go: the account, each membership with what happens to its org, sessions, emails.
kubectl -n tickytack exec deploy/tickytack -- sh -c 'cd /app && bun run scripts/erase-person.ts someone@example.com'
# Erase. Takes about 35 s: it waits for the API's 30 s session cache, then sweeps again.
kubectl -n tickytack exec deploy/tickytack -- sh -c 'cd /app && bun run scripts/erase-person.ts someone@example.com --execute'
```

Addresses are masked in the output (`--show-emails` shows them). Where the person was an org's
last active admin, its longest-standing active manager (else member) becomes admin; an org with
nobody active left is deleted with everything in it. One Stripe still bills cannot be deleted, so
`--execute` refuses until its subscription is cancelled in Stripe (`--leave-billed` erases the
person anyway and leaves that org without an active member). A membership of *another* account
that carries the address is listed and kept: ask whether that account is theirs too.

The run ends with a confirmation code. Reply to the person with it and the status page,
`https://tickytack.app/deletion-status?id=<code>`. The record holds no address, only the ids the
erasure took, written before anything goes: if the run is cut short, the API finishes the erasure
when it next starts. Backups taken before the erasure still hold the person's data until they are
rotated out (35 days at most); should one be restored, the API erases them again before it serves
(see "Backups and restore").

## Backups and restore

On the operations host, from its crontab, with the scripts in `tickytack-deploy/scripts/backup/` (its README has
the detail):

- **02:40 nightly**: `backup.sh` dumps the `tickytack` database to `~/backups/tickytack/` with a
  manifest (size, sha256, every collection's count). mongodump runs on that host in a throwaway
  `mongo:7` container through a port-forward, never in `mongodb-0`. Every dump is kept 14 days,
  one taken on a Sunday (UTC) 35 days, and the newest always. That is what the Privacy Policy
  says (section 6). Dumps taken before a deploy or a data change (`--label pre-<what>`) are
  rotated the same way.
- **Offsite**: each dump and manifest is encrypted with `age` (to a recipient whose private key is
  not on that host) and copied to a folder on Google Drive, which keeps the same
  rotation and deletes past Drive's bin.
- **Sundays 04:50**: `restore-test.sh` restores the newest dump into a throwaway `mongo:7` on that host,
  compares every collection's count with the manifest, and downloads the offsite copies to compare
  them byte for byte.
- **Status**: `~/backups/tickytack/status/backup.json` and `restore-test.json` (the last run of each);
  the cron output in `~/backups/tickytack/log/`.

**Restoring** production: `bash ~/tickytack-deploy/scripts/backup/restore.sh <archive-name>` shows
what it would do; `--execute` does it. It dumps what is there first (`pre-restore`), restores every
collection but `datadeletionrequests` with `--drop`, keeps the live ledger of erasures and tops it
up from the dumps, runs `scripts/reapply-erasures.ts` in the app pod, and replaces the pod. Every
start of the API applies the ledger again before it serves (`reapplyErasures`, logged as
`Erasures: …`): an erasure that a restored dump undid is done again. It goes by ids only, so an
account made since with the same address stays. After a total loss, erasures made after the
newest dump are in no ledger: run `erase-person.ts` again for each privacy@ request answered since.

## Mail

Every email the API sends goes through `sendEmail` (`packages/services/src/biz/mailer.ts`): one
POST to SendGrid's `mail/send`. A refusal is logged as `SendGrid error <status>: …` and the request
that wanted the email carries on. Only a send that went through is recorded in `emaillogs`, which
keeps 90 days, so an empty `emaillogs` means nothing got through in that time.

SendGrid sends only from a verified sender identity: an authenticated domain (its DNS records, in
SendGrid under Settings → Sender Authentication) or a verified single sender. Without one, every
real send is refused with 403, while a sandbox-mode send still answers 200.

The key is `SENDGRID_API_KEY` in `tickytack-secret`, sealed in tickytack-deploy's
`k8s/base/sealed/sealed-tickytack-secret.yaml`. To replace it:

1. Create a key with the Mail Send scope only, and get it onto the operations host as a file (mode 600), never
   on a command line or in a log.
2. Check it with a `mail/send` in sandbox mode (`mail_settings.sandbox_mode.enable: true`), which
   delivers nothing: 200 means SendGrid takes the key. It does not check the sender.
3. Seal it into the existing file, which changes that one line:
   `kubectl create secret generic tickytack-secret -n tickytack --dry-run=client -o json --from-file=SENDGRID_API_KEY=<file> | kubeseal --format yaml --merge-into k8s/base/sealed/sealed-tickytack-secret.yaml`.
   Commit and push; ArgoCD updates the Secret.
4. Restart the app through git: set a new time in the `kubectl.kubernetes.io/restartedAt`
   annotation of `k8s/base/deployment-tickytack.yaml` and push. selfHeal would undo a
   `kubectl rollout restart`.
5. Delete the file, and revoke the old key in SendGrid.
