#!/bin/bash

# Duki AI News - Setup Script
# This script sets up the development environment

set -e

echo "🛠️  Duki AI News - Development Setup"
echo "====================================="
echo ""

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

# Check prerequisites
echo "📋 Checking prerequisites..."

if ! command -v node &> /dev/null; then
    echo -e "${RED}❌ Node.js not found${NC}"
    echo "Install with: brew install node"
    exit 1
fi
echo -e "${GREEN}✅ Node.js $(node --version)${NC}"

if ! command -v python3 &> /dev/null; then
    echo -e "${RED}❌ Python3 not found${NC}"
    echo "Install with: brew install python@3.11"
    exit 1
fi
echo -e "${GREEN}✅ Python $(python3 --version)${NC}"

if ! command -v docker &> /dev/null; then
    echo -e "${RED}❌ Docker not found${NC}"
    echo "Install Docker Desktop from: https://www.docker.com/products/docker-desktop"
    exit 1
fi
echo -e "${GREEN}✅ Docker $(docker --version)${NC}"

if ! command -v watchman &> /dev/null; then
    echo -e "${YELLOW}⚠️  Watchman not found (recommended for React Native)${NC}"
    echo "   Install with: brew install watchman"
else
    echo -e "${GREEN}✅ Watchman $(watchman --version | head -1)${NC}"
fi

echo ""
echo "📦 Installing dependencies..."
echo ""

# Backend setup
echo "🔧 Setting up Backend..."
cd backend

if [ ! -d "venv" ]; then
    python3 -m venv venv
    echo -e "${GREEN}✅ Created Python virtual environment${NC}"
fi

source venv/bin/activate
pip install --quiet --upgrade pip
pip install --quiet -r requirements.txt
echo -e "${GREEN}✅ Installed Python dependencies${NC}"

if [ ! -f ".env" ]; then
    cp .env.example .env
    echo -e "${YELLOW}⚠️  Created .env file - Please add your OPENAI_API_KEY${NC}"
fi

cd ..

# Mobile setup
echo ""
echo "📱 Setting up Mobile..."
cd mobile

if [ ! -d "node_modules" ]; then
    echo "Installing with --legacy-peer-deps..."
    npm install --legacy-peer-deps
    echo -e "${GREEN}✅ Installed mobile dependencies${NC}"
else
    echo -e "${GREEN}✅ Mobile dependencies already installed${NC}"
fi

if [ -d ".expo" ]; then
    rm -rf .expo
    echo -e "${GREEN}✅ Cleared Expo cache${NC}"
fi

cd ..

# Web setup
echo ""
echo "🌐 Setting up Web..."
cd web

if [ ! -d "node_modules" ]; then
    npm install
    echo -e "${GREEN}✅ Installed web dependencies${NC}"
else
    echo -e "${GREEN}✅ Web dependencies already installed${NC}"
fi

cd ..

# Start Docker services
echo ""
echo "🐳 Starting Docker services..."
docker-compose up -d

echo ""
echo "⏳ Waiting for services to be ready..."
sleep 10

if docker ps | grep -q "duki-news-postgres"; then
    echo -e "${GREEN}✅ PostgreSQL is running${NC}"
else
    echo -e "${RED}❌ PostgreSQL failed to start${NC}"
fi

if docker ps | grep -q "duki-news-redis"; then
    echo -e "${GREEN}✅ Redis is running${NC}"
else
    echo -e "${RED}❌ Redis failed to start${NC}"
fi

if docker ps | grep -q "duki-news-minio"; then
    echo -e "${GREEN}✅ MinIO is running${NC}"
else
    echo -e "${RED}❌ MinIO failed to start${NC}"
fi

echo ""
echo "✅ Setup complete!"
echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
echo "📝 Next steps:"
echo ""
echo "1. Add your OpenAI API key to backend/.env:"
echo "   ${YELLOW}nano backend/.env${NC}"
echo ""
echo "2. Install Expo Go on your device (optional):"
echo "   iOS: https://apps.apple.com/app/expo-go/id982107779"
echo "   Android: https://play.google.com/store/apps/details?id=host.exp.exponent"
echo ""
echo "3. Start the development environment:"
echo "   ${GREEN}./scripts/dev.sh --ios${NC}     # iOS simulator"
echo "   ${GREEN}./scripts/dev.sh --android${NC} # Android emulator"
echo "   ${GREEN}./scripts/dev.sh --web${NC}     # Web only"
echo "   ${GREEN}./scripts/dev.sh${NC}           # All services"
echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
