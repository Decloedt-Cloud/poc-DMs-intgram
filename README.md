# Messaging ID Finder

Application Next.js (App Router, TypeScript, Tailwind) qui utilise uniquement les
API officielles de Meta pour :

- connecter un compte Instagram professionnel via Facebook Login for Business ;
- rechercher le `messaging_id` d'un créateur (Instagram Creator Marketplace) ;
- envoyer un message privé de partenariat, avec confirmation et historique ;
- lister les conversations de partenariat et leurs messages (après validation de l'app).

L'interface est disponible en français et en anglais (bouton FR / EN en haut de page).

> **For the Meta reviewer:** see [App Review notes (English)](#app-review-notes-english).

## ⚠️ Usage localhost uniquement

L'application n'a **pas d'authentification utilisateur**. Elle est prévue pour
tourner sur `localhost` uniquement. Ne l'exposez pas sur Internet ni sur un réseau
partagé : n'importe qui pourrait déclencher des envois avec le compte connecté.

Les tokens et le secret d'application ne sont lus que côté serveur. Ils ne sont
jamais envoyés au navigateur, jamais journalisés et jamais renvoyés dans les réponses.

Ce qui n'est **pas** fait : pas de scraping, pas d'automatisation de navigateur,
pas de cookies ni de mot de passe Instagram, pas d'API non officielle.

## Installation

```bash
npm install
cp .env.example .env.local   # sous Windows : copy .env.example .env.local
```

## Configuration Meta (à faire une fois)

1. **Application** : notez `META_APP_ID` et `META_APP_SECRET` (Paramètres de l'application).
2. **Permissions** : en mode `scope` (`META_LOGIN_MODE=scope`, recommandé), l'application demande directement les permissions suivantes : `instagram_creator_marketplace_messaging`, `instagram_creator_marketplace_discovery`, `instagram_basic`, `pages_show_list`, `pages_read_user_content`, `pages_manage_metadata`, `business_management`. Aucune configuration n'est nécessaire. En mode `config` (`META_LOGIN_MODE=config`), créez une configuration Facebook Login for Business et copiez son identifiant dans `META_LOGIN_CONFIG_ID`.
3. **URI de redirection OAuth** : ajoutez exactement
   `http://localhost:4000/api/auth/facebook/callback` dans les paramètres de
   Facebook Login (URI de redirection OAuth valides).
4. **Compte** : la Page Facebook doit être liée à un compte Instagram professionnel.

## Variables d'environnement

Renseignez `.env.local` (ignoré par Git) :

| Variable | Rôle |
| --- | --- |
| `META_APP_ID` | Identifiant de l'application Meta (Facebook Login) |
| `META_APP_SECRET` | Secret de l'application (sert à `appsecret_proof` et à l'échange de code) |
| `META_GRAPH_VERSION` | Version de l'API Graph, par exemple `v25.0` |
| `META_LOGIN_MODE` | `scope` (permissions demandées directement, recommandé) ou `config` (configuration Facebook Login for Business). `config` par défaut si absent |
| `META_LOGIN_CONFIG_ID` | Identifiant de la configuration Facebook Login for Business. Obligatoire uniquement en mode `config` |
| `META_TOKEN_ENCRYPTION_KEY` | Clé de 32 octets en base64 qui chiffre le token de Page en base SQLite |
| `META_SANDBOX` | `true` : mode test (badge « Mode test », liste des testeurs). `false` : recherche par username |

Il n'y a plus de `META_PAGE_ACCESS_TOKEN`, `META_IG_USER_ID` ni `META_PAGE_ID` :
le compte utilisé vient de la connexion. Si une variable manque, l'interface
indique son nom, jamais sa valeur.

Générer la clé de chiffrement :

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

> Changer `META_TOKEN_ENCRYPTION_KEY` rend illisible le token déjà enregistré :
> reconnectez Instagram ensuite.

## Connexion du compte (« Connecter Instagram »)

1. Cliquez sur **Connecter Instagram** : redirection vers Facebook Login.
2. Meta renvoie sur l'application avec un `code`. Le serveur vérifie le paramètre
   `state` (cookie HttpOnly), échange le code contre un token utilisateur, puis le
   convertit en token longue durée.
3. Les Pages gérées sont listées avec leur compte Instagram lié. Vous choisissez la Page.
4. Le token de cette Page est chiffré (AES-256-GCM) et stocké dans SQLite
   (`data/poc.db`). Le navigateur ne reçoit que le nom de la Page et le nom du compte Instagram.
5. **Déconnecter** supprime le token stocké.

## Mode test et mode normal

- `META_SANDBOX=true` : badge « Mode test ». La recherche liste les testeurs
  (sans username) puis filtre côté serveur par correspondance exacte, insensible à la casse.
  Les conversations et messages ne sont pas disponibles en mode test.
- `META_SANDBOX=false` : recherche directe par username, sans badge.

## Lancement

```bash
npm run dev      # développement, http://localhost:4000
npm run build    # build de production
npm start        # serveur de production, http://localhost:4000
npm run worker   # envois de la campagne (processus séparé, voir plus bas)
```

## Tests et qualité

```bash
npm test         # tests Vitest, fetch simulé : aucun appel réel à Meta
npm run lint     # ESLint
```

## Pages

| Page | Contenu |
| --- | --- |
| `/` | Connexion, recherche du `messaging_id`, envoi d'un message, historique |
| `/campaign` | Campagne vers les testeurs, file d'envoi, statuts |
| `/messages` | Conversations de partenariat et messages (disponible après validation de l'app) |

### Recherche (`POST /api/messaging-id`)

- Body : `{ "username": "..." }`. Accepte `nom`, `@nom` ou `instagram.com/nom`,
  normalisé en minuscules et validé avec `^[a-z0-9._]{1,30}$`.
- Appel de `GET /{version}/{IG_USER_ID}/creator_marketplace_creators` avec le token de
  la Page connectée et `appsecret_proof`. Timeout de 10 secondes, `cache: "no-store"`.
- `messaging_id` jamais fabriqué : seule la réponse Meta est utilisée.

### Envoi d'un message (`POST /api/send-dm`)

- Body : `{ "username": "...", "text": "..." }`. Le `messaging_id` est toujours
  recherché côté serveur ; un `messagingId` envoyé par le navigateur est ignoré.
- Texte refusé s'il est vide ou dépasse 1000 octets UTF-8.
- Envoi via `POST /{PAGE_ID}/messages` avec `folder: "partnership"`.
- Aucune relance automatique : en cas de timeout, le message peut être parti.
- Les codes `2207092` à `2207096` sont expliqués en français et en anglais.
- Chaque envoi est enregistré dans l'historique SQLite (créateur, texte, date,
  `message_id`, statut).

### Limite de 2 messages par créateur sur 30 jours

Avant chaque envoi, le serveur compte les messages déjà envoyés à ce créateur par
cette application (envois unitaires et campagnes) sur les 30 derniers jours. Au-delà
de 2, l'envoi est refusé (`quota_reached`).

**Limite connue :** l'application ne peut pas vérifier si le créateur a répondu.
La règle compte donc tous les envois, qu'il y ait eu une réponse ou non. Elle est
plus stricte que la règle « 2 messages sans réponse ».

### Conversations (`GET /api/conversations`, `GET /api/conversations/{id}/messages`)

- `GET /{PAGE_ID}/conversations?platform=instagram&folder=partnership`, puis
  `GET /{CONVERSATION_ID}/messages?fields=id,created_time,from,to,message`.
- **En mode test, ces appels ne sont pas faits.** La page affiche « Disponible après
  validation de l'app » et aucune donnée n'est inventée.
- Hors mode test, un refus de Meta est expliqué en français avec le détail renvoyé
  par Meta (code, sous-code, `fbtrace_id`).

## POC de campagne (`/campaign`)

Sélection des testeurs, message avec `{{username}}`, confirmation, puis tableau des
statuts actualisé toutes les 2 secondes.

### Worker

```bash
npm run dev      # l'application
npm run worker   # envoie les invitations en file, une à une
```

Le worker charge `.env.local` lui-même et lit la connexion au démarrage : après une
nouvelle connexion ou une déconnexion, relancez-le. Il attend 5 secondes quand la file
est vide. Au démarrage, les envois restés en `sending` passent en `uncertain`.

### Stockage

- SQLite (`better-sqlite3`) dans `data/poc.db`, ignoré par Git.
- Table `invitations` avec contrainte unique `(campaign_id, username)`.
- `POC_DB_PATH` permet de choisir un autre fichier (les tests utilisent `:memory:`).

### Statuts

| Statut | Signification |
| --- | --- |
| `queued` | En attente (y compris les reprises programmées) |
| `sending` | Réservé par le worker, envoi en cours |
| `sent` | Envoyé, avec `message_id` et heure |
| `failed` | Échec définitif (ex. 2207095, ou erreur inconnue) |
| `not_eligible` | Créateur non éligible (2207092, 2207093) |
| `uncertain` | Timeout ou coupure réseau : le message est peut-être parti. Aucune relance |

### Règles de reprise

- `2207094` : remis en `queued` dans 1 heure.
- `2207096` : remis en `queued` dans 24 heures.
- `2207095` : `failed`, sans nouvel essai.
- Code `190` (token) : l'invitation repasse en `queued` et le worker s'arrête.
  Reconnectez Instagram puis relancez `npm run worker`.

## Sécurité

- Tokens et secret d'application : serveur uniquement, jamais `NEXT_PUBLIC_`.
- Le token de Page est chiffré en base ; le navigateur ne reçoit jamais de token.
- Les réponses, erreurs et logs ne contiennent ni token ni secret.
- Le `state` OAuth est vérifié contre un cookie HttpOnly à chaque retour.
- Les tests simulent `fetch` : aucun vrai message n'est envoyé.

## Limites

- Pas d'authentification de l'application : usage localhost uniquement.
- Une seule connexion (un seul compte Instagram) par installation.
- La limite de 2 messages est appliquée à l'envoi, sans pouvoir vérifier les réponses.
- Les conversations ne sont disponibles qu'après validation de l'application par Meta
  (Advanced Access).
- Les messages d'erreur du serveur sont en français.
- Meta ne renvoie pas de `messaging_id` dans tous les cas (voir le message affiché).

---

## App Review notes (English)

**What the app does.** A single operator runs this tool on localhost to contact
Instagram creators through the official Messenger/Instagram messaging-partnership
flow.

**How to test (sandbox).**

1. Start the app at `http://localhost:4000`.
2. Click **Connect Instagram** and sign in with a tester account. Choose the Page
   linked to the professional Instagram account.
3. The **Mode test** badge is shown. The search lists testers and matches the
   username exactly (case-insensitive).
4. Send a message: the preview, the confirmation step and the disabled button during
   sending are shown. The result shows the `message_id` and is stored in history.
5. The **/messages** page explains that conversations are available after app
   validation. It does not show fake data in sandbox.

**Permissions used.** Instagram creator marketplace lookup, partnership messaging
(send), and conversation/message reading (available after validation).

**Safeguards.**

- Only official Meta APIs. No scraping, no browser automation, no cookies, no Instagram
  password.
- Access tokens are encrypted at rest and never sent to the browser or logged.
- Outgoing messages are limited to 2 per creator in 30 days, counted by this app. The
  app cannot verify replies, so the limit counts every send.
- Every send requires explicit confirmation. Nothing is sent automatically except the
  campaign worker, which the operator starts manually.
- Disconnecting deletes the stored token.

**Known limitations.** Single localhost operator with no login. Conversation reading
needs Advanced Access and is unavailable in sandbox.
