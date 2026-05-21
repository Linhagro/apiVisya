#!/bin/bash
# =================================================================
# VISYA · Deploy seguro do backend pro Azure App Service
# =================================================================
# Uso: ./deploy.sh
# Pré-requisitos:
#   1. Azure CLI instalado e logado (`az login`)
#   2. Estar na raiz do projeto (onde está package.json)
# =================================================================

set -e  # para tudo em caso de erro

RESOURCE_GROUP="Linhagro"
APP_NAME="org-dash-api"
ZIP_NAME="deploy-$(date +%Y%m%d-%H%M%S).zip"

# Cores pro terminal
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

echo -e "${GREEN}=== VISYA · Deploy para Azure App Service ===${NC}"

# --- 1) Valida que está no diretório certo ---
if [ ! -f "package.json" ]; then
  echo -e "${RED}❌ package.json não encontrado. Rode esse script na raiz do projeto.${NC}"
  exit 1
fi

# --- 2) Valida que .deployment existe ---
if [ ! -f ".deployment" ]; then
  echo -e "${YELLOW}⚠ Arquivo .deployment não existe. Criando...${NC}"
  cat > .deployment <<EOF
[config]
SCM_DO_BUILD_DURING_DEPLOYMENT = true
EOF
fi

# --- 3) Limpa zips antigos ---
echo -e "${GREEN}🧹 Limpando zips antigos...${NC}"
rm -f deploy-*.zip 2>/dev/null || true

# --- 4) Cria o zip SEM node_modules (Oryx vai instalar no servidor) ---
echo -e "${GREEN}📦 Criando zip de deploy (${ZIP_NAME})...${NC}"
zip -r "$ZIP_NAME" . \
  -x "node_modules/*" \
  -x ".git/*" \
  -x ".env" \
  -x ".env.*" \
  -x "*.log" \
  -x "logs/*" \
  -x "deploy-*.zip" \
  -x ".vscode/*" \
  -x ".idea/*" \
  -x ".DS_Store"

echo -e "${GREEN}✓ Zip criado.${NC}"
echo "Tamanho: $(du -h "$ZIP_NAME" | cut -f1)"

# --- 5) Garante que SCM_DO_BUILD_DURING_DEPLOYMENT=true no Azure ---
echo -e "${GREEN}⚙ Confirmando SCM_DO_BUILD_DURING_DEPLOYMENT=true no Azure...${NC}"
az webapp config appsettings set \
  --resource-group "$RESOURCE_GROUP" \
  --name "$APP_NAME" \
  --settings SCM_DO_BUILD_DURING_DEPLOYMENT=true ENABLE_ORYX_BUILD=true WEBSITE_RUN_FROM_PACKAGE=0 \
  --output none

# --- 6) Faz o deploy ---
echo -e "${GREEN}🚀 Enviando para Azure (pode levar 3-5 min)...${NC}"
az webapp deploy \
  --resource-group "$RESOURCE_GROUP" \
  --name "$APP_NAME" \
  --src-path "$ZIP_NAME" \
  --type zip \
  --async false

# --- 7) Limpa o zip ---
echo -e "${GREEN}🧹 Removendo zip local...${NC}"
rm -f "$ZIP_NAME"

# --- 8) Aguarda boot e testa healthcheck ---
echo -e "${GREEN}⏳ Aguardando aplicação reiniciar (30s)...${NC}"
sleep 30

URL="https://${APP_NAME}-e4epa4anfpguandz.canadacentral-01.azurewebsites.net/api/v1/ping"
echo -e "${GREEN}🔎 Testando: ${URL}${NC}"
if curl -sf -o /dev/null -w "HTTP %{http_code}" "$URL"; then
  echo ""
  echo -e "${GREEN}✅ Deploy concluído com sucesso!${NC}"
else
  echo ""
  echo -e "${YELLOW}⚠ Não consegui validar o ping. Verifique os logs:${NC}"
  echo "   az webapp log tail --resource-group $RESOURCE_GROUP --name $APP_NAME"
fi