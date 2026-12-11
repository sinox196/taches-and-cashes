# Serveur MeshCentral pour la page « Écrans » de Tâches & Cash.
# Service Railway à part : Root Directory = meshcentral, volume monté sur
# /opt/meshcentral/meshcentral-data. Voir DEPLOY.md.
# MeshCentral 1.3.2 exige Node >= 22.21.1 (champ "engines" du paquet).
FROM node:22-bookworm-slim

WORKDIR /opt/meshcentral

# Version figée : l'intégration (jetons, commandes de contrôle, liens) a été
# écrite et vérifiée contre celle-ci. selfUpdate est désactivé dans la config ;
# on monte de version en changeant ce numéro, puis en revérifiant.
RUN npm install --omit=dev --no-audit --no-fund --save-exact meshcentral@1.3.2 \
 && npm cache clean --force

COPY make-config.js entrypoint.sh ./
RUN chmod +x entrypoint.sh

ENV NODE_ENV=production
EXPOSE 8080
CMD ["./entrypoint.sh"]
