#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
#  Duki AI News — Production Deploy Script
#  Usage: ./deploy.sh [--init]
#    --init  First-time setup: obtain SSL cert, create DB, run migrations
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COMPOSE="docker compose -f $SCRIPT_DIR/docker-compose.prod.yml"

# ── Colours ────────────────────────────────────────────────────────────────────
GREEN="\033[0;32m"; YELLOW="\033[1;33m"; RED="\033[0;31m"; NC="\033[0m"
info()  { echo -e "${GREEN}[deploy]${NC} $*"; }
warn()  { echo -e "${YELLOW}[warn]${NC}  $*"; }
error() { echo -e "${RED}[error]${NC} $*"; exit 1; }

# ── Preflight checks ──────────────────────────────────────────────────────────
[[ -f "$SCRIPT_DIR/.env" ]] || error ".env not found. Copy .env.example → .env and fill in values."
source "$SCRIPT_DIR/.env"
[[ -z "${DOMAIN:-}" ]]           && error "DOMAIN is not set in .env"
[[ -z "${SECRET_KEY:-}" ]]       && error "SECRET_KEY is not set in .env"
[[ -z "${POSTGRES_PASSWORD:-}" ]] && error "POSTGRES_PASSWORD is not set in .env"

if [[ -z "${FRONTEND_URL:-}" ]]; then
    warn "FRONTEND_URL is not set. Backend will default to localhost links in emails. Set FRONTEND_URL=https://dukiai-news.com"
elif [[ "${FRONTEND_URL}" == *"localhost"* ]]; then
    warn "FRONTEND_URL is set to localhost (${FRONTEND_URL}). Verification emails will point to localhost."
fi

command -v docker >/dev/null 2>&1 || error "Docker is not installed."
docker compose version >/dev/null 2>&1 || error "Docker Compose plugin v2 is not installed."

INIT_MODE=false
if [[ "${1:-}" == "--init" ]]; then INIT_MODE=true; fi

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
#  FIRST-TIME INIT
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
if [[ "$INIT_MODE" == true ]]; then
    info "=== First-time initialisation ==="

    # Start only Nginx on port 80 for ACME challenge (no SSL yet)
    info "Starting Nginx (HTTP only) for ACME challenge..."
    $COMPOSE up -d nginx
    sleep 3

    # Obtain cert for API domain
    info "Requesting SSL certificate for $DOMAIN..."
    docker run --rm \
        -v "$(docker volume ls -q | grep certbot_conf):/etc/letsencrypt" \
        -v "$(docker volume ls -q | grep certbot_www):/var/www/certbot" \
        certbot/certbot certonly \
        --webroot -w /var/www/certbot \
        -d "$DOMAIN" \
        --email "${EMAIL_FROM:-admin@$DOMAIN}" \
        --agree-tos --no-eff-email \
        || warn "Certbot failed for $DOMAIN — check DNS and try again."

    # Obtain cert for web frontend domain
    if [[ -n "${WEB_DOMAIN:-}" ]]; then
        info "Requesting SSL certificate for $WEB_DOMAIN..."
        docker run --rm \
            -v "$(docker volume ls -q | grep certbot_conf):/etc/letsencrypt" \
            -v "$(docker volume ls -q | grep certbot_www):/var/www/certbot" \
            certbot/certbot certonly \
            --webroot -w /var/www/certbot \
            -d "$WEB_DOMAIN" -d "www.$WEB_DOMAIN" \
            --email "${EMAIL_FROM:-admin@$DOMAIN}" \
            --agree-tos --no-eff-email \
            || warn "Certbot failed for $WEB_DOMAIN — check DNS and try again."
    fi

    # Swap to full HTTPS config
    info "Reloading Nginx with HTTPS config..."
    $COMPOSE exec nginx nginx -s reload 2>/dev/null || true

    # Start database
    info "Starting PostgreSQL..."
    $COMPOSE up -d postgres
    info "Waiting for Postgres to be healthy..."
    until $COMPOSE exec -T postgres pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB" >/dev/null 2>&1; do
        sleep 2
    done

    # Start MinIO and create bucket
    info "Starting MinIO..."
    $COMPOSE up -d minio
    sleep 5
    INTERNAL_NET=$($COMPOSE network ls --format '{{.Name}}' 2>/dev/null | grep internal || docker network ls --format '{{.Name}}' | grep -E "deployment_internal|dukinews_internal" | head -1)
    if [[ -z "$INTERNAL_NET" ]]; then
        # Bring up all services briefly so the network is created, then try again
        $COMPOSE up -d --remove-orphans
        sleep 3
        INTERNAL_NET=$(docker network ls --format '{{.Name}}' | grep -E "_internal" | head -1)
    fi
    info "Using network: $INTERNAL_NET"
    docker run --rm --network "$INTERNAL_NET" \
        minio/mc:latest \
        sh -c "mc alias set local http://minio:9000 '$MINIO_ROOT_USER' '$MINIO_ROOT_PASSWORD' \
               && (mc ls local/$MINIO_BUCKET_NAME 2>/dev/null || mc mb local/$MINIO_BUCKET_NAME) \
               && mc anonymous set download local/$MINIO_BUCKET_NAME/public" \
        || warn "MinIO bucket setup failed — create '$MINIO_BUCKET_NAME' manually in the MinIO console."

    info "Init complete — starting full stack..."
fi

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
#  REGULAR DEPLOY (also runs after --init)
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

info "Pulling latest images..."
$COMPOSE pull --ignore-buildable 2>/dev/null || true

info "Building web frontend..."
(cd "$SCRIPT_DIR/../web" && npm ci --prefer-offline && npm run build) || error "Web build failed."

info "Building backend images (api, celery-worker, celery-beat)..."
$COMPOSE build --no-cache api celery-worker celery-beat

info "Bringing up all services..."
$COMPOSE up -d --remove-orphans --force-recreate api celery-worker celery-beat
$COMPOSE up -d --remove-orphans

info "Running database migrations..."
until $COMPOSE exec -T postgres pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB" >/dev/null 2>&1; do
    sleep 2
done
for migration in "$SCRIPT_DIR/../backend/migrations/"*.sql; do
    [[ -f "$migration" ]] || continue
    info "  Applying $(basename "$migration")..."
    PGPASSWORD="$POSTGRES_PASSWORD" $COMPOSE exec -T -e PGPASSWORD="$POSTGRES_PASSWORD" postgres \
        psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" < "$migration" \
        || warn "Migration $(basename "$migration") reported an issue (may be safe to ignore if already applied)."
done

info "Restarting Celery workers to pick up new task schedule..."
$COMPOSE restart celery-worker celery-beat 2>/dev/null || true

info "Reloading Nginx..."
$COMPOSE exec -T nginx nginx -s reload 2>/dev/null || true

info "Verifying health..."
sleep 5
$COMPOSE ps

HEALTH=$(curl -sf "http://localhost/health" | grep -c '"status":"healthy"' || true)
if [[ "$HEALTH" == "1" ]]; then
    info "✓ API health check passed."
else
    warn "Health check may have failed — check: curl http://localhost/health"
fi

info "=== Deploy complete ==="
info "    API:       https://$DOMAIN"
info "    MinIO UI:  http://<droplet-ip>:9001  (firewall: allow only your IP)"
echo ""
info "Useful commands:"
echo "  $COMPOSE logs -f api              # stream API logs"
echo "  $COMPOSE logs -f celery-worker    # stream Celery logs"
echo "  $COMPOSE logs -f nginx            # stream Nginx logs"
echo "  $COMPOSE down                     # stop everything"
echo "  $COMPOSE exec api bash            # shell into API container"
