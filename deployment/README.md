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
| `FRONTEND_ORIGINS`    | `https://dukiai-news.com,https://app.dukiai-news.com` |
| `SMTP_PASSWORD`       | Resend API key — [resend.com](https://resend.com/)    |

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

## 8. SSL renewal

Certbot runs inside Docker and auto-renews every 12 hours. To force a renewal:
```bash
docker compose -f docker-compose.prod.yml exec certbot \
    certbot renew --webroot -w /var/www/certbot --quiet
docker compose -f docker-compose.prod.yml exec nginx nginx -s reload
```

---

## 9. Backups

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

## 10. Monitoring & Logs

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

---

## 11. Mobile App — App Store (iOS)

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

## 12. Web App — Vite / React (optional CDN deploy)

The web app at `web/` can be deployed to DigitalOcean App Platform or any static host:

```bash
cd web
npm install
npm run build        # outputs to web/dist/

# Deploy dist/ to DigitalOcean App Platform, Vercel, or Nginx static dir
```

Or serve it from the same Droplet by adding a static Nginx block for `dukiai-news.com`
pointing to the built `dist/` directory.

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
