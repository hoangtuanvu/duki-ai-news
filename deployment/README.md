# Duki AI News — DigitalOcean Deployment Guide

Full production deployment for the Duki AI News stack on DigitalOcean.

## Architecture

```
Client (iOS / Android / Web / Chrome Extension)
    │
    ▼ HTTPS 443
┌──────────────────────────────────────────────────────┐
│  DigitalOcean Droplet  (Ubuntu 22.04, 4 GB RAM)      │
│                                                      │
│   Nginx (SSL termination + rate limiting)            │
│       │                                              │
│       ▼                                              │
│   FastAPI  ──► PostgreSQL + pgvector                 │
│                ──► Redis Stack (bloom + broker)      │
│                ──► MinIO (article snapshots)         │
│                ──► OpenAI API (external)             │
│                                                      │
│   Celery Worker  (ingestion + AI summaries)          │
│   Celery Beat    (scheduler — every 5 min)           │
│   Certbot        (Let's Encrypt auto-renew)          │
└──────────────────────────────────────────────────────┘
```

**Stack versions**
| Service     | Image                    | Notes                                 |
| ----------- | ------------------------ | ------------------------------------- |
| FastAPI     | python:3.11-slim         | uvicorn + async SQLAlchemy            |
| Nginx       | nginx:1.25-alpine        | SSL termination, rate limiting        |
| PostgreSQL  | pgvector/pgvector:pg16   | pgvector for semantic dedup           |
| Redis Stack | redis/redis-stack-server | Bloom filters + Celery broker         |
| MinIO       | minio/minio:latest       | S3-compatible article snapshots       |
| Certbot     | certbot/certbot:latest   | Let's Encrypt, auto-renews every 12 h |

---

## 1. Create a DigitalOcean Droplet

1. Go to [cloud.digitalocean.com](https://cloud.digitalocean.com/) → **Droplets → Create**.
2. Choose:
   - **Image**: Ubuntu 22.04 LTS
   - **Plan**: Basic, **$24/mo (4 GB RAM, 2 vCPU, 80 GB SSD)** — minimum recommended
   - **Datacenter**: Choose the region closest to your users
   - **Authentication**: SSH Key (add your public key)
3. Click **Create Droplet**.
4. Note the **Droplet IP** (e.g. `104.248.x.x`).

---

## 2. Point your domain to the Droplet

Create a DNS **A record** with your registrar or DigitalOcean DNS:

```
api.dukiai-news.com  →  A  →  <Droplet IP>
```

Wait for propagation (~5 min), verify with:
```bash
dig +short api.dukiai-news.com
```

---

## 3. Set up the server

SSH in and run the bootstrap commands:

```bash
ssh root@<Droplet IP>

# Install Docker & Docker Compose v2
apt-get update && apt-get install -y ca-certificates curl
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg \
    -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] \
  https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  | tee /etc/apt/sources.list.d/docker.list > /dev/null
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

# Verify
docker --version
docker compose version
```

---

## 4. Clone the repository & configure

```bash
git clone https://github.com/your-org/duki-ai-news.git /opt/duki-ai-news
cd /opt/duki-ai-news/deployment

# Create .env from the example
cp .env.example .env

# Generate a SECRET_KEY
openssl rand -hex 32

# Edit .env with your values
nano .env
```

**Required values to set in `.env`:**
| Variable              | How to get it                                         |
| --------------------- | ----------------------------------------------------- |
| `DOMAIN`              | `api.dukiai-news.com`                                 |
| `SECRET_KEY`          | `openssl rand -hex 32`                                |
| `POSTGRES_PASSWORD`   | Choose a strong password                              |
| `REDIS_PASSWORD`      | Choose a strong password                              |
| `MINIO_ROOT_PASSWORD` | Choose a strong password                              |
| `OPENAI_API_KEY`      | [platform.openai.com](https://platform.openai.com/)   |
| `SUMMARY_CACHE_VERSION` | Bump this value when summary prompts/models change so stale cached summaries are regenerated |
| `FRONTEND_ORIGINS`    | `https://dukiai-news.com,https://app.dukiai-news.com` |
| `FRONTEND_URL`        | `https://dukiai-news.com` (used in verification emails) |
| `SMTP_PASSWORD`       | Gmail App Password (if using SMTP fallback)            |
| `RETENTION_WEEKLY_DIGEST_HOUR` | Hour (0–23 UTC) to fire the weekly intelligence digest Celery task (default `11`) |
| `PREFERENCE_GRAPH_ENABLED` | `true` / `false` — enables preference-graph ranking signals from `010_add_preference_graph_v1.sql` |
| `ANALYTICS_WRITE_KEY` | Segment / PostHog write key for funnel event tracking (optional — leave blank to disable) |

> **Tip**: After editing, verify no `REPLACE_WITH_` placeholders remain:
> ```bash
> grep "REPLACE_WITH_" .env && echo "WARN: unfilled values!" || echo "OK"
> ```

---

## 5. Open firewall ports

```bash
ufw allow 22/tcp    # SSH
ufw allow 80/tcp    # HTTP (ACME challenge + redirect)
ufw allow 443/tcp   # HTTPS
ufw enable
```

> **MinIO console** (port 9001) is NOT opened publicly. Use an SSH tunnel to access it:
> ```bash
> ssh -L 9001:localhost:9001 root@<Droplet IP>
> # Then visit http://localhost:9001 in your browser
> ```

---

## 6. First-time deploy

```bash
chmod +x /opt/duki-ai-news/deployment/deploy.sh
cd /opt/duki-ai-news/deployment

# --init: obtains SSL cert, starts DB, creates MinIO bucket, brings up full stack
./deploy.sh --init
```

The script will:
1. Start Nginx on port 80 for the ACME challenge
2. Request an SSL cert from Let's Encrypt for `api.dukiai-news.com`
3. Reload Nginx with HTTPS config
4. Start and health-check PostgreSQL
5. Start MinIO and create the `duki-news` bucket
6. Bring up the full stack (`docker compose up -d`)

Verify everything is running:
```bash
docker compose -f docker-compose.prod.yml ps
curl https://api.dukiai-news.com/health
```

> **⚠️ SSL Bootstrap Issue** — If Nginx crashes on first run with
> `cannot load certificate … fullchain.pem: No such file or directory`,
> the cert doesn't exist yet and Nginx can't serve the ACME challenge.
> Fix with the standalone method:
> ```bash
> # Stop Nginx so certbot standalone can bind port 80
> docker compose -f docker-compose.prod.yml stop nginx
> docker run --rm -p 80:80 \
>     -v dukinews_certbot_conf:/etc/letsencrypt \
>     certbot/certbot certonly --standalone \
>     -d api.dukiai-news.com \
>     --email admin@dukiai-news.com \
>     --agree-tos --no-eff-email
> # Then restart
> docker compose -f docker-compose.prod.yml up -d nginx
> ```

---

## 7. Subsequent deploys

After pushing code changes:
```bash
cd /opt/duki-ai-news
git pull
./deployment/deploy.sh
```

This rebuilds the API image, restarts services, and reloads Nginx — zero-downtime rolling update.

---

## 8. Schema migrations

This project does **not** use Alembic. Production schema updates are applied via
versioned SQL files in `backend/migrations/` by `deployment/deploy.sh`.

`init_db()` in `backend/app/database.py` still contains legacy compatibility
`ALTER TABLE … ADD COLUMN IF NOT EXISTS` steps, but new changes should ship as
explicit SQL migration files.

**Changelog**
| Date | Change |
| ---------- | ------ |
| 2026-03-13 | `user_preferences.preferred_summary_language VARCHAR DEFAULT 'en'` — persists the user's chosen AI-summary language |
| 2026-03-27 | `summaries.prompt_template VARCHAR(128)` auto-added if missing; summary cache invalidation now controlled by `SUMMARY_CACHE_VERSION` |
| 2026-04-13 | `credit_adjustments` table added for admin credit-operation audit history (user/admin IDs, operation, balance before/after, reason, timestamp) |
| 2026-04-24 | `010_add_preference_graph_v1.sql` adds `objective`, `preferred_depth`, `trust_sensitivity`, `reading_time_budget`, `preferred_topics_v2` to `user_preferences` |
| 2026-04-24 | `011_add_retention_rule_tables.sql` adds `user_watchlists` and `retention_delivery_log` for weekly retention-loop delivery audits |
| 2026-04-24 | `012_add_relevance_event_log.sql` adds `user_relevance_events` for ranking-behavior signal logging and relevance blending |

To apply manually on a running production instance (e.g. `--init` was already run):
```bash
docker compose -f docker-compose.prod.yml exec postgres \
    psql -U dukinews -d dukinews -c \
    "ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS preferred_summary_language VARCHAR DEFAULT 'en';"

docker compose -f docker-compose.prod.yml exec postgres \
    psql -U dukinews -d dukinews -c \
    "CREATE TABLE IF NOT EXISTS credit_adjustments (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), user_id UUID NOT NULL, admin_user_id UUID NOT NULL, operation VARCHAR(16) NOT NULL, amount_delta INTEGER NOT NULL, balance_before INTEGER NOT NULL, balance_after INTEGER NOT NULL, reason TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());"
```
These schema updates are also applied automatically on the next `./deploy.sh`
restart because `init_db()` runs on every API boot.

To apply the new preference graph migration manually on a running production instance:
```bash
docker compose -f docker-compose.prod.yml exec -T postgres \
    psql -U dukinews -d dukinews < /app/backend/migrations/010_add_preference_graph_v1.sql
```

To apply the retention rule tables migration (011) manually:
```bash
docker compose -f docker-compose.prod.yml exec -T postgres \
    psql -U dukinews -d dukinews < /app/backend/migrations/011_add_retention_rule_tables.sql
```

To apply the relevance event log migration (012) manually:
```bash
docker compose -f docker-compose.prod.yml exec -T postgres \
    psql -U dukinews -d dukinews < /app/backend/migrations/012_add_relevance_event_log.sql
```

> All three migrations are idempotent (`CREATE TABLE IF NOT EXISTS`) — safe to re-run.

---

## Post-deploy smoke checklist

After every deploy, verify the following manually or in CI:

```bash
# 1. API health
curl -sf https://$DOMAIN/health | python3 -c "import sys,json; d=json.load(sys.stdin); assert d['status']=='healthy', d"

# 2. Guest digest preview (preference graph + ranking pipeline)
curl -sf "https://$DOMAIN/api/v1/public/digest-preview?interest=AI&purpose=work&limit=3" \
    | python3 -c "import sys,json; d=json.load(sys.stdin); assert len(d.get('cards',[]))>0, 'no cards'"

# 3. Celery beat schedule (weekly digest task registered)
docker compose -f docker-compose.prod.yml exec celery-worker \
    celery -A app.workers.ingestion_worker inspect registered \
    | grep send_weekly_intelligence_digest

# 4. Migration verification
docker compose -f docker-compose.prod.yml exec -T postgres \
    psql -U dukinews -d dukinews -c "\dt user_watchlists user_relevance_events" 2>&1 \
    | grep -E "user_watchlists|user_relevance_events"
```

Expected: all four commands succeed without errors.

---

## 9. SSL renewal

Certbot runs inside Docker and auto-renews every 12 hours. To force a renewal:
```bash
docker compose -f docker-compose.prod.yml exec certbot \
    certbot renew --webroot -w /var/www/certbot --quiet
docker compose -f docker-compose.prod.yml exec nginx nginx -s reload
```

---

## 10. Backups

### PostgreSQL backup
```bash
docker compose -f /opt/duki-ai-news/deployment/docker-compose.prod.yml exec -T postgres \
    pg_dump -U dukinews dukinews | gzip > backup_$(date +%Y%m%d_%H%M%S).sql.gz
```

Set up a daily cron:
```bash
crontab -e
# Add:
0 3 * * * cd /opt/duki-ai-news/deployment && docker compose -f docker-compose.prod.yml exec -T postgres \
    pg_dump -U dukinews dukinews | gzip > /opt/backups/db_$(date +\%Y\%m\%d).sql.gz
```

### MinIO backup (to DigitalOcean Spaces)
```bash
docker compose -f docker-compose.prod.yml exec minio \
    mc mirror /data s3/your-do-spaces-bucket/duki-news-backup/
```

---

## 11. Monitoring & Logs

## 12. Email Delivery Troubleshooting

If you see logs like:

```text
Gmail API auth failed (invalid_grant ...); falling back to SMTP
Failed to send verification email: timed out
```

Use this checklist:

1. Regenerate `GMAIL_REFRESH_TOKEN` with `scripts/get_gmail_token.py`, update `.env`, then restart `api`.
2. If Gmail API is not required, set `GMAIL_REFRESH_TOKEN=` (empty) to force SMTP only.
3. If SMTP on port `587` times out, switch to SSL mode by setting `SMTP_PORT=465`.
4. Verify `SMTP_USER` + `SMTP_PASSWORD` use a valid Gmail App Password.
5. Restart services after env updates:

```bash
docker compose -f docker-compose.prod.yml up -d --force-recreate api celery-worker celery-beat
```

```bash
# All service logs (follow)
docker compose -f docker-compose.prod.yml logs -f

# Per-service logs
docker compose -f docker-compose.prod.yml logs -f api
docker compose -f docker-compose.prod.yml logs -f celery-worker
docker compose -f docker-compose.prod.yml logs -f celery-beat
docker compose -f docker-compose.prod.yml logs -f nginx

# Resource usage
docker stats

# Disk usage
df -h
docker system df
```

### Celery Beat scheduling sanity check (email jobs)

Email digests, streak alerts, and weekly reports are triggered by `celery-beat`.
If `celery-beat` does not emit task logs each hour/day, restart it and verify logs:

```bash
docker compose -f docker-compose.prod.yml restart celery-beat
docker compose -f docker-compose.prod.yml logs -f celery-beat
```

If you ever mounted an old `backend/celerybeat-schedule` file from a previous machine,
remove it on the host and restart beat:

```bash
rm -f /opt/duki-ai-news/backend/celerybeat-schedule*
docker compose -f /opt/duki-ai-news/deployment/docker-compose.prod.yml restart celery-beat
```

---

## 12. Mobile App — App Store (iOS)

The mobile app is built with **Expo SDK** (React Native). Releases go through
**EAS Build** → **TestFlight** → **App Store review**.

### Prerequisites

| Requirement             | Details                                                        |
| ----------------------- | -------------------------------------------------------------- |
| Apple Developer account | [developer.apple.com](https://developer.apple.com/) — $99/year |
| EAS CLI                 | `npm install -g eas-cli`                                       |
| Expo account            | Free — [expo.dev](https://expo.dev/)                           |

### 11a. One-time setup

```bash
# Log in to Expo
eas login

# Link the project to your Expo account
cd mobile
eas init --id YOUR_EXPO_PROJECT_ID
```

**Create the app in App Store Connect** (if not done yet):
1. Go to [appstoreconnect.apple.com](https://appstoreconnect.apple.com/) → **My Apps → +**.
2. Bundle ID: `com.dukiai.news`, Name: **Duki News**, Primary language.
3. Save — note the **Apple ID** number (10 digits).

**Set the API base URL** in `mobile/services/api.ts`:
```ts
const BASE_URL = "https://api.dukiai-news.com";
```

**Fill in `mobile/eas.json`** (create if absent):
```json
{
  "submit": {
    "production": {
      "ios": {
        "appleId": "you@example.com",
        "ascAppId": "1234567890",
        "appleTeamId": "ABCDEF1234"
      }
    }
  }
}
```

### 11b. Build for TestFlight

```bash
cd mobile
npm install

# Build production IPA and upload to TestFlight
eas build --platform ios --profile production --auto-submit
```

Build takes ~10–20 minutes. Monitor at [expo.dev](https://expo.dev/accounts/YOUR_ACCOUNT/builds).

### 11c. TestFlight testing

1. **App Store Connect → TestFlight → Builds** — wait for Apple's automated review (~15–30 min).
2. Add **internal testers** (up to 100, no review) or share a **public TestFlight link**.

### 11d. Submit to the App Store

1. **App Store Connect → My Apps → Duki News → + Version**.
2. Select the tested TestFlight build.
3. Fill in: What's New, screenshots (6.7" + 5.5" required), description, keywords, category.
4. Submit for Review — typical review: **24–48 hours**.

### 11e. Over-the-air JS updates (no App Store review)

For JS-only changes (UI, bug fixes):
```bash
eas update --channel production --message "Fix feed scroll bug"
```

### 11f. EAS Secrets (sensitive config)

```bash
eas secret:create --scope project --name API_BASE_URL --value https://api.dukiai-news.com
eas secret:create --scope project --name GOOGLE_CLIENT_ID --value <your-google-client-id>
```

---

## 12. Web App — Serving at `dukiai-news.com`

The React/Vite web app is served as static files directly from Nginx on the same Droplet.

### 12a. Add DNS A records

In your registrar or DigitalOcean DNS:
```
dukiai-news.com      →  A  →  <Droplet IP>
www.dukiai-news.com  →  A  →  <Droplet IP>
```

Verify propagation:
```bash
dig +short dukiai-news.com
```

### 12b. Get a TLS cert for the root domain

```bash
# Stop Nginx so port 80 is free for standalone mode
docker compose -f /opt/duki-ai-news/deployment/docker-compose.prod.yml stop nginx

docker run --rm -p 80:80 \
    -v dukinews_certbot_conf:/etc/letsencrypt \
    certbot/certbot certonly --standalone \
    -d dukiai-news.com -d www.dukiai-news.com \
    --email admin@dukiai-news.com \
    --agree-tos --no-eff-email

docker compose -f /opt/duki-ai-news/deployment/docker-compose.prod.yml start nginx
```

### 12c. Build the web app on the Droplet

```bash
cd /opt/duki-ai-news/web
npm install
VITE_API_URL=https://api.dukiai-news.com npm run build
# outputs to web/dist/
```

### 12d. Mount `dist/` into Nginx

Add this volume to the `nginx` service in `docker-compose.prod.yml`:
```yaml
      - ../web/dist:/var/www/web:ro
```

### 12e. Add the web server block to `nginx/nginx.conf`

Append these two server blocks:
```nginx
# ── HTTP → HTTPS redirect for root domain ──────────────────────────────────
server {
    listen 80;
    server_name dukiai-news.com www.dukiai-news.com;

    location /.well-known/acme-challenge/ {
        root /var/www/certbot;
    }
    location / {
        return 301 https://dukiai-news.com$request_uri;
    }
}

# ── HTTPS Web App (React SPA) ─────────────────────────────────────────────
server {
    listen 443 ssl;
    http2 on;
    server_name dukiai-news.com www.dukiai-news.com;

    ssl_certificate     /etc/letsencrypt/live/dukiai-news.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/dukiai-news.com/privkey.pem;
    include             /etc/nginx/options-ssl-nginx.conf;

    add_header Strict-Transport-Security "max-age=63072000; includeSubDomains; preload" always;
    add_header X-Frame-Options          "SAMEORIGIN" always;
    add_header X-Content-Type-Options   "nosniff" always;

    root /var/www/web;
    index index.html;

    # SPA fallback — all routes serve index.html
    location / {
        try_files $uri $uri/ /index.html;
    }

    # Cache static assets aggressively
    location ~* \.(js|css|png|jpg|jpeg|gif|svg|ico|woff2?)$ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }
}
```

### 12f. Reload Nginx

```bash
docker compose -f /opt/duki-ai-news/deployment/docker-compose.prod.yml up -d nginx
docker compose -f /opt/duki-ai-news/deployment/docker-compose.prod.yml exec nginx nginx -s reload
```

Visit `https://dukiai-news.com` — React app served, API calls go to `https://api.dukiai-news.com`.

### Subsequent web deploys

```bash
cd /opt/duki-ai-news
git pull
cd web && VITE_API_URL=https://api.dukiai-news.com npm run build
docker compose -f ../deployment/docker-compose.prod.yml exec nginx nginx -s reload
```

---

## Useful commands

```bash
COMPOSE="docker compose -f /opt/duki-ai-news/deployment/docker-compose.prod.yml"

$COMPOSE ps                        # service status
$COMPOSE logs -f api               # stream API logs
$COMPOSE logs -f celery-worker     # stream Celery logs
$COMPOSE logs -f nginx             # stream Nginx logs
$COMPOSE exec api bash             # shell into API container
$COMPOSE exec postgres psql -U dukinews dukinews  # psql shell
$COMPOSE down                      # stop everything
$COMPOSE up -d --remove-orphans    # start / update everything
```

---

## Troubleshooting

### 502 Bad Gateway

502 means Nginx is up and SSL is working but FastAPI is down or not responding.

```bash
# 1. Check container status
docker compose -f docker-compose.prod.yml ps

# 2. Check API crash reason (most useful)
docker compose -f docker-compose.prod.yml logs api --tail=50

# 3. Test FastAPI directly inside the container
docker compose -f docker-compose.prod.yml exec api curl -s http://localhost:8000/health

# 4. Check dependencies are healthy
docker compose -f docker-compose.prod.yml logs postgres --tail=20
docker compose -f docker-compose.prod.yml logs redis --tail=20
```

| Symptom in logs | Fix |
|---|---|
| `could not connect to server` on Postgres | `docker compose up -d postgres`, wait, then `restart api` |
| `password authentication failed` | `POSTGRES_PASSWORD` mismatch — see **Changing the PostgreSQL password** above |
| `REPLACE_WITH_` in error | `.env` has unfilled placeholders — `grep REPLACE_WITH_ .env` |
| `ModuleNotFoundError` | Image stale — `docker compose build --no-cache api && docker compose up -d api` |
| Container keeps restarting | `docker compose logs api --tail=100` for crash traceback |

### Health check fails after deploy
```bash
# Check API logs for startup errors
docker compose -f docker-compose.prod.yml logs api --tail=50

# Check if port 8000 is up inside the container
docker compose -f docker-compose.prod.yml exec api curl -s http://localhost:8000/health
```

### PostgreSQL migration issues
The `init-db.sql` runs automatically on first container start. If the DB already exists,
it won't re-run. To reset (⚠️ destructive):
```bash
docker compose -f docker-compose.prod.yml down -v   # drops all volumes
docker compose -f docker-compose.prod.yml up -d postgres
```

### Changing the PostgreSQL password

Updating `POSTGRES_PASSWORD` in `.env` does **not** change the password already stored in the
data volume — you must also update it inside the running database.

**1. Edit `.env`** — change `POSTGRES_PASSWORD` and update `DATABASE_URL` to match:
```bash
nano /opt/duki-ai-news/deployment/.env
```

**2. Change the password inside Postgres:**
```bash
docker compose -f docker-compose.prod.yml exec postgres \
    psql -U dukinews -c "ALTER USER dukinews PASSWORD 'your-new-password';"
```

**3. Restart the API and Celery workers** to reconnect with the new `DATABASE_URL`:
```bash
docker compose -f docker-compose.prod.yml restart api celery-worker celery-beat
```

**4. Verify:**
```bash
curl https://api.dukiai-news.com/health
# expect: {"status":"healthy"}
```

> **Note**: `POSTGRES_PASSWORD` in the compose file only takes effect on **first init** when
> the volume is empty. After that, Postgres ignores it — the password lives in the data volume.

### Celery worker not consuming tasks
```bash
docker compose -f docker-compose.prod.yml logs celery-worker --tail=30
# Common causes: REDIS_URL wrong, Redis password mismatch
# Verify Redis connectivity:
docker compose -f docker-compose.prod.yml exec celery-worker \
    python -c "import redis; r=redis.from_url('$REDIS_URL'); print(r.ping())"
```

### Out of disk space
```bash
df -h                       # check disk usage
docker system prune -f      # remove unused images/containers (safe)
docker system prune -af     # also remove all unused images (more aggressive)
```
