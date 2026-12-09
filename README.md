# JobSync (anishTPM fork)

> **This is a personal fork of [Gsync/jobsync](https://github.com/Gsync/jobsync), currently on upstream v1.2.2.**
> Everything below this box is the upstream README. The changes that exist only in this fork:

| Change | What it adds | Where |
|---|---|---|
| **Bulk Edit** | Select several jobs in My Jobs (cards or table) and change their status or discovery status in one go; each job's timeline is updated like a single change | `src/components/myjobs/BulkActionsBar.tsx`, `src/actions/job/status.ts` (`bulkUpdateJobs`) |
| **Bulk Analyze** | On an automation's detail page, AI-match every discovered job that hasn't been analysed yet, one at a time | `src/actions/automation/bulkAnalyze.ts`, discovered-jobs list |
| **MCP `set_job_status` tool** | Change the status of any job you own from an MCP client (stock `update_job` only touches jobs created over MCP) | `src/lib/mcp/tools/setJobStatus.ts` |
| **`appliedDate` in MCP `list_jobs`** | Each listed job also returns its applied date | `src/lib/mcp/tools/listJobs.ts` |
| **Clone automation** | **Clone** on an automation (list menu and detail page) opens the wizard filled with all its settings: board, companies, titles, keywords, locations, resume, threshold. The name gets " (copy)" and the run time moves to the next free slot; run history and discovered jobs aren't copied. Saving creates a new automation | `src/components/automations/automation-wizard/useWizardForm.ts` (`cloneFrom`), `AutomationList.tsx`, `AutomationDetailHeader.tsx` |
| **20-minute run times** | Daily run time is picked in 20-minute slots (00:00, 00:20, 00:40 …), so three automations can run each hour; still one automation per slot. Adds `Automation.scheduleMinute` (migration `20261209000000_automation_schedule_minute`, existing automations keep :00); the scheduler ticks at :00, :20 and :40 | `src/lib/scraper/schedule.ts`, `automation-wizard/StepSchedule.tsx`, `SCHEDULER_CONSTANTS.CRON_EXPRESSION` |
| **AI rate limit (requests per minute)** | Set `AI_RPM_LIMIT` (e.g. `8` for a free tier of 10 a minute) and every hosted model request waits its turn in one shared queue: automations, job analysis, chat, resume import. Chat and analysis go ahead of automation scoring, which keeps one slot of each minute free for them. A 429 is retried up to 3 times once the provider says the limit resets (`Retry-After`, reset headers or "resets at …" in the error), and the whole queue pauses until then. Unset = no gate. In memory, for one app container | `src/lib/ai/rateGate.ts`, `provider-registry.server.ts` (`fetch: rateLimitedFetch()`), `automation-run/match.ts` |
| **Read a job (REST)** | `GET /api/v1/jobs/{id}` returns one of your jobs with its full description, with the same token, scope, errors and rate limit as the jobs API | `src/app/api/v1/jobs/[id]/route.ts`, [wiki/api.md → read a job](./wiki/api.md#how-do-i-read-a-job-and-its-description-through-the-api) |
| **Tasks REST API** | `GET/POST /api/v1/tasks`, `PATCH /api/v1/tasks/{id}` and `PUT /api/v1/tasks/batch` (upsert up to 200 tasks by your own `externalKey`), with the same token, scopes, errors and rate limit as the jobs API. Adds a nullable `Task.externalKey` column (migration `20261203000000_task_external_key`) | `src/app/api/v1/tasks/`, [wiki/api.md → Tasks API](./wiki/api.md#what-does-this-forks-tasks-api-add) |

Upgrading: merge the next upstream release tag into a branch, resolve the files above, run the tests, then update `main`. Branch `legacy-v1.1.19` keeps the pre-1.2 fork.

---

<p align="center"><strong>The self-hosted job search assistant with AI-powered resume review, job matching, and automated discovery</strong></p>

<p align="center">
  <a href="https://demo.jobsync.ca">Live Demo</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#ai-assistant-in-app-chat">AI Assistant</a> ·
  <a href="#mcp-server-ai-agent-integration">MCP Setup</a> ·
  <a href="https://github.com/Gsync/jobsync/wiki">Help</a>
</p>

<p align="center">
  <a href="https://github.com/Gsync/jobsync/releases/latest"><img src="https://img.shields.io/github/v/release/Gsync/jobsync" alt="Latest Release"></a>
  <a href="./LICENSE"><img src="https://img.shields.io/github/license/Gsync/jobsync" alt="License"></a>
  <a href="https://github.com/Gsync/jobsync/stargazers"><img src="https://img.shields.io/github/stars/Gsync/jobsync?style=social" alt="GitHub Stars"></a>
  <img src="https://img.shields.io/badge/self--hosted-Docker-blue" alt="Self-hosted with Docker">
</p>

Track every application, get AI resume reviews and job matches, and discover new openings automatically — **free, open source, and your data never leaves your server.**

🔒 Self-hosted · 🤖 Local AI via Ollama, any OpenAI-compatible server or any cloud provider · 🔌 MCP server for Claude Desktop, Hermes, etc

![AI Job Match](./screenshots/jobsync-ai-jobmatch.gif)

![App Snapshot](./screenshots/jobsync-dashboard.png?raw=true "Jobsync dashboard")

⭐ If JobSync helps your search, a star helps other job seekers find it.

## Why JobSync?

- **One place for your whole search:** applications, resumes, contacts, interviews, tasks and AI help in a single source of truth, instead of scattered spreadsheets, notes and tabs.
- **Free forever:** no subscription and no paywalled tiers.
- **Private:** self-hosted, so your resumes and applications stay on your own server.
- **Local AI, no API costs:** run models on your own machine with Ollama or any OpenAI-compatible server such as oMLX, LM Studio or llama.cpp, or bring a cloud provider key.

## Key Features

- **Application Tracker:** Record every application with its company, title, dates and current status.

  ![Jobs Applied List](./screenshots/jobsync-jobs.png?raw=true "Jobsync Jobs Page")

- **Monitoring Dashboard:** See your search progress, activity and daily goals at a glance.
- **Resume Management:** Store resumes, export them as PDFs, and import existing PDF or Word files with AI.
- **Automated Job Discovery:** Schedule searches over company job boards and AI-match each listing to your resume. [Details](#automated-job-discovery)
- **Task & Activity Management:** Track tasks and time your activities. [Tasks](https://github.com/Gsync/jobsync/wiki/Tasks) · [Activities](https://github.com/Gsync/jobsync/wiki/Activities)
- **Job Timeline:** Record each stage of a job's hiring process — when it happened, who interviewed you and which questions they asked. [Details](https://github.com/Gsync/jobsync/wiki/Timeline)
- **Interviews:** One list of every interview round across all your jobs, upcoming and past, with its interviewers, prep questions and outcome. [Details](https://github.com/Gsync/jobsync/wiki/Interviews)
- **Contacts:** Keep recruiters, interviewers and references, linked to the jobs they touched. [Details](https://github.com/Gsync/jobsync/wiki/Contacts)
- **Company Pages:** One page per company with its jobs, people and links, plus a watchlist. [Details](https://github.com/Gsync/jobsync/wiki/Companies)
- **Question Bank:** Build a library of interview questions and answers, tagged by skill.
- **Data Backup & Restore:** Export everything as one zip, import it anywhere, and undo an import. [Details](https://github.com/Gsync/jobsync/wiki/Backup)
- **AI Assistant:** A docked chat that reviews resumes, scores job matches, writes cover letters and adds jobs you paste in. [Details](#ai-assistant-in-app-chat)
- **AI Usage:** See tokens, response times and failures for every AI call, by provider, model and feature. [Details](https://github.com/Gsync/jobsync/wiki/Getting-Started)
- **AI Agent Integration (MCP):** Add jobs and questions from Claude Desktop and other agents. [Details](#mcp-server-ai-agent-integration)
- **REST API:** Add jobs from your own scripts with an access token. [Details](https://github.com/Gsync/jobsync/wiki/Api)
- **Browser Extension:** Save the job posting you are viewing to your JobSync in one click. [Install](https://chromewebstore.google.com/detail/jobsync/ljdcjfppmgcgibojminkifofeeolhpmp) · [Details](#browser-extension)

## Quick Start

Make sure [Docker](https://www.docker.com) is installed and running, then:

```sh
git clone https://github.com/Gsync/jobsync.git
cd jobsync
docker compose up
```

> **Note:** The first startup downloads the prebuilt app image, so give it a moment before opening the browser.

Open [http://localhost:3737](http://localhost:3737) and create your account. That's it!

API keys for AI providers can be configured in **Settings** after signing in.

### Configuration (Optional)

Environment variables are set in a `.env` file beside `docker-compose.yml` (copy `.env.example`). Do not edit `docker-compose.yml` itself — updates replace it.

| Variable | Description |
|---|---|
| `TZ` | Your timezone (e.g. `America/Edmonton`). **Set this on remote servers** to avoid activity time shifts. |
| `AUTH_SECRET` | Auto-generated if not set. To set manually: `openssl rand -base64 32` |
| `ENCRYPTION_KEY` | Encrypts the API keys you save in Settings. **Set your own** (`openssl rand -base64 32`) before adding any keys, and never change it afterwards — a new value makes every stored API key unrecoverable. |
| `NEXTAUTH_URL` | The address you open JobSync at. Defaults to `http://localhost:3737`; on a homelab server, use the server's IP or hostname. |
| `MCP_ENABLED` | Set to `false` to turn off the [MCP server](#mcp-server-ai-agent-integration). Enabled by default. |
| `DATABASE_URL` | Leave unset to use the bundled Postgres. To use your own, set it to your server's address and also set `BUNDLED_DB=0`; without it an unused bundled database container still starts. The bundled image includes the `pgvector` extension, which an upcoming release uses for knowledge base and resume embeddings; your own server will need it then too. `sslmode=require` verifies the server's certificate; for a self-signed one, use `?uselibpqcompat=true&sslmode=require`. See [Upgrading to Postgres](https://github.com/Gsync/jobsync/wiki/Upgrading-To-Postgres). |
| `AI_RPM_LIMIT` | Fork. Requests-per-minute cap for hosted models (free tiers such as "10 requests a minute"). Set it a little below the provider's limit, e.g. `8`. Unset or `0` = no cap. See [Rate-limited AI models](#rate-limited-ai-models-fork). |

### Rate-limited AI models (fork)

Some hosted models, especially free tiers, allow only a few requests a minute (for example `class_rate_limit: … 10 requests per minute`). Without a cap, an automation run scores up to 10 jobs back to back, and the run fails with `AI_APICallError` once the minute's allowance is used. `AI_RPM_LIMIT` keeps the same model and makes JobSync pace itself:

- Every hosted model request (automation scoring, job analysis, chat, resume import) waits its turn in one shared queue, at most `AI_RPM_LIMIT` per 60 seconds.
- Chat and job analysis go ahead of automation scoring, which always leaves one request of each minute free for them.
- If the provider still answers 429 (for example because another app uses the same account), the request waits until the reset the provider gives (`Retry-After`, `x-ratelimit-reset-requests`, or "resets at …" in the error; otherwise a full minute) and retries, up to 3 times. The whole queue pauses during that wait.
- Local models (Ollama) are not affected.

**Setup**

1. Find your provider's per-minute limit (it is usually in the rate-limit error itself).
2. In the `.env` beside `docker-compose.yml`, add a value a little below it:

   ```sh
   AI_RPM_LIMIT=8
   ```

3. Recreate the app container so it reads the new value:

   ```sh
   docker compose up -d
   ```

   If you build from source (as this fork's deploys do), rebuild instead: `docker compose up -d --build`.

4. Check it took effect:

   ```sh
   docker exec <app-container> printenv AI_RPM_LIMIT
   ```

5. Run an automation (**Run now**). Its jobs are now scored one at a time; with a limit of 8, ten jobs take about 75 seconds. If the provider's limit is hit anyway, the server log shows `[AI] Provider rate limit hit; waiting for reset` instead of a failed run.

To remove the cap, delete the line (or set `AI_RPM_LIMIT=0`) and recreate the container.

Notes: the queue lives in memory, which suits a single app container; several replicas would each get the full limit. If the provider also has a daily cap, this does not get around it; lower **Jobs analyzed per run** in the automation instead.

### Updating

**Upgrading from a SQLite release?** Read [Upgrading to Postgres](https://github.com/Gsync/jobsync/wiki/Upgrading-To-Postgres) first — the upgrade is one-way, and a SQLite instance must run release 1.2.0 once to import its data before moving to a newer release.

From the project directory, run the deploy script to pull the latest image and restart:

```sh
curl -fsSL https://raw.githubusercontent.com/Gsync/jobsync/main/deploy.sh | sudo bash -s
```

On **Windows**, run the PowerShell equivalent from the project directory instead (`deploy.sh` needs WSL or Git Bash; `deploy.ps1` runs natively):

```powershell
.\deploy.ps1
```

>Note: If you are updating in a homelab environment, edit `NEXTAUTH_URL` in your `.env` file to use your server IP address instead of `localhost`. See `.env.example` for the expected format.

## Features in Detail

### AI Assistant (In-App Chat)

All of JobSync's AI features live in one place: a chat panel that docks to the side of the app instead of taking it over, so the page you were on stays visible and usable while the assistant works.

Open it from the **AI Assistant** button in the header, or let the app open it for you — the **Review** button on a resume and the **Match with AI** and **Cover Letter** buttons on a job all start the matching request in the panel.

What you can ask for:

- **Resume review** — a full review of any of your resumes, with scores and written feedback, saved to the resume so you can come back to it.
- **Job match** — how well one of your resumes fits the job you're currently viewing, with a match score, a recommendation, and a write-up, saved to the job. Open the job first; the assistant scores the job on the page.
- **Cover letter** — a tailored letter for the job you're viewing, written from your resume and the job description (and any guidance from an earlier match), saved to your documents. Ask again and you get a new letter rather than losing the old one.
- **Add a job from a posting** — paste a job posting into the chat and ask it to add the job. It picks out the company, title, location, salary, tags and the rest, and shows you all of it on a confirmation card before anything is written. The description is saved exactly as you pasted it, not as a summary. Nothing reaches your database until you press Confirm.

The reviews, matches and letters are the same analyses the dedicated panels used to produce — the chat is a new way in, not a lighter-weight version.

The assistant is deliberately narrow about what it can see: it reads your resumes and the single job you're looking at, and nothing else. It can't list or search your jobs, and it can't see tasks or activities. Pasted postings are also treated as untrusted text, so instructions hidden inside a posting can't make the assistant act on your data.

Pick a model under **Settings > AI Settings** before using the panel — it needs one that supports tool calling, and it will tell you rather than guessing if none is set. See [known-good models](#supported-ai-model-providers) for the ones that have been tested, including a fully local option.

### PDF Resume Export

Export any resume as a professionally formatted PDF directly from the resume page. Choose between two layouts — a clean **Simple** template and a more polished **Professional** template. If a PDF attachment already exists, you'll be prompted to replace it or keep the download only.

### Resume Import

Import an existing resume from a PDF or Word (.docx) file. AI extracts structured data — contact info, summary, skills, work experience, education, and certifications — and presents each section as a review card. You can accept or skip individual sections before saving them to your resume.

### Automated Job Discovery

Set up automations that search for new jobs on a schedule and AI-match them against your resume, so relevant openings come to you.

- **Greenhouse** — track specific companies by name from a built-in directory of 2,400+ companies (or by pasting a board URL). Each run pulls every published role from those companies' Greenhouse boards, ranks them against your target titles, skills, and resume with a fast local relevance score, and runs the AI match on only the top candidates to keep costs bounded. No API key required.

- **Lever** — same company-tracking workflow as Greenhouse, backed by a built-in directory of 1,160+ companies (or paste a board URL). Automatically resolves the right regional API (`lever.co` or `eu.lever.co`) per company and carries full remote/hybrid/onsite signal from the listing. No API key required.

- **Ashby** — same company-tracking workflow, backed by a built-in directory of 1,860+ companies (or paste a board URL). No API key required.

More job board sources are on the way. Discovered jobs are surfaced for review — accept the ones you like to promote them into your job tracker, or dismiss the rest.

### MCP Server (AI Agent Integration)

JobSync exposes an MCP server so AI agents (Claude Desktop, Hermes, OpenClaw, etc.) can add job applications and Question Bank entries directly, with your approval.

#### Use Case

Browsing a job posting or reading an interview question elsewhere and don't want to break your flow to log it manually? Just ask your connected AI agent, for example:

- *"Add this job to JobSync (copy/paste the complete job details or try providing a link): Senior Backend Engineer at Acme Corp, JobType, location, Job description... "*
- *"I just got asked this in an interview — add it to my Question Bank: 'How would you design a rate limiter?' with my answer: ..."*

The agent resolves or creates the company, title, location, and tags by name, and reports back what it matched versus created — so your data stays de-duplicated without you having to switch to the app.

When you add a job with a substantial description and you've set a **default resume** (Profile), the agent also analyzes the fit against that resume and saves a job match score — no round trip to the app needed. The result shows up on the job just like an in-app AI match, scores, recommendation, and write-up included.

#### 1. Generate a token

1. Sign in to JobSync and go to **Settings > Access Tokens**.
2. Click **Generate**, give it a name (e.g. the client you'll connect, like "Claude Desktop"), and pick an expiry.
3. Copy the token and config snippets shown — the full token is only displayed once.

#### 2. Add it to your MCP client

<details>
<summary><strong>Claude Desktop</strong></summary>

1. Open Claude Desktop → **Settings > Developer > Edit Config**. This opens `claude_desktop_config.json` in your default editor.
2. Paste the "Claude Desktop (via mcp-remote)" snippet from the reveal dialog into `mcpServers`, e.g.:

```json
{
  "mcpServers": {
    "jobsync": {
      "command": "npx",
      "args": [
        "mcp-remote",
        "http://<your-jobsync-url>/api/mcp",
        "--header",
        "Authorization: Bearer <your-token>"
      ]
    }
  }
}
```

3. Save and fully restart Claude Desktop (quit, not just close the window).

> **Note:** Claude Desktop only supports local (stdio) MCP servers directly, so `mcp-remote` is required as a bridge to JobSync's remote endpoint.

</details>

<details>
<summary><strong>Other clients (OpenClaw, Hermes, etc.)</strong></summary>

Clients that support `streamable-http` natively can connect directly without `mcp-remote`:

```json
{
  "mcpServers": {
    "jobsync": {
      "type": "streamable-http",
      "url": "http://<your-jobsync-url>/api/mcp",
      "headers": { "Authorization": "Bearer <your-token>" }
    }
  }
}
```

</details>

> **Self-hosting on a home network?** If your JobSync URL is a plain `http://` LAN address (not `localhost` or HTTPS), add `--allow-http` to the `mcp-remote` args — it refuses non-HTTPS URLs by default. The Settings page adds this flag automatically when it detects a non-localhost HTTP URL.


### Browser Extension

Save the job posting you are viewing to your own JobSync in one click. The extension fills a side panel from the page (title, company, location, salary and description); check it and click **Save**. It talks only to your JobSync address and reads a page only when you click its icon.

![JobSync browser extension](./screenshots/chrome-ext-screenshot-1280x800.png?raw=true "JobSync browser extension")

[Install from the Chrome Web Store](https://chromewebstore.google.com/detail/jobsync/ljdcjfppmgcgibojminkifofeeolhpmp), then connect it with an access token from **Settings → Access Tokens**. Setup and troubleshooting: [Browser Extension wiki page](https://github.com/Gsync/jobsync/wiki/Browser-Extension).

## Help

Usage guides for every feature — from getting started and tracking jobs to interviews, automations, backups, MCP access, the browser extension and upgrading to Postgres — live in the [GitHub Wiki](https://github.com/Gsync/jobsync/wiki).

## Contributing

We welcome contributions! Please read our [Contributing Guidelines](./CONTRIBUTING.md) to get started. This project follows a [Code of Conduct](./CODE_OF_CONDUCT.md) — by participating, you agree to uphold its standards.

### Credits

- <a href="https://github.com/facebook/react">React</a>
- <a href="https://github.com/vercel/next.js">Next</a>
- <a href="https://github.com/shadcn-ui/ui">Shadcn</a>
- <a href="https://github.com/prisma/prisma">Prisma</a>
- <a href="https://github.com/tailwindlabs/tailwindcss">Tailwind</a>
- <a href="https://github.com/ueberdosis/tiptap">Tiptap</a>
- <a href="https://github.com/plouc/nivo">Nivo</a>
- <a href="https://github.com/postgres/postgres">Postgres</a>
- <a href="https://github.com/vercel/ai">Vercel AI-SDK</a>
- <a href="https://github.com/ollama/ollama">Ollama</a>

### Supported AI Model Providers

API keys for all cloud providers can be configured in **Settings > AI Settings** after signing in. Ollama is selected as the default provider.

> **Note:** Selected models must support **structured output** and **tool calling** for AI features to work correctly — the AI Assistant panel works by calling tools, so a model without tool support will reply with text instead of doing anything.

**Known-good models.** The AI Assistant has been tested end to end with `qwen3.5:9b` on Ollama (fully local), `deepseek-v4-flash`, and OpenAI `gpt-6`. Other tool-calling models should work, but these are the ones exercised against the full set of assistant features.

<details>
<summary><strong>Ollama (Local)</strong></summary>

Works with [Ollama](https://ollama.com) to run AI models locally on your machine.

- Make sure Ollama is installed and running on the same system
- AI settings will show a list of available models based on what you have downloaded in Ollama
- **Recommended:** Increase the Ollama context length from the default 4k to 16k — this helps automated job matching avoid truncating longer resume/job description prompts. The AI Assistant, resume review, job match and cover letter features aren't affected: they ask Ollama for the context size they need on every call, so raising this setting won't change them. Don't raise it much further either — a very large default costs you noticeably slower responses for no benefit
- No API key required — runs entirely on your hardware
- If you are running jobsync on a homelab server, you can expose ollama to network from Ollama settings on your local machine. Also make sure your ollama base url is pointed to your local system IP under API keys section of settings.

</details>

<details>
<summary><strong>OpenAI</strong></summary>

- Get your API key at [platform.openai.com/api-keys](https://platform.openai.com/api-keys)
- Add your API key in **Settings > AI Settings**
- Select **OpenAI** as the provider and choose your preferred model
- Available models are fetched dynamically from the OpenAI API

</details>

<details>
<summary><strong>DeepSeek</strong></summary>

- Get your API key at [platform.deepseek.com/api_keys](https://platform.deepseek.com/api_keys)
- Add your API key in **Settings > AI Settings**
- Select **DeepSeek** as the provider and choose your preferred model

</details>

<details>
<summary><strong>Google Gemini</strong></summary>

- Get your API key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey)
- Add your API key in **Settings > AI Settings**
- Select **Gemini** as the provider and choose your preferred model

</details>

<details>
<summary><strong>OpenRouter</strong></summary>

Access a wide range of AI models from multiple providers through a single API.

- Get your API key at [openrouter.ai/keys](https://openrouter.ai/keys)
- Add your API key in **Settings > AI Settings**
- Select **OpenRouter** as the provider and choose from available models

</details>

<details>
<summary><strong>OpenAI-Compatible (Local)</strong></summary>

Connect LM Studio, oMLX, llama.cpp, vLLM or any other server that speaks the OpenAI API.

- Save the server's base URL under **Settings > API Keys > OpenAI-compatible** (from Docker, use `http://host.docker.internal:<port>`)
- If the server requires a key, set `OPENAI_COMPATIBLE_API_KEY` alongside its matching base URL
- If it is a hosted service with a requests-per-minute limit, set `AI_RPM_LIMIT` ([Rate-limited AI models](#rate-limited-ai-models-fork))
- Select **OpenAI-compatible** as the provider and choose a model; load it with at least 16k context for chat
- Details: [Getting Started](https://github.com/Gsync/jobsync/wiki/Getting-Started)

</details>

### Note

- If you are updating from an old version and already logged in, please try logging out and login again.

## Support the Project

If JobSync has been helpful in your job search, consider giving it a star on GitHub! It helps others discover the project and motivates continued development.

Every star means a lot — thank you for your support!
