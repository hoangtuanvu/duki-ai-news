#!/bin/bash

# Duki AI News - Development Script
# Starts all development services
# Usage: ./scripts/dev.sh [--ios|--android|--web|--backend-only]

set -e

PLATFORM=""
BACKEND_ONLY=false

case "$1" in
    --ios)
        PLATFORM="ios"
        ;;
    --android)
        PLATFORM="android"
        ;;
    --web)
        PLATFORM="web"
        ;;
    --backend-only)
        BACKEND_ONLY=true
        ;;
esac

cleanup_ports() {
    echo "🧹 Cleaning up ports..."
    lsof -ti:8081 2>/dev/null | xargs kill -9 2>/dev/null || true
    lsof -ti:8000 2>/dev/null | xargs kill -9 2>/dev/null || true
    lsof -ti:5173 2>/dev/null | xargs kill -9 2>/dev/null || true
    pkill -f "expo start" 2>/dev/null || true
    pkill -f "node.*metro" 2>/dev/null || true
    sleep 1
}

echo "🚀 Starting Duki AI News Development Environment"
echo "================================================="
echo ""

cleanup_ports

GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
NC='\033[0m'

# Start Docker services
echo "📦 Starting Docker services..."
docker-compose up -d

echo ""
echo "⏳ Waiting for services to be ready..."
sleep 5

if docker ps | grep -q "duki-news-postgres"; then
    echo -e "${GREEN}✅ PostgreSQL: Running on port 5432${NC}"
else
    echo -e "${YELLOW}⚠️  PostgreSQL: Not running${NC}"
fi

if docker ps | grep -q "duki-news-redis"; then
    echo -e "${GREEN}✅ Redis: Running on port 6379${NC}"
else
    echo -e "${YELLOW}⚠️  Redis: Not running${NC}"
fi

if docker ps | grep -q "duki-news-minio"; then
    echo -e "${GREEN}✅ MinIO: Running on port 9000 (Console: 9001)${NC}"
else
    echo -e "${YELLOW}⚠️  MinIO: Not running${NC}"
fi

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
echo "🔧 Starting Backend (FastAPI)..."
echo ""

cd backend
source venv/bin/activate

if [ ! -f ".env" ]; then
    echo -e "${YELLOW}⚠️  Warning: backend/.env not found. Using .env.example${NC}"
    cp .env.example .env
fi

echo "Starting backend on http://localhost:8000..."
uvicorn app.main:app --reload --port 8000 &
BACKEND_PID=$!
cd ..

sleep 3

# Start Web App (unless backend-only or mobile-specific)
if [ "$BACKEND_ONLY" = false ] && [ "$PLATFORM" != "ios" ] && [ "$PLATFORM" != "android" ]; then
    echo ""
    echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
    echo ""
    echo "🌐 Starting Web App (Vite)..."
    echo ""
    (cd web && npm run dev) &
    WEB_PID=$!
else
    WEB_PID=""
fi

# Start Mobile App
if [ "$BACKEND_ONLY" = false ] && [ "$PLATFORM" != "web" ]; then
    echo ""
    echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
    echo ""
    echo "📱 Starting Mobile App (Expo)..."
    echo ""

    ulimit -n 10240

    if [ -d "mobile/.expo" ]; then
        rm -rf mobile/.expo mobile/node_modules/.cache
        echo "Cleared Expo cache"
    fi

    if [ -n "$PLATFORM" ] && [ "$PLATFORM" != "web" ]; then
        echo "Opening $PLATFORM simulator..."
        (cd mobile && npx expo start --clear --$PLATFORM) &
    else
        (cd mobile && npx expo start --clear) &
    fi
    MOBILE_PID=$!
else
    MOBILE_PID=""
fi

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
echo -e "${GREEN}✅ All services started successfully!${NC}"
echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
echo "📊 Service URLs:"
echo ""
echo "  🔧 Backend:  ${BLUE}http://localhost:8000${NC}"
echo "  📚 API Docs: ${BLUE}http://localhost:8000/docs${NC}"
if [ -n "$WEB_PID" ]; then
    echo "  🌐 Web App:  ${BLUE}http://localhost:5173${NC}"
fi
if [ -n "$MOBILE_PID" ]; then
    echo "  📱 Mobile:   Open Expo Go and scan QR code"
fi
echo "  🗄️  MinIO:   ${BLUE}http://localhost:9001${NC} (minioadmin/minioadmin)"
echo ""
echo "🛑 To stop all services: Press Ctrl+C"
echo ""

final_cleanup() {
    echo ""
    echo "🛑 Stopping services..."
    [ -n "$BACKEND_PID" ] && kill $BACKEND_PID 2>/dev/null || true
    [ -n "$MOBILE_PID" ] && kill $MOBILE_PID 2>/dev/null || true
    [ -n "$WEB_PID" ] && kill $WEB_PID 2>/dev/null || true
    cleanup_ports
    echo "👋 All services stopped."
    exit 0
}

trap final_cleanup INT TERM

wait
