# TickyTack

> **Moved.** Until 2026-12-08 this repository was `github.com/gjovanov/tickytack`. It is now `github.com/roomler/tickytack`. Old links, clones and API paths redirect; new ones should name `roomler/tickytack`.

Full-stack time tracking and project management application with weekly calendar view, multi-tenant organization support, and Excel/PDF export with formula-based calculations.

<a href="tickytack-intro.mp4">
  <img src="https://img.shields.io/badge/%E2%96%B6%20Watch-Intro%20Video%20(~2%3A30)-F57C00?style=for-the-badge" alt="Watch Intro Video" />
</a>

> **Intro Video**: See the full product walkthrough in [`tickytack-intro.mp4`](tickytack-intro.mp4) — registration, time tracking, project management, export, import, JIRA integration, and more in under 3 minutes.

## Features

| Category | Feature | Status |
|----------|---------|--------|
| **Time Tracking** | Weekly calendar with drag-and-drop | :white_check_mark: |
| | 15-minute snap grid, resize handles | :white_check_mark: |
| | Daily, weekly, monthly views | :white_check_mark: |
| **Project Management** | Full CRUD with auto-generated ticket keys | :white_check_mark: |
| | Color-coded projects | :white_check_mark: |
| | Ticket status workflow (open → done → closed) | :white_check_mark: |
| **Export** | Excel with formulas (`=SUM()`, `=(End-Start)*24`) | :white_check_mark: |
| | PDF via markdown rendering | :white_check_mark: |
| | Preview table with editable descriptions | :white_check_mark: |
| **Import** | Excel round-trip (import exported timesheets) | :white_check_mark: |
| | Replace or append existing time entries | :white_check_mark: |
| **JIRA Integration** | Import projects and tickets via REST API | :white_check_mark: |
| | Encrypted API token storage per user | :white_check_mark: |
| | Attachment download support | :white_check_mark: |
| **Auth** | 15-minute JWT per tab, rotating refresh session (httpOnly cookie) | :white_check_mark: |
| | OAuth (Google, Facebook, GitHub, LinkedIn, Microsoft) | :white_check_mark: |
| | Invite system (shareable links, email invites) | :white_check_mark: |
| **Multi-Tenancy** | Organization-based data isolation | :white_check_mark: |
| | Role-based access (admin, manager, member) | :white_check_mark: |
| **i18n** | English & German with one-click toggle | :white_check_mark: |
| **Theme** | Dark/Light mode with persistence | :white_check_mark: |

## Tech Stack

| Layer | Technology |
|-------|-----------|
| **Runtime** | [Bun](https://bun.sh/) |
| **Backend** | [Elysia.js](https://elysiajs.com/), Mongoose |
| **Database** | MongoDB 7 |
| **Frontend** | Vue 3 (Composition API), Vuetify 3, Pinia, Vue Router 4, vue-i18n 9 |
| **Reporting** | ExcelJS (formulas), md-to-pdf |
| **Build** | Bun workspace monorepo, Vite 7 |
| **Testing** | Bun test + mongodb-memory-server, Playwright 1.52 |
| **Infrastructure** | Docker Compose |

## Architecture

```mermaid
graph TB
    subgraph Client["Browser"]
        UI["Vue 3 + Vuetify 3 SPA<br/>Pinia stores · i18n (en/de)<br/>:3000"]
    end

    subgraph Server["Bun Runtime"]
        AUTH["Auth Layer<br/>JWT + refresh session · OAuth 2.0<br/>Roles: admin / manager / member"]
        CTRL["REST Controllers<br/>auth · user · org · invite<br/>project · ticket · time-entry"]
        SVC["Services Layer<br/>6 DAOs · BaseDao&lt;T&gt;<br/>Auth · OAuth · Pino logger"]
        RPT["Reporting Engine<br/>ExcelJS (formulas) · md-to-pdf"]
    end

    subgraph External["External Services"]
        OAUTH["OAuth Providers<br/>Google · Facebook · GitHub<br/>LinkedIn · Microsoft"]
    end

    DB[("MongoDB 7<br/>6 collections<br/>multi-tenant (orgId)")]

    UI -->|"REST / HTTP"| AUTH
    AUTH --> CTRL
    CTRL --> SVC
    CTRL --> RPT
    SVC --> DB
    AUTH --> OAUTH

    style UI fill:#F57C00,color:#fff
    style AUTH fill:#4E342E,color:#fff
    style CTRL fill:#E65100,color:#fff
    style SVC fill:#00695C,color:#fff
    style RPT fill:#1565C0,color:#fff
    style DB fill:#2E7D32,color:#fff
    style OAUTH fill:#37474F,color:#fff
```

## Quick Start

```bash
# Install dependencies
bun install

# Start MongoDB
docker compose up -d mongodb

# Seed database
bun run packages/tests/seed/seed.ts

# Start API (port 3001) and UI (port 3000)
bun run dev:api
bun run dev:ui
```

Login: Organization `sample-co` / Username `gjovanov` / Password `admin123`

## Scripts

| Command | Description |
|---------|-------------|
| `bun run dev:api` | Start API with watch mode (port 3001) |
| `bun run dev:ui` | Start Vite dev server (port 3000) |
| `bun run build:ui` | Production UI build |
| `bun run test` | Run integration tests |
| `bun run typecheck` | Type-check the API, web app, tests and e2e suite: 0 errors before a merge |
| `bun run test:e2e` | Run Playwright E2E tests |

## Documentation

| Document | Description |
|----------|-------------|
| [Architecture](docs/architecture.md) | System overview, package graph, request flow |
| [Data Model](docs/data-model.md) | ER diagram, entity fields and relationships |
| [API Reference](docs/api.md) | All REST endpoints with methods and parameters |
| [UI & Components](docs/ui.md) | Pages, views, components, state management |
| [Export](docs/export.md) | Excel formulas, column layout, description overrides |
| [Testing](docs/testing.md) | Test suites, coverage, how to run |

## License

ISC
