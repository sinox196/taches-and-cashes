// Génère meshcentral-data/config.json à partir des variables d'environnement.
// Réécrit à chaque démarrage : la configuration vit dans les variables du
// service Railway, pas dans le volume — modifier une variable puis redéployer
// suffit, il n'y a jamais de config.json à éditer à la main.
//
// Écrit en JavaScript (et non en heredoc shell) pour que les valeurs soient
// encodées en JSON correctement, quels que soient les caractères qu'elles
// contiennent.

const fs = require('fs');
const path = require('path');

const env = (name, fallback) => {
  const v = (process.env[name] || '').trim();
  if (v) return v;
  if (fallback !== undefined) return fallback;
  console.error(`[meshcentral] variable ${name} manquante`);
  process.exit(1);
};

// Nom d'hôte public, sans schéma ni port : celui que Railway a attribué au
// service (ou un domaine personnalisé pointé dessus).
const hostname = env('MC_HOSTNAME').replace(/^https?:\/\//, '').replace(/[:/].*$/, '');
// Même clé que MESHCENTRAL_LOGIN_KEY côté application : c'est elle qui permet
// à l'application de fabriquer des jetons de connexion que MeshCentral accepte.
const loginKey = env('MC_LOGIN_KEY');
if (!/^[0-9a-fA-F]{160}$/.test(loginKey)) {
  console.error('[meshcentral] MC_LOGIN_KEY doit faire 160 caractères hexadécimaux (openssl rand -hex 80)');
  process.exit(1);
}
// Origine(s) de l'application autorisées à afficher MeshCentral dans une
// iframe, séparées par des virgules (ex. https://app.taches-and-cash.com).
const appOrigins = env('MC_APP_ORIGIN')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const config = {
  $schema: 'https://raw.githubusercontent.com/Ylianst/MeshCentral/master/meshcentral-config-schema.json',
  settings: {
    cert: hostname,
    // Railway termine le TLS sur son edge et transmet en HTTP sur $PORT.
    port: Number(env('PORT', '8080')),
    tlsOffload: true,
    // Le conteneur n'est joignable que par l'edge Railway : ses en-têtes
    // X-Forwarded-* sont donc fiables (adresse IP réelle dans les journaux).
    trustedProxy: true,
    // Les agents et les navigateurs voient le service sur le port 443.
    aliasPort: 443,
    // Pas de serveur de redirection HTTP (80) ni de serveur Intel AMT (4433) :
    // Railway n'expose qu'un port, et l'edge redirige déjà HTTP vers HTTPS.
    redirPort: 0,
    mpsPort: 0,
    WANonly: true,
    selfUpdate: false,
    // Pings applicatifs pour qu'aucune connexion (agent ou navigateur) ne
    // reste muette assez longtemps pour être coupée par l'edge.
    agentPing: 30,
    browserPing: 30,
    loginCookieEncryptionKey: loginKey.toLowerCase(),
    allowedFramingOrigins: appOrigins,
    // La page MeshCentral est ouverte dans une iframe de l'application : son
    // cookie de session doit partir en contexte tiers (SameSite=None), ce qui
    // impose Secure. Derrière l'edge, MeshCentral ne pose Secure que sur les
    // requêtes que le proxy déclare HTTPS (X-Forwarded-Proto) — d'où
    // trustedProxy ci-dessus. Sans ces deux réglages, la page s'ouvre dans
    // l'iframe mais sa websocket est refusée (« Unable to perform
    // authentication »).
    sessionSameSite: 'none',
    sessionSecure: true,
  },
  domains: {
    '': {
      title: 'Tâches & Cash',
      title2: 'Écrans',
      // Aucun compte ne se crée depuis la page de connexion : les comptes des
      // cabinets sont créés par l'application, l'administrateur par l'entrée.
      newAccounts: false,
      // Imposé à toutes les sessions, quels que soient les réglages du groupe
      // ou de l'utilisateur : le collaborateur est notifié dès que son écran
      // est consulté, et une barre reste affichée pendant toute la session.
      userConsentFlags: {
        desktopnotify: true,
        terminalnotify: true,
        filenotify: true,
        desktopprivacybar: true,
      },
      // {0} = nom réel du compte qui consulte : l'application le crée avec le
      // nom du cabinet, donc la barre dit qui regarde, pas un identifiant.
      desktopPrivacyBarText: 'Votre écran est consulté par {0} — Tâches & Cash',
      // Le certificat que les agents voient est celui de l'edge Railway, pas
      // un certificat de MeshCentral : il est lu à cette adresse, et relu
      // automatiquement quand Railway le renouvelle.
      certUrl: `https://${hostname}:443/`,
    },
  },
};

const dataDir = path.join(__dirname, 'meshcentral-data');
fs.mkdirSync(dataDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, 'config.json'), JSON.stringify(config, null, 2));
console.log(`[meshcentral] config.json écrit pour ${hostname} (iframe autorisée pour ${appOrigins.join(', ') || 'aucune origine'})`);
