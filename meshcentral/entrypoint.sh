#!/bin/sh
# Démarrage du serveur MeshCentral (service Railway séparé de l'application).
#
# 1. Régénère config.json depuis les variables d'environnement.
# 2. Au tout premier démarrage (volume vide), crée le compte d'administration
#    que l'application utilise pour piloter MeshCentral.
# 3. Lance MeshCentral au premier plan.
set -eu
cd /opt/meshcentral

node make-config.js

ADMIN_USER="$(printf '%s' "${MC_ADMIN_USER:-tcadmin}" | tr '[:upper:]' '[:lower:]')"
MARKER="meshcentral-data/.tc-admin-${ADMIN_USER}"

if [ ! -f "$MARKER" ]; then
  # Sans MC_ADMIN_PASS, mot de passe aléatoire jamais affiché : l'application
  # se connecte par jeton (MC_LOGIN_KEY) et n'en a pas besoin. Le définir
  # n'est utile que pour ouvrir soi-même la console MeshCentral.
  PASS="${MC_ADMIN_PASS:-$(node -e "process.stdout.write(require('crypto').randomBytes(24).toString('base64url'))")}"
  node node_modules/meshcentral --createaccount "$ADMIN_USER" --pass "$PASS" --name "Tâches & Cash"
  node node_modules/meshcentral --adminaccount "$ADMIN_USER"
  touch "$MARKER"
  echo "[meshcentral] compte d'administration « $ADMIN_USER » créé"
fi

exec node node_modules/meshcentral
