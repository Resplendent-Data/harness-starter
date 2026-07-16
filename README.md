# Custom AI Harness Starter

A deliberately small, batteries-included starting point for building domain-specific AI web
applications. The backend is FastAPI, the harness is LangChain's `create_agent`, and the frontend
is React with TanStack Router and shadcn/ui-style components.

The starter includes one deliberately narrow calculator tool to demonstrate the complete tool-call
path without choosing a customer domain. It also establishes the parts that are useful across
projects—streaming, authentication, user isolation, chat history, migrations, and a simple admin
page.

## Included

- FastAPI JSON API and production static-file host
- LangChain `create_agent` configured for OpenAI
- Optional LangSmith traces grouped into conversation threads
- Arithmetic-only demo calculator tool
- Token streaming over newline-delimited JSON (NDJSON)
- React 19, TypeScript, Vite, TanStack Router, and TanStack Query
- Vanilla shadcn/ui styling with Tailwind CSS
- Local username/password authentication with Argon2 hashes
- Server-side, revocable sessions stored as SHA-256 token hashes
- Admin-only user creation and password resets
- Per-user conversations and messages
- SQLite, an initial Alembic migration, and a checked-in seeded database
- Backend tests plus Python and TypeScript static checks

## Quick start

Requirements:

- Python 3.13+
- [uv](https://docs.astral.sh/uv/)
- Node.js 22+

Install the dependencies:

```bash
uv sync
npm install
cp .env.example .env
```

Add your OpenAI API key to `.env`:

```dotenv
OPENAI_API_KEY=your-key-here
```

Start the API in one terminal:

```bash
uv run uvicorn harness_app.main:app --reload
```

Start the frontend in another terminal:

```bash
npm run dev:web
```

Open [http://localhost:5173](http://localhost:5173) and use the seeded demo credentials:

```text
username: admin
password: changeme
```

The login and admin screens work without an OpenAI key. The key is only required when sending a
chat message.

> [!WARNING]
> The seeded credentials are intentionally public and are suitable only for a local demo. Change
> them before exposing the application to a network.

## Repository layout

```text
.
├── apps/
│   ├── api/
│   │   ├── data/app.db           Seeded SQLite database
│   │   ├── migrations/           Alembic database migrations
│   │   ├── scripts/seed.py       Idempotent admin seeder
│   │   ├── src/harness_app/      FastAPI and LangChain application
│   │   └── tests/                Backend behavior tests
│   └── web/                      React/Vite frontend
│       ├── src/components/ui/    shadcn/ui-style primitives
│       ├── src/routes/           TanStack file-based routes
│       └── src/lib/api.ts        API client and stream parser
├── package.json                  Frontend workspace commands
└── pyproject.toml                Python workspace configuration
```

The Vite development server proxies `/api` to FastAPI, so browser requests are same-origin. For a
single-process build, compile the frontend before starting FastAPI:

```bash
npm run build:web
uv run uvicorn harness_app.main:app --host 0.0.0.0 --port 8000
```

FastAPI then serves `apps/web/dist` and provides SPA route fallback. Open
[http://localhost:8000](http://localhost:8000).

## How chat streaming works

`POST /api/conversations/{id}/messages` returns `application/x-ndjson`. Each line is one event:

```json
{"type":"start","user_message":{"id":"...","role":"user"}}
{"type":"token","content":"Hello"}
{"type":"token","content":" there"}
{"type":"done","message":{"id":"...","role":"assistant","content":"Hello there"}}
```

The API stores the user's message before calling the model. It stores the assistant message only
after the model finishes successfully. The frontend reads the response stream incrementally and
updates the current assistant bubble for each token.

The streaming code follows LangChain's `stream_mode="messages"` interface. The small compatibility
adapter in `harness.py` keeps LangChain event parsing out of the web layer.

## Debugging chats with LangSmith

LangSmith tracing is optional and disabled by default. Create a
[LangSmith API key](https://docs.langchain.com/langsmith/create-account-api-key), then update `.env`
and restart the API:

```dotenv
LANGSMITH_TRACING=true
LANGSMITH_API_KEY=your-langsmith-key
LANGSMITH_PROJECT=harness-starter
```

For regional, self-hosted, or multi-workspace installations, also set `LANGSMITH_ENDPOINT` and
`LANGSMITH_WORKSPACE_ID`. The harness configures LangSmith programmatically, so values loaded by
`pydantic-settings` work without exporting them into the shell.

Each chat turn is traced as `chat_turn`. The SQLite conversation ID becomes LangSmith's
`thread_id`, so all turns from one chat appear together under the project's **Threads** tab. The
authenticated user's internal UUID is recorded as `app_user_id`; usernames, session tokens, and
passwords are never added as trace metadata. Run tags and metadata propagate to the agent, model,
and calculator child runs, making tool choices, latency, token usage, errors, inputs, and outputs
inspectable in one trace tree.

To give a trace to another LLM for debugging, use the download button in LangSmith's Messages view
to export the thread as Markdown. For structured analysis, install the separate
[LangSmith CLI](https://docs.langchain.com/langsmith/langsmith-cli) and export recent trace trees as
JSON:

```bash
langsmith trace list \
  --project harness-starter \
  --last-n-minutes 60 \
  --show-hierarchy \
  --full \
  -o traces.json
```

Inspect and redact exports before attaching them to another model. When tracing is enabled,
prompts, model responses, and tool inputs and outputs leave this application and are sent to the
configured LangSmith service. Keep tracing disabled for data that policy or regulation does not
allow you to send externally, or point `LANGSMITH_ENDPOINT` at an approved deployment.

## Customizing the harness

The intended presentation path is to start in `apps/api/src/harness_app/harness.py`:

```python
from harness_app.prompting import SYSTEM_PROMPT

self._agent = create_agent(
    model=ChatOpenAI(
        model=self.settings.openai_model,
        api_key=self.settings.openai_api_key,
        use_responses_api=True,
    ),
    tools=[calc],  # Replace or extend with domain-specific tools.
    system_prompt=SYSTEM_PROMPT,
    name="starter_assistant",
)
```

Good first customizations are:

1. Replace `SYSTEM_PROMPT` in `apps/api/src/harness_app/prompting.py` with customer-specific
   instructions.
2. Replace the calculator with one narrow, read-only domain tool.
3. Add request-scoped context containing the authenticated user's ID and permissions.
4. Enforce authorization inside every tool—not only in the prompt or frontend.
5. Add traces and evaluations for the domain's important workflows.

When tools are introduced, never accept a model-generated user ID as authorization. Resolve the
authenticated principal on the server and pass that trusted identity into the tool's execution
context. Every database query should apply ownership or permission filters before returning data.

## Data model and isolation

The initial migration creates:

- `users`: account, password hash, and admin/active flags
- `auth_sessions`: revocable session-token hashes and expiration times
- `conversations`: chat metadata owned by one user
- `messages`: ordered user and assistant messages belonging to a conversation

Conversation endpoints always filter on both conversation ID and the authenticated user's ID.
Administrators can manage accounts, but they do not receive an endpoint for browsing other users'
chat history.

Apply future migrations with:

```bash
uv run alembic -c apps/api/alembic.ini upgrade head
```

Re-run the idempotent seeder with:

```bash
uv run python apps/api/scripts/seed.py
```

To start with a clean local database, remove `apps/api/data/app.db`, run the migration, and then
run the seeder. Do not commit real customer data or active sessions.

## Configuration

The backend loads and validates environment variables with `pydantic-settings`. Values in the
process environment take precedence over the repo-level `.env` file.

| Variable | Default | Purpose |
| --- | --- | --- |
| `OPENAI_API_KEY` | none | Required for live model calls |
| `OPENAI_MODEL` | `gpt-5.6-luna` | OpenAI model used by `create_agent` |
| `LANGSMITH_TRACING` | `false` | Enable LangSmith tracing for agent runs |
| `LANGSMITH_API_KEY` | none | LangSmith credential required when tracing is enabled |
| `LANGSMITH_PROJECT` | `harness-starter` | Project that receives traces |
| `LANGSMITH_ENDPOINT` | `https://api.smith.langchain.com` | LangSmith cloud or self-hosted API URL |
| `LANGSMITH_WORKSPACE_ID` | none | Required when the API key spans multiple workspaces |
| `DATABASE_URL` | `sqlite:///apps/api/data/app.db` | SQLAlchemy database URL |
| `DEMO_ADMIN_USERNAME` | `admin` | Username created when no admin exists |
| `DEMO_ADMIN_PASSWORD` | `changeme` | Password used only when seeding that user |
| `SESSION_COOKIE_NAME` | `harness_session` | Name of the server-side session cookie |
| `SESSION_DAYS` | `7` | Session lifetime |
| `SECURE_COOKIES` | `false` | Set `true` behind HTTPS |
| `STATIC_DIR` | `apps/web/dist` | Compiled frontend directory served by FastAPI |
| `DEBUG` | `false` | Include upstream model error details in stream events |

Changing the demo password variable does not overwrite an existing user's password. Use the Users
screen, reset the database, or write an explicit credential rotation migration.

## Verification

```bash
uv run pytest
uv run ruff check .
uv run basedpyright
npm run typecheck:web
npm run build:web
```

The backend tests cover seeded login, admin-only user management, conversation isolation, token
streaming, persistence, and the missing-key error path.

## Before production use

This is a teaching starter, not a finished identity platform. Before deploying it for real users:

- replace the documented demo credential;
- terminate TLS and set `SECURE_COOKIES=true`;
- add rate limiting and login-attempt protections;
- add password rotation/recovery or connect the customer's identity provider;
- define backup, retention, and audit policies;
- review the system prompt and every tool against the customer's threat model;
- move from SQLite when the deployment will run multiple API processes or needs high write
  concurrency.

FastAPI exposes interactive API documentation at `/docs` while the server is running.
