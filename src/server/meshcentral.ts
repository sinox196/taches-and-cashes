/**
 * MeshCentral — consultation de l'écran des collaborateurs par l'administrateur.
 *
 * MeshCentral est un **serveur à part** (voir [meshcentral/](../../meshcentral/)
 * et DEPLOY.md) : un agent installé par chaque collaborateur sur son poste s'y
 * connecte, et c'est lui qui transporte l'image de l'écran. Cette application
 * ne fait que trois choses :
 *
 *  1. **Cloisonner les cabinets.** Un seul serveur MeshCentral sert tous les
 *     cabinets, donc chaque cabinet a son propre groupe d'appareils
 *     (`tc-<companyId>`) et son propre compte MeshCentral, qui n'a de droits
 *     que sur ce groupe — et seulement en **visualisation** (`VIEW_RIGHTS`).
 *     L'iframe ouverte par l'administrateur d'un cabinet est connectée avec ce
 *     compte-là, jamais avec le compte d'administration du serveur : il ne
 *     peut pas naviguer jusqu'aux postes d'un autre cabinet.
 *  2. **Lister les postes du groupe**, pour les rattacher aux collaborateurs.
 *  3. **Fabriquer les liens** : lien d'installation de l'agent (invitation du
 *     groupe) et lien de consultation (connexion par jeton, valable une heure).
 *
 * La notification du collaborateur n'est **pas** décidée ici : elle est
 * imposée côté MeshCentral par `userConsentFlags` dans sa configuration
 * (notification + barre de connexion visible pendant toute la consultation),
 * qu'aucun appel de cette API ne peut retirer.
 *
 * Les formats (jeton `{u, a: 3}` chiffré AES-256-GCM avec la clé
 * `LoginCookieEncryptionKey`, `control.ashx?auth=`, `createmesh`,
 * `addmeshuser`, `nodes`, `createInviteLink`) sont ceux du code source de
 * MeshCentral 1.3.x (`meshcentral.js` `encodeCookie`, `webserver.js`,
 * `meshuser.js`, `meshctrl.js`).
 */
import crypto from 'crypto';
import WebSocket from 'ws';

const URL_ENV = () => (process.env.MESHCENTRAL_URL || '').trim().replace(/\/+$/, '');
const KEY_ENV = () => (process.env.MESHCENTRAL_LOGIN_KEY || '').trim();
const ADMIN_ENV = () => (process.env.MESHCENTRAL_ADMIN_USER || 'tcadmin').trim().toLowerCase();

/**
 * Droits du compte d'un cabinet sur son groupe — `meshctrl
 * AddUserToDeviceGroup` : contrôle à distance (8) **en lecture seule**
 * (256 = desktop view only), sans terminal (512), fichiers (1024), Intel AMT
 * (2048), registre (4194304) ni logiciels (8388608). Voir l'écran, rien d'autre.
 */
export const VIEW_RIGHTS = 8 | 256 | 512 | 1024 | 2048 | 4194304 | 8388608;

/** Vue « Bureau » de MeshCentral, et l'interface réduite à cette vue (en-tête, onglets, pied, titre, barre d'outils masqués). */
const DESKTOP_VIEWMODE = 11;
const HIDE_CHROME = 31;

export const meshEnabled = (): boolean => {
  const key = KEY_ENV();
  return /^https:\/\//.test(URL_ENV()) && /^[0-9a-fA-F]{160}$/.test(key);
};

/** L'origine publique du serveur MeshCentral, pour la page (iframe, liens). */
export const meshOrigin = (): string => URL_ENV();

/**
 * Un jeton de connexion MeshCentral pour `username` — exactement
 * `encodeCookie()` de MeshCentral : `iv(12) | tag(16) | AES-256-GCM(json)`,
 * clé = les 32 premiers octets de `LoginCookieEncryptionKey`, base64 avec
 * `+`→`@` et `/`→`$`. MeshCentral le refuse au-delà de 60 minutes.
 *
 * Pas d'option `once` (usage unique) : la page MeshCentral relit le
 * paramètre `?login=` dans plus d'un gestionnaire au chargement, et un jeton
 * déjà consommé ferait échouer l'ouverture. Le jeton ne quitte jamais la
 * réponse faite à l'administrateur du cabinet, et expire en une heure.
 */
export const meshLoginToken = (username: string): string => {
  const key = Buffer.from(KEY_ENV(), 'hex').subarray(0, 32);
  const payload = { u: `user//${username.toLowerCase()}`, a: 3, time: Math.floor(Date.now() / 1000) };
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const crypted = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), crypted]).toString('base64').replace(/\+/g, '@').replace(/\//g, '$');
};

const wsUrl = (username: string) =>
  `${URL_ENV().replace(/^http/, 'ws')}/control.ashx?auth=${encodeURIComponent(meshLoginToken(username))}`;

/**
 * Ouvre la websocket de contrôle avec le compte d'administration du serveur,
 * envoie les commandes une à une (chacune attend sa réponse par
 * `responseid`), puis ferme. 15 s maximum par appel : une console qui
 * attend un serveur injoignable doit dire « injoignable », pas tourner.
 */
async function withControl<T>(run: (send: (cmd: Record<string, unknown>) => Promise<any>) => Promise<T>): Promise<T> {
  const ws = new WebSocket(wsUrl(ADMIN_ENV()));
  const pending = new Map<string, (msg: any) => void>();
  let seq = 0;
  ws.on('message', (data) => {
    let msg: any;
    try { msg = JSON.parse(String(data)); } catch { return; }
    // `noauth` : le jeton est refusé (clé différente de celle du serveur, ou
    // compte d'administration inexistant).
    if (msg?.action === 'close') { ws.close(); return; }
    // La plupart des réponses portent `responseid` ; certaines (`meshes`)
    // seulement `tag`, d'où l'envoi des deux avec la même valeur.
    const key = msg?.responseid || msg?.tag;
    const done = key && pending.get(key);
    if (done) { pending.delete(key); done(msg); }
  });
  const timer = setTimeout(() => ws.terminate(), 15000);
  try {
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
      ws.once('close', () => reject(new Error('MeshCentral a fermé la connexion (jeton refusé ?)')));
    });
    const closed = new Promise<never>((_, reject) => ws.once('close', () => reject(new Error('MeshCentral injoignable ou jeton refusé'))));
    const send = (cmd: Record<string, unknown>) => {
      const responseid = `tc${++seq}`;
      const reply = new Promise<any>((resolve) => pending.set(responseid, resolve));
      ws.send(JSON.stringify({ ...cmd, responseid, tag: responseid }));
      return Promise.race([reply, closed]);
    };
    return await run(send);
  } finally {
    clearTimeout(timer);
    try { ws.close(); } catch { /* déjà fermée */ }
  }
}

export interface MeshTenant { meshGroupId: string; meshUser: string }

/**
 * Le groupe et le compte MeshCentral d'un cabinet, créés au premier besoin.
 * Une fois `meshGroupId`/`meshUser` posés sur la fiche entreprise, plus aucun
 * appel n'est fait. Avant cela, chaque étape réutilise ce qui existe déjà
 * (compte « already exists », groupe retrouvé par son nom) : une première
 * tentative interrompue entre deux étapes se termine au prochain essai au
 * lieu de laisser un deuxième groupe orphelin.
 *
 * Le mot de passe du compte est aléatoire et jeté — personne ne s'y connecte
 * à la main, l'application le fait par jeton. Son nom réel est celui du
 * cabinet : c'est ce que la barre affichée chez le collaborateur nomme
 * comme « qui consulte ».
 */
export async function ensureTenant(company: { id: string; name?: string; meshGroupId?: string; meshUser?: string }): Promise<MeshTenant> {
  if (company.meshGroupId && company.meshUser) return { meshGroupId: company.meshGroupId, meshUser: company.meshUser };
  const meshUser = `tc-${String(company.id).toLowerCase().replace(/[^a-z0-9-]/g, '-')}`.slice(0, 60);
  const meshName = `tc-${company.id}`;
  return withControl(async (send) => {
    const added = await send({ action: 'adduser', username: meshUser, randomPassword: true, siteadmin: 0, realname: company.name || meshUser });
    if (added?.result !== 'ok' && added?.msgid !== 7 /* User already exists */) {
      throw new Error(`Création du compte MeshCentral : ${added?.result || 'réponse vide'}`);
    }

    const meshes = await send({ action: 'meshes' });
    let meshGroupId: string | undefined = (meshes?.meshes || []).find((g: any) => g?.name === meshName)?._id;
    if (!meshGroupId) {
      const created = await send({ action: 'createmesh', meshname: meshName, meshtype: 2, desc: company.name || '' });
      if (created?.result !== 'ok' || !created?.meshid) throw new Error(`Création du groupe MeshCentral : ${created?.result || 'réponse vide'}`);
      meshGroupId = String(created.meshid);
    }

    // Réponse : `result` est un message lisible, le verdict est dans `failed`.
    const granted = await send({ action: 'addmeshuser', meshid: meshGroupId, userids: [`user//${meshUser}`], meshadmin: VIEW_RIGHTS });
    if (!(granted?.success >= 1) || granted?.failed) throw new Error(`Droits du compte MeshCentral : ${granted?.result || 'réponse vide'}`);
    return { meshGroupId, meshUser };
  });
}

export interface MeshDevice {
  /** `node//…` — l'identifiant complet MeshCentral. */
  id: string;
  name: string;
  online: boolean;
  os: string;
  /** Sessions ouvertes sur le poste, quand l'agent les rapporte. */
  users: string[];
}

/** Les postes du groupe d'un cabinet — rien d'un autre groupe ne peut en sortir. */
export async function listDevices(meshGroupId: string): Promise<MeshDevice[]> {
  return withControl(async (send) => {
    const reply = await send({ action: 'nodes', meshid: meshGroupId });
    if (reply?.result) throw new Error(`Liste des postes : ${reply.result}`);
    const nodes: any[] = (reply?.nodes && reply.nodes[meshGroupId]) || [];
    return nodes.map((n) => ({
      id: String(n._id),
      name: String(n.rname || n.name || n._id),
      online: (Number(n.conn) & 1) !== 0,
      os: String(n.osdesc || ''),
      users: Array.isArray(n.users) ? n.users.map(String) : [],
    }));
  });
}

/** Lien d'installation de l'agent, valable `hours` heures — à envoyer aux collaborateurs. */
export async function inviteLink(meshGroupId: string, hours = 24 * 7): Promise<string> {
  return withControl(async (send) => {
    const reply = await send({ action: 'createInviteLink', meshid: meshGroupId, expire: hours, flags: 0 });
    if (!reply?.url) throw new Error(`Lien d'installation : ${reply?.result || 'réponse vide'}`);
    return String(reply.url);
  });
}

/**
 * Le lien qui ouvre directement le bureau du poste, connecté avec le compte
 * **du cabinet** (droits de visualisation sur son seul groupe).
 *
 * L'identifiant du poste part en **hexadécimal** (96 caractères) : la page
 * MeshCentral le reconvertit elle-même, alors que sa forme base64 porte des
 * `@`/`$` qu'un encodage d'URL de plus ou de moins casserait.
 */
export const nodeIdHex = (nodeId: string): string => {
  const short = nodeId.split('/').pop() || nodeId;
  return Buffer.from(short.replace(/@/g, '+').replace(/\$/g, '/'), 'base64').toString('hex');
};

export const desktopUrl = (meshUser: string, nodeId: string): string => {
  const qs = new URLSearchParams({
    login: meshLoginToken(meshUser),
    gotonode: nodeIdHex(nodeId),
    viewmode: String(DESKTOP_VIEWMODE),
    hide: String(HIDE_CHROME),
  });
  return `${URL_ENV()}/?${qs.toString()}`;
};
