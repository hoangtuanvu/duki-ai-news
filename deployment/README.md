# Duki AI News — Production Deployment

## Prerequisites
- Ubuntu 22.04 VPS (DigitalOcean, AWS, etc.) — 4 GB RAM, 2+ vCPU recommended
- Docker + Docker Compose v2
- Domain pointed to server IP (A record for `api.dukinews.com`)

## First-time setup
```bash
cp .env.example .env
nano .env                # Fill in all values
chmod +x deploy.sh
./deploy.sh --init       # SSL cert, DB init, full stack start
```

## Subsequent deploys
```bash
./deploy.sh
```

## Architecture
```
Internet → Nginx (SSL/rate-limit) → FastAPI API (:8000)
                                  → Celery Worker (ingestion/summaries)
                                  → Celery Beat (scheduler)
           PostgreSQL + pgvector  ← async DB
           Redis Stack            ← bloom filters + Celery broker  
           MinIO                  ← article snapshots
```

## Useful commands
```bash
docker compose -f docker-compose.prod.yml logs -f api
docker compose -f docker-compose.prod.yml logs -f celery-worker
docker compose -f docker-compose.prod.yml exec api bash
docker compose -f docker-compose.prod.yml down
```
