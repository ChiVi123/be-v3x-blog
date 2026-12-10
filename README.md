# TẠP. Blog API

REST API for **TẠP.**, a Vietnamese-language online magazine. Built with **NestJS 11**, **PostgreSQL** and **Drizzle ORM**, structured with **Clean Architecture**.

- Frontend: [fe-v3x-blog](https://github.com/ChiVi123/fe-v3x-blog)
- Docker setup (run the whole stack): [docker-v3x-blog](https://github.com/ChiVi123/docker-v3x-blog)

## Highlights

- **Clean Architecture** with four layers and dependencies pointing inward only. Use cases (facades) depend on repository and service *interfaces*, wired through DI tokens.
- **Authentication and authorization**: short-lived JWT access token plus a rotating, httpOnly refresh-token cookie. Rotation is an atomic conditional update, so when two requests race on the same token only one wins.
- **Immediate revocation**: roles and ban status are read from the database on sensitive routes, so a banned or demoted user loses access at once instead of when the token expires.
- **Content workflow**: posts are drafts first and can only be published with a thumbnail. Drafts never leak through public endpoints.
- **Accent-insensitive Vietnamese search** (searching `ha noi` finds `Hà Nội`) using a normalized `search_text` column.
- **Security basics**: rate limiting, whitelist validation (unknown fields are rejected), strict CORS origin validation, and public responses limited to whitelisted fields (no emails, password hashes or storage keys).
- **Three test levels**: unit, integration and end-to-end. Integration and e2e tests run against an in-memory PostgreSQL (PGlite), so no external database is needed.

## Architecture

```
src/
├── domain/          entities, branded ID types, domain exceptions
├── application/     facades (use cases), repository and service interfaces
├── infrastructure/  Drizzle repositories, bcrypt/JWT/Cloudinary services, config
└── presentation/    controllers, DTOs, guards, filters, Nest modules
```

Domain errors are plain exceptions (`EntityNotFoundException`, `ConflictException`, ...). A single global filter maps them to HTTP status codes, so the inner layers know nothing about HTTP.

## Tech stack

NestJS 11 · TypeScript · PostgreSQL 16 · Drizzle ORM (1.0 RC) · Bun (runtime for dev and tests) · bcrypt · class-validator · Cloudinary · Biome · Docker

## Features

| Area | What it does |
|---|---|
| Auth | Register, login, refresh, logout, change password (revokes all sessions), banned-account handling |
| Posts | Draft/publish workflow, slug generation, reading time, search, filter by author/category, pagination |
| Comments | Create, delete (author, post owner or admin), like/unlike with `likedByMe` per viewer |
| Categories | Public list with published-post counts; admin create/rename/delete (blocked while posts exist) |
| Users | Public author profile, edit own profile (username, bio, avatar) |
| Images | Validated upload (JPEG/PNG/WebP, max 5 MB) to Cloudinary |
| Admin | Dashboard stats, user list with search/filter, promote/demote, ban/unban (protects the last active admin) |

## API overview

| Method | Path | Access |
|---|---|---|
| POST | `/auth/register`, `/auth/login`, `/auth/refresh` | Public (rate limited) |
| GET | `/auth/me` | Authenticated |
| PATCH | `/auth/password` | Authenticated |
| POST | `/auth/logout` | Authenticated |
| GET | `/posts`, `/posts/all`, `/posts/detail/:slug`, `/posts/:id` | Public (published only) |
| GET | `/posts/me`, `/posts/me/:id` | Author or admin (includes drafts) |
| POST/PATCH/DELETE | `/posts`, `/posts/:id`, `/posts/:id/status` | Author or admin |
| GET/POST/DELETE | `/comments`, `/comments/:id`, `/comments/:id/like` | Public read, authenticated write |
| GET | `/categories` | Public |
| POST/PATCH/DELETE | `/categories`, `/categories/:id` | Admin |
| GET | `/users/search`, `/users/:id` | Public |
| PATCH | `/users/me` | Authenticated |
| POST | `/images` | Authenticated (active users only) |
| GET/PATCH | `/admin/users`, `/admin/posts`, `/admin/stats` | Admin |
| GET | `/health` | Public |

## Getting started

Requirements: [Bun](https://bun.sh) and a PostgreSQL 16 database.

```bash
bun install
cp .env.example .env     # or create .env with the variables below
bun run start:dev        # http://localhost:8080
```

Migrations are applied automatically on startup (`AUTO_MIGRATE=true`). Public registration only creates regular users; use the seed script to create an admin (credentials come from environment variables, never from the repository):

```bash
bun run db:seed
```

### Environment variables

| Variable | Required | Default | Notes |
|---|---|---|---|
| `DB_URL` | yes | | PostgreSQL connection URL |
| `JWT_SECRET` | yes | | Secret for signing access tokens |
| `PORT` | no | `8080` | |
| `ACCESS_TOKEN_EXPIRY` | no | `15m` | `ms` format |
| `REFRESH_TOKEN_EXPIRY` | no | `7d` | `ms` format |
| `NODE_ENV` | no | `development` | `production` makes cookies `Secure` |
| `CORS_ORIGINS` | no | disabled | Comma-separated bare origins, no wildcard |
| `AUTO_MIGRATE` | no | `true` | |
| `MIGRATIONS_FOLDER` | no | `drizzle` | |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | for uploads | | Upload fails with a clear error if missing |
| `CLOUDINARY_FOLDER` | no | `tap-blog` | |

## Scripts

| Script | Purpose |
|---|---|
| `bun run start:dev` | Dev server with watch mode |
| `bun run build` | Production build |
| `bun run test:unit` | Unit tests (facades, guards, DTOs, filters) |
| `bun run test:integration` | Repository tests on in-memory PostgreSQL |
| `bun run test:e2e` | Full HTTP tests on in-memory PostgreSQL |
| `bun run db:generate` / `db:migrate` | Drizzle migrations |
| `bun run db:backfill-search` | Fill `search_text` for posts created before search existed |

## Known limitations

- The access token is validated by signature only on routes without a database check; sensitive routes read the database (see `AdminGuard`, `ActiveUserGuard`).
- Uploaded images are not linked to their uploader, so avatar ownership is not verified yet.
- Error messages from the API are in English; the frontend translates them.

## Related repositories

- Frontend: [fe-v3x-blog](https://github.com/ChiVi123/fe-v3x-blog)
- Docker Compose: [docker-v3x-blog](https://github.com/ChiVi123/docker-v3x-blog)