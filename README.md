# JobSync

<p align="center"><strong>The self-hosted job search assistant with AI-powered resume review, job matching, and automated discovery</strong></p>

<p align="center">
  <a href="https://demo.jobsync.ca">Live Demo</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#browser-extension">Browser Extension</a> ·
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

- **Browser Extension:** Match the job posting you are viewing to your resume and save it to your JobSync. [Install](https://chromewebstore.google.com/detail/jobsync/ljdcjfppmgcgibojminkifofeeolhpmp) · [Details](#browser-extension)
- **Monitoring Dashboard:** See your search progress, activity and daily goals at a glance.
- **Resume Management:** Store resumes, export them as PDFs, and import existing PDF or Word files with AI.
- **Automated Job Discovery:** Schedule searches over company job boards and AI-match each listing to your resume. [Details](#automated-job-discovery)
- **Task & Activity Management:** Track tasks and time your activities. [Tasks](https://github.com/Gsync/jobsync/wiki/Tasks) · [Activities](https://github.com/Gsync/jobsync/wiki/Activities)
- **Job Timeline:** Record each stage of a job's hiring process — when it happened, who interviewed you and which questions they asked. [Details](https://github.com/Gsync/jobsync/wiki/Timeline)
- **Interviews:** One list of every interview round across all your jobs, upcoming and past, with its interviewers, prep questions and outcome. [Details](https://github.com/Gsync/jobsync/wiki/Interviews)
- **Contacts:** Keep recruiters, interviewers and references, linked to the jobs they touched. [Details](https://github.com/Gsync/jobsync/wiki/Contacts)
- **Company Pages:** One page per company with its jobs, people and links, plus a watchlist and a block list for companies you don't want jobs from. [Details](https://github.com/Gsync/jobsync/wiki/Companies)
- **Question Bank:** Build a library of interview questions and answers, tagged by skill. [Details](https://github.com/Gsync/jobsync/wiki/Questions)
- **Data Backup & Restore:** Export everything as one zip, import it anywhere, and undo an import. [Details](https://github.com/Gsync/jobsync/wiki/Backup)
- **Account Security:** Change your password, reset a forgotten one with a recovery key, and sign out other devices. [Details](https://github.com/Gsync/jobsync/wiki/Account)
- **AI Assistant:** A docked chat that reviews resumes, scores job matches, writes cover letters, adds jobs you paste in and saves interview questions. [Details](#ai-assistant-in-app-chat)
- **AI Usage:** See tokens, response times and failures for every AI call, by provider, model and feature. [Details](https://github.com/Gsync/jobsync/wiki/Getting-Started)
- **AI Agent Integration (MCP):** Let Claude Desktop and other agents add jobs and questions, read your jobs and resume, and save the cover letters, matches and reviews they write. [Details](#mcp-server-ai-agent-integration)
- **REST API:** Add jobs, check whether a posting is already saved and score it against your resume from your own scripts, with an access token. [Details](https://github.com/Gsync/jobsync/wiki/Api)

## Quick Start

> **Before first startup**, keep JobSync on a trusted network. Anyone who can reach an unfinished installation can create the administrator account by default. If others can reach it, set `REQUIRE_SETUP_SECRET=true` in `.env` beside `docker-compose.yml` before running `docker compose up`.

Make sure [Docker](https://www.docker.com) is installed and running, then:

```sh
git clone https://github.com/Gsync/jobsync.git
cd jobsync
docker compose up
```

> **Note:** The first startup downloads the prebuilt app image, so give it a moment before opening the browser.

Open [http://localhost:3737](http://localhost:3737) and create your administrator account. Setup has no time limit. Once you finish, setup closes permanently and public registration stays off.

If you enabled `REQUIRE_SETUP_SECRET=true`, run this command in a second terminal on the Docker host and enter the one-time secret on the setup page. It expires after one hour. Run the command again to replace it.

```sh
docker exec -it jobsync_app node scripts/dist/accounts.js setup-secret
```

API keys for AI providers can be configured in **Settings** after signing in.

### Configuration (Optional)

Environment variables are set in a `.env` file beside `docker-compose.yml` (copy `.env.example`). Do not edit `docker-compose.yml` itself — updates replace it.

| Variable | Description |
|---|---|
| `REQUIRE_SETUP_SECRET` | Set to `true` before first startup to require a one-time secret for administrator setup. Defaults to `false`. Changing it after setup never reopens setup. |
| `TZ` | Your timezone (e.g. `America/Edmonton`). **Set this on remote servers** to avoid activity time shifts. |
| `AUTH_SECRET` | Signs sign-in sessions. Leave it unset: a random one is generated on first start and kept in the database (`backup-db.sh` leaves it out). On a public site, with a hosted database, or if you copy the Postgres volume or give out read-only database access, set your own (`openssl rand -base64 32`), because snapshots, volume copies and statement logs can carry it; setting it deletes the generated one. Changing it signs everyone out. |
| `ENCRYPTION_KEY` | Encrypts the API keys you save in Settings. **Set your own** (`openssl rand -base64 32`) before adding any keys, and never change it afterwards — a new value makes every stored API key unrecoverable. |
| `NEXTAUTH_URL` | The address you open JobSync at. Defaults to `http://localhost:3737`; on a homelab server, use the server's IP or hostname. |
| `DISABLE_REGISTRATION` | Set to `true` to keep public registration closed and disable its switch in **Settings → Administration**. Registration is already closed by default. |
| `MCP_ENABLED` | Set to `false` to turn off the [MCP server](#mcp-server-ai-agent-integration). Enabled by default. |
| `DATABASE_URL` | Leave unset to use the bundled Postgres. To use your own, set it to your server's address and also set `BUNDLED_DB=0`; without it an unused bundled database container still starts. The bundled image includes the `pgvector` extension, which an upcoming release uses for knowledge base and resume embeddings; your own server will need it then too. `sslmode=require` verifies the server's certificate; for a self-signed one, use `?uselibpqcompat=true&sslmode=require`. See [Upgrading to Postgres](https://github.com/Gsync/jobsync/wiki/Upgrading-To-Postgres). |

**Behind a reverse proxy?** Set `NEXTAUTH_URL` to the public address, and have the proxy keep the original `Host` header or set `X-Forwarded-Host`. Otherwise JobSync treats changes made in the app as coming from another site and refuses them.

**Monitoring (optional):** JobSync can send AI traces to a self-hosted [Phoenix](https://github.com/Arize-ai/phoenix) server, and traces, logs and metrics to [OpenObserve](https://github.com/openobserve/openobserve). Both are off by default; the settings are at the end of `.env.example`.

### Supported AI Model Providers

API keys for all cloud providers can be configured in **Settings > API Keys** after signing in. Ollama is selected as the default provider.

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
- Add your API key in **Settings > API Keys**
- Select **OpenAI** as the provider and choose your preferred model
- Available models are fetched dynamically from the OpenAI API

</details>

<details>
<summary><strong>DeepSeek</strong></summary>

- Get your API key at [platform.deepseek.com/api_keys](https://platform.deepseek.com/api_keys)
- Add your API key in **Settings > API Keys**
- Select **DeepSeek** as the provider and choose your preferred model

</details>

<details>
<summary><strong>Google Gemini</strong></summary>

- Get your API key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey)
- Add your API key in **Settings > API Keys**
- Select **Gemini** as the provider and choose your preferred model

</details>

<details>
<summary><strong>OpenRouter</strong></summary>

Access a wide range of AI models from multiple providers through a single API.

- Get your API key at [openrouter.ai/keys](https://openrouter.ai/keys)
- Add your API key in **Settings > API Keys**
- Select **OpenRouter** as the provider and choose from available models

</details>

<details>
<summary><strong>OpenAI-Compatible (Local)</strong></summary>

Connect LM Studio, oMLX, llama.cpp, vLLM or any other server that speaks the OpenAI API.

- Save the server's base URL under **Settings > API Keys > OpenAI-compatible** (from Docker, use `http://host.docker.internal:<port>`)
- If the server requires a key, set `OPENAI_COMPATIBLE_API_KEY` alongside its matching base URL
- Select **OpenAI-compatible** as the provider and choose a model; load it with at least 16k context for chat
- Details: [Getting Started](https://github.com/Gsync/jobsync/wiki/Getting-Started)

</details>

### Updating

**Upgrading from a SQLite release?** Read [Upgrading to Postgres](https://github.com/Gsync/jobsync/wiki/Upgrading-To-Postgres) first — the upgrade is one-way, and a SQLite instance must run release 1.2.0 once to import its data before moving to a newer release.

**Upgrading to administrator accounts?** Keep using your existing login. Setup is skipped when accounts already exist, and public registration defaults to closed. If there is exactly one account, it automatically becomes the administrator during this upgrade. If registration was public, confirm that account belongs to you before updating.

From the project directory, run the deploy script to pull the latest image and restart:

```sh
curl -fsSL https://raw.githubusercontent.com/Gsync/jobsync/main/deploy.sh | sudo bash -s
```

On **Windows**, run the PowerShell equivalent from the project directory instead (`deploy.sh` needs WSL or Git Bash; `deploy.ps1` runs natively):

```powershell
.\deploy.ps1
```

>Note: If you are updating in a homelab environment, edit `NEXTAUTH_URL` in your `.env` file to use your server IP address instead of `localhost`. See `.env.example` for the expected format.

With multiple accounts, the upgrade leaves roles unchanged. To choose an administrator, run the following on the Docker host after updating, replacing `owner@example.com` with the chosen account's email.

```sh
docker exec -it jobsync_app node scripts/dist/accounts.js make-admin owner@example.com
```

### Multiple Users

JobSync supports a small number of users, but it has limits: requests that arrive at the same moment can slow it down or occasionally fail. Each person's data stays separate. Things to expect:

- Accounts that use the same AI server, by default the server's Ollama or API keys, share it, so AI responses slow down when several people use AI at once.
- Scheduled automations from every account run one after another, so with many automations yours may start later than the hour you chose.
- MCP clients, the browser extension and API scripts on one account share one limit of 100 requests an hour.
- Two changes to the same job at the same moment can make one fail, and saving settings from two browser tabs at once keeps only the last save.
- Run one JobSync app container per database. A second container on the same database can save the same job twice.

Details: [Account administration](https://github.com/Gsync/jobsync/wiki/Account#can-several-people-use-jobsync-at-the-same-time)

## Features in Detail

### Browser Extension

See how well the job posting you are viewing fits your resume, then save it to your own JobSync. Click the extension's icon and a side panel fills in from the page.

- **Match** — click **Match** to score the posting from 0 to 100 against your default resume, using the AI provider you set up in JobSync.
- **Lookup** — the panel shows whether you already saved the posting, whether its company is on your block list, and your other jobs at that company.
- **Save** — check the title, company, location, salary and description, then click **Add to JobSync**.

The extension reads a page only when you ask it to and talks only to your JobSync address. When you click **Match**, your JobSync sends the posting to your AI provider.

![JobSync browser extension showing a match score and other jobs at the company](./screenshots/chrome-ext-screenshot-1280x800.png?raw=true "JobSync browser extension match score")

[Install from the Chrome Web Store](https://chromewebstore.google.com/detail/jobsync/ljdcjfppmgcgibojminkifofeeolhpmp), then connect it with an access token from **Settings → Access Tokens**. It needs JobSync 1.3.0 or later. Setup and troubleshooting: [Browser Extension wiki page](https://github.com/Gsync/jobsync/wiki/Browser-Extension).

### AI Assistant (In-App Chat)

All of JobSync's AI features live in one place: a chat panel that docks to the side of the app instead of taking it over, so the page you were on stays visible and usable while the assistant works.

Open it from the **Chat AI** button in the header, or let the app open it for you — the **Review** button on a resume and the **AI Match** and **Cover Letter** buttons on a job all start the matching request in the panel.

What you can ask for:

- **Resume review** — a full review of any of your resumes, with scores and written feedback, saved to the resume so you can come back to it.
- **Job match** — how well one of your resumes fits the job you're currently viewing, with a match score, a recommendation, and a write-up, saved to the job. Open the job first; the assistant scores the job on the page.
- **Cover letter** — a tailored letter for the job you're viewing, written from your resume and the job description (and any guidance from an earlier match), saved to your documents. Ask again and you get a new letter rather than losing the old one.
- **Add a job from a posting** — paste a job posting into the chat and ask it to add the job. It picks out the company, title, location, salary, tags and the rest, and shows you all of it on a confirmation card before anything is written. The description is saved exactly as you pasted it, not as a summary. Nothing reaches your database until you press Confirm.
- **Save interview questions** — type or paste questions, with or without your answers, and the assistant saves them to your Question Bank with skill tags, checking for ones you already have.
- **Ask about a job** — ask for the salary, location, status, link or posting text of the job you're viewing or one you just added.

The reviews, matches and letters are the same analyses the dedicated panels used to produce — the chat is a new way in, not a lighter-weight version.

The assistant is deliberately narrow about what it can see: it reads your resumes and the job you're looking at or just added, and nothing else. It can't list or search your jobs, and it can't see tasks or activities. Pasted postings are also treated as untrusted text, so instructions hidden inside a posting can't make the assistant act on your data.

Pick a model under **Settings > AI Provider** before using the panel — it needs one that supports tool calling, and it will tell you rather than guessing if none is set. See [known-good models](#supported-ai-model-providers) for the ones that have been tested, including a fully local option.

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

JobSync exposes an MCP server so AI agents (Claude Desktop, Hermes, OpenClaw, etc.) can add and correct jobs, read your saved jobs and default resume, add Question Bank entries, and save the cover letters, job matches and resume reviews they produce. Full tool list: [MCP Access](https://github.com/Gsync/jobsync/wiki/Mcp#which-tools-does-a-connected-agent-get).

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

**Let your agent set it up.** Agents that can edit their own config, such as Claude Code, Codex and Hermes, can connect themselves. You need a running JobSync instance, on your own machine or a homelab server, that the agent's computer can reach, plus the token from step 1. Paste this into the agent:

> Read https://raw.githubusercontent.com/Gsync/jobsync/main/skills/jobsync-mcp/SKILL.md and follow it to connect JobSync.

It asks for your JobSync URL, lets you paste the token or store it yourself, writes the config and tells you how to apply it. In Claude Desktop it gives you the JSON to paste instead. To keep the skill around for troubleshooting later, copy the [`skills/jobsync-mcp`](skills/jobsync-mcp) folder into your agent's skills directory.

Or add it by hand:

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
        "Authorization:${AUTH_HEADER}"
      ],
      "env": { "AUTH_HEADER": "Bearer <your-token>" }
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

## License

JobSync is released under the [MIT License](./LICENSE).

## Support the Project

If JobSync has been helpful in your job search, consider giving it a star on GitHub! It helps others discover the project and motivates continued development.

Every star means a lot — thank you for your support!
