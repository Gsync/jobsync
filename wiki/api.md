---
type: how-to
title: JobSync API
description: Adding jobs to JobSync from your own scripts over HTTP — authenticating with an access token, the request fields and responses, the via label, and the rate limit.
feature: api
tags: [api, rest api, access token, add job, script, curl, http, integration, via, rate limit]
aliases: [public api, rest api, http api, api v1, add job api, jobs endpoint, webhook]
status: stable
stale_after: 2027-11-15
---

# JobSync API

## What can the JobSync API do?

It can test a connection and add a job. This fork also adds a Tasks API (see [What does this fork's Tasks API add?](#what-does-this-forks-tasks-api-add)). `GET /api/v1/ping` confirms that an address is a JobSync instance and that your token works; `POST /api/v1/jobs` adds a job to your tracker. The browser extension uses the same two calls.

Jobs added through the API go through the same steps as jobs added in AI chat or over MCP: the company, title, location and source resolve against your existing lists, and a posting you already saved is reported as a duplicate instead of being added twice.

The API does not need `MCP_ENABLED`. That setting turns on the MCP server only; the API is always available to anyone holding one of your access tokens.

## How do I authenticate with the API?

Send one of your access tokens in an `Authorization: Bearer <token>` header on every request. Generate the token from the avatar menu at the bottom of the sidebar: choose **Settings**, then **Access Tokens**, and click **Generate**. The full token is shown once, so copy it before closing the dialog.

To check a token, call the ping endpoint:

```bash
curl -i http://localhost:3737/api/v1/ping -H "Authorization: Bearer <token>"
```

A working token returns `200` with `"app": "jobsync"`, the JobSync version, the token's name, its expiry date (`tokenExpiresAt`) and its scopes. A token without the `jobs:write` scope gets `403`.

Tokens expire after 30, 90 or 365 days, whichever you picked. A script or automation stops working the day its token expires, so note the expiry date when you generate one and replace the token before then.

## How do I add a job through the API?

Send a `POST` to `/api/v1/jobs` with a JSON body. Only `company` and `jobTitle` are required:

| Field | Notes |
|---|---|
| `company`, `jobTitle` | Required, up to 200 characters |
| `jobDescription` | Markdown, up to 50,000 characters |
| `jobUrl` | An `http` or `https` URL; used to spot duplicates |
| `location`, `source` | Up to 200 characters; `source` is the job board, such as LinkedIn |
| `jobType` | `Full-time` (default), `Part-time` or `Contract` |
| `workplaceType` | `Remote`, `Hybrid` or `Onsite` |
| `salaryRange` | Free text |
| `status` | A status such as `draft` (default), `applied` or `interview` |
| `allowDuplicate` | `true` to save even if the job looks already saved |
| `via` | The label shown on the job, up to 50 characters |

```bash
curl -i http://localhost:3737/api/v1/jobs -H "Authorization: Bearer <token>" -H "Content-Type: application/json" \
  -d '{"company":"Acme","jobTitle":"API Test Engineer","jobUrl":"https://example.com/jobs/1","via":"curl"}'
```

Values are trimmed, and a blank optional field counts as left out. The response status tells you what happened:

| Status | Meaning |
|---|---|
| `201` | Saved; the body has `jobId` and `jobPath` |
| `409` | Already saved; `duplicateOf` names the existing job |
| `400` | A field is invalid; `issues` names it |
| `401` | The token is missing, wrong or expired |
| `403` | The token lacks the `jobs:write` scope |
| `429` | Rate limit reached |
| `500` | Something else failed; try again |

`jobPath` is a path such as `/dashboard/myjobs/<id>`. Join it to your own JobSync address to open the job.

## How do I set the via label on a job?

Send a `via` field of up to 50 characters, and the job shows it as a "via …" badge. Use it to name what added the job, such as `My scraper`. Leave it out and the badge shows the name of the token that made the request.

`via` is not the **Source** field. Source is the job board or site the posting came from, and you set it with `source`.

## How do I call the API from my own script?

Use any HTTP client that can send a `POST` with a JSON body. Send the body with a `Content-Type: application/json` header and your `Authorization: Bearer <token>` header to `<your JobSync address>/api/v1/jobs`, exactly as the `curl` example above does.

Branch on the response status code, not on the error text. The status codes are part of the API's contract; the wording of error messages can change.

The script must be able to reach your JobSync instance. A JobSync running on your home network is not reachable from a service on the internet unless you have exposed it yourself.

## What is the API rate limit?

It is 100 requests an hour, shared with MCP across all your tokens. Every request to `/api/v1/jobs` with a valid token that has the `jobs:write` scope counts, including ones rejected as invalid or duplicate; the ping endpoint does not count. Over the limit, the API answers `429` with a `Retry-After` header giving the seconds until you can try again.

## How do I read a job and its description through the API?

This endpoint exists only in the [anishTPM/jobsync](https://github.com/anishTPM/jobsync) fork. `GET /api/v1/jobs/{id}` returns one of your jobs by its JobSync id, including the full job description. It uses the same access token, the same `jobs:write` scope, the same error shapes and the same rate limit as `POST /api/v1/jobs`, and each call counts once.

```bash
curl -i http://localhost:3737/api/v1/jobs/<jobId> -H "Authorization: Bearer <token>"
```

A `200` answer has `job` and `jobPath`. `job` holds `id`, `jobTitle`, `company`, `location`, `status`, `jobUrl`, `source`, `jobType`, `workplaceType`, `salaryRange`, `jobDescription` (as stored, which can be HTML), `applied`, `appliedDate`, `createdAt` and `tags`. Missing values are `null`. A job that doesn't exist or isn't yours answers `404`; `401`, `403`, `429` and `500` mean the same as for adding a job.

## What does this fork's Tasks API add?

These endpoints exist only in the [anishTPM/jobsync](https://github.com/anishTPM/jobsync) fork. They use the same access token, the same `jobs:write` scope, the same error shapes and the same rate limit as `/api/v1/jobs`: every authenticated call counts once, a batch included.

| Method and path | What it does |
|---|---|
| `GET /api/v1/tasks` | List your tasks, newest first |
| `POST /api/v1/tasks` | Add one task |
| `PATCH /api/v1/tasks/{id}` | Change one task by its JobSync id; only the fields you send change |
| `PUT /api/v1/tasks/batch` | Create or update up to 200 tasks by `externalKey`, all or nothing |

The task fields:

| Field | Notes |
|---|---|
| `title` | 2–200 characters; required to create a task |
| `description` | Up to 2,000 characters; blank or `null` clears it |
| `status` | `in-progress` (default), `needs-attention`, `complete` or `cancelled`. `complete` without `percentComplete` sets it to 100 |
| `priority` | Whole number 0–10, default 5 |
| `percentComplete` | Whole number 0–100, default 0 |
| `dueDate` | A date (`2026-12-05`, stored as midday UTC) or an ISO 8601 date-time with an offset; `null` clears it |
| `externalKey` | Your own id for the task, up to 200 characters, unique per user, so a script updates the same task instead of adding a duplicate |

A returned task also has `id`, `createdAt` and `updatedAt`. Every response has `taskPath` (`/dashboard/tasks`): join it to your JobSync address to open the Tasks page.

## How do I list and add tasks through the API?

`GET /api/v1/tasks` takes optional `status` (one status or a comma-separated list), `externalKeyPrefix`, `limit` (1–200, default 50) and `offset`. It returns `tasks` and `nextOffset`, which is `null` on the last page.

```bash
curl "http://localhost:3737/api/v1/tasks?status=needs-attention,in-progress&limit=100" -H "Authorization: Bearer <token>"
```

`POST /api/v1/tasks` adds one task and answers `201` with `task`. If the `externalKey` is already used, it answers `409` with `duplicateOf` (`id`, `title`) and saves nothing.

```bash
curl -i http://localhost:3737/api/v1/tasks -H "Authorization: Bearer <token>" -H "Content-Type: application/json" \
  -d '{"title":"Mock interview: system design","dueDate":"2026-12-09","status":"needs-attention","externalKey":"plan:2026-12-09:mock"}'
```

## How do I update or sync tasks through the API?

`PATCH /api/v1/tasks/{id}` changes the fields you send (at least one) and answers `200` with `task`, or `404` if the task isn't yours.

```bash
curl -i -X PATCH http://localhost:3737/api/v1/tasks/<id> -H "Authorization: Bearer <token>" -H "Content-Type: application/json" \
  -d '{"status":"complete"}'
```

`PUT /api/v1/tasks/batch` takes `{"tasks": [...]}` with 1–200 items. Every item needs an `externalKey`, used once per batch. A new key needs a `title` and becomes a task; a known key updates that task with only the fields sent. The batch is saved in one transaction, so a failure saves nothing. The answer has `created`, `updated` and `results` (each item's `externalKey`, task `id` and `action`).

```bash
curl -i -X PUT http://localhost:3737/api/v1/tasks/batch -H "Authorization: Bearer <token>" -H "Content-Type: application/json" \
  -d '{"tasks":[{"externalKey":"plan:2026-12-05:l0","title":"Read TPM Handbook ch. 4","status":"needs-attention"},{"externalKey":"plan:2026-12-04:l0","status":"complete"}]}'
```

## What do the Tasks API status codes mean?

| Status | Meaning |
|---|---|
| `200` / `201` | Done |
| `400` | A field or the query is invalid; `issues` names it, such as `tasks.3.title` in a batch |
| `401` | The token is missing, wrong or expired |
| `403` | The token lacks the `jobs:write` scope |
| `404` | `PATCH` only: no such task of yours |
| `409` | `POST` only: the `externalKey` is already used |
| `429` | Rate limit reached; see `Retry-After` |
| `500` | Something else failed; try again |
