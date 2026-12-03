# Bot Instagram Mira's Secret

Ce bot répond tout seul sur @mira_secret_ :
- **messages privés** en darija, par écrit, ou **en vocal** quand la cliente envoie un vocal ;
- il **écoute les vocaux** des clientes (transcription) ;
- **commentaires** : il met une courte réponse publique et envoie le prix en message privé ;
- il **prend la commande** (produit, nom, téléphone, wilaya, commune) et l'écrit dans l'onglet **Commandes** de ta Google Sheet Mira (source « Bot Instagram ») ;
- il te **passe la main** en cas de plainte, de retour, de question médicale ou de demande hors catalogue, et il se tait dès que tu réponds toi-même à une cliente.

Il ne dit que ce qui est écrit dans `data/catalogue.md`. **Commence par vérifier ce fichier** et remplis les lignes `[À CONFIRMER]` (frais et délai de livraison, offres 2 ou 3 pots, mode d'emploi).

---

## Ce qu'il te faut (une fois)

| Quoi | Où | Prix |
|---|---|---|
| Application Meta | developers.facebook.com | gratuit |
| Serveur toujours allumé | render.com (plan Starter) | environ 7 $/mois |
| Clé IA pour écrire les réponses | console.anthropic.com | quelques centimes pour 100 messages |
| Voix (écoute + réponses vocales) | elevenlabs.io | abonnement de 5 à 22 $/mois selon le volume |
| Alerte sur ton téléphone (facultatif) | Telegram | gratuit |

Ton PC n'a pas besoin de rester allumé : tout tourne sur le serveur.

---

## Étape 1 : mettre le bot en ligne (Render)

1. Crée un compte sur **github.com** et dépose-y ce dossier (bouton « Add file » puis « Upload files »).
2. Sur **render.com**, crée un compte, clique sur **New**, puis **Blueprint**, et choisis ton dépôt. Render lit `render.yaml` tout seul.
3. Render te donne une adresse du type `https://mira-bot-xxxx.onrender.com`. Recopie-la dans la variable **PUBLIC_URL** (onglet *Environment*).
4. Ouvre cette adresse dans ton navigateur : tu dois voir `"bot": "Mira Secret"` et la liste des réglages encore manquants.

## Étape 2 : l'application Meta

1. Va sur **developers.facebook.com**, connecte-toi avec ton Facebook, clique sur **Commencer** et accepte les conditions (code SMS).
2. Clique sur **Créer une app**, puis choisis le cas d'usage **« Gérer les messages et le contenu sur Instagram »** (*Manage messaging & content on Instagram*). Ce cas d'usage passe par la connexion Instagram (*API Instagram avec connexion Instagram*).
3. Dans **Paramètres de l'API avec connexion Instagram**, puis **Générer des jetons d'accès**, ajoute le compte **@mira_secret_** et clique sur **Générer un jeton**.
   - Recopie le jeton dans **IG_ACCESS_TOKEN** sur Render.
   - Recopie le numéro du compte Instagram dans **IG_ACCOUNT_ID**.
4. Dans **Paramètres de l'app**, puis **Général**, copie la **Clé secrète** dans **META_APP_SECRET**.
5. Dans **Configurer les webhooks** :
   - URL de rappel : `PUBLIC_URL/webhook`, par exemple `https://mira-bot-xxxx.onrender.com/webhook` ;
   - Jeton de vérification : la valeur de **WEBHOOK_VERIFY_TOKEN** sur Render ;
   - clique sur **Vérifier et enregistrer**, puis abonne-toi à **messages** et **comments**.
6. Dans l'application Instagram, va dans **Paramètres**, puis **Confidentialité**, puis **Messages**, et active **Autoriser l'accès aux messages** (*Connected tools*).

> **À tester tout de suite :** envoie un message à @mira_secret_ depuis un **autre** compte.
> - Si le bot répond, tout est bon.
> - S'il ne répond qu'aux comptes que tu as ajoutés comme testeurs de l'app, Meta exige l'**accès avancé** : clique sur **App Review**, demande `instagram_business_manage_messages` et `instagram_business_manage_comments`, puis fais la **vérification d'entreprise** (carte d'auto-entrepreneur ou NIF, avec le même nom que dans ton compte Meta). Compte quelques jours d'attente.

## Étape 3 : la clé IA

Sur **console.anthropic.com**, crée une clé, ajoute quelques dollars de crédit, puis colle la clé dans **ANTHROPIC_API_KEY**.

## Étape 4 : la voix

1. Sur **elevenlabs.io**, va dans **Voices**, essaie des voix en arabe et choisis celle qui sonne le plus naturellement en darija. Tu peux aussi cloner une voix, **avec l'accord de la personne**.
2. Copie l'**ID de la voix** dans **ELEVENLABS_VOICE_ID** et ta **clé API** dans **ELEVENLABS_API_KEY**.
3. Sans ces deux réglages, le bot répond par écrit et demande poliment aux clientes d'écrire au lieu d'envoyer des vocaux.

**Vocaux préparés (Magnific)** : pour les questions fréquentes (prix, livraison, utilisation), enregistre un vocal dans Magnific.
- Exporte-le en **.m4a** ou **.wav** : Instagram n'accepte pas le .mp3.
- Mets le fichier dans `public/vocaux/`, puis écris son nom dans `public/vocaux/vocaux.json`.
- Le bot l'enverra en priorité, ce qui est gratuit et toujours bien prononcé.

## Étape 5 : la Google Sheet

Copie l'adresse Apps Script de ta Sheet Mira dans **SHEET_ENDPOINT**. C'est la même adresse que dans le `config.js` de ton site, elle commence par `https://script.google.com/macros/s/AKfycb…`.

Les commandes du bot arrivent dans l'onglet **Commandes** avec la source **« Bot Instagram »** :
- tes stats les comptent avec les autres ;
- la protection contre les doublons reste active.

## Étape 6 (facultatif) : les alertes sur ton téléphone

Sur Telegram, crée un bot avec **@BotFather**. Mets son jeton dans **TELEGRAM_BOT_TOKEN** et ton numéro de chat dans **TELEGRAM_CHAT_ID**. Tu reçois alors un message à chaque commande et à chaque fois que le bot te passe la main.

---

## La semaine d'apprentissage (à faire en premier)

Le bot démarre en **MODE=apprentissage**. Pendant ce mode :
- il **ne répond à personne** et tu continues à répondre toi-même, comme d'habitude ;
- il **lit tous les messages** des clientes et **écoute leurs vocaux** (il les transcrit) ;
- il **note aussi tes propres réponses**, écrites ou en vocal : c'est d'elles qu'il apprend ton style ;
- il relève les commentaires ;
- **les numéros de téléphone et les identifiants Instagram sont masqués** dans ses notes.

**Ce qu'il apprend** : les questions qui reviennent, la façon dont les clientes écrivent et parlent, ta façon de répondre et de conclure une vente, les hésitations des clientes et tes réponses. Ce n'est pas un réentraînement de l'IA. Le bot rédige une **fiche d'apprentissage** qu'il relit avant chaque réponse, et tu peux la lire et la corriger.

**Depuis ton téléphone**, remplace `TA_CLE` par la valeur de **ADMIN_KEY** sur Render :

| Adresse | À quoi ça sert |
|---|---|
| `PUBLIC_URL/apprentissage?cle=TA_CLE` | Voir combien de messages et de vocaux il a déjà notés, puis lire la fiche |
| `PUBLIC_URL/apprentissage/importer?cle=TA_CLE` | Faire lire **tes anciennes conversations** pour gagner du temps (dépend de ce que Meta autorise ; si ça échoue, on attend simplement la semaine) |
| `PUBLIC_URL/apprentissage/analyser?cle=TA_CLE` | Après la semaine, écrire la fiche d'apprentissage (environ 1 à 2 minutes) |
| `PUBLIC_URL/apprentissage/journal?cle=TA_CLE` | Télécharger toutes les notes |

**Après la semaine :**
1. Ouvre `/apprentissage/analyser` et lis la fiche.
2. Regarde la section **« Informations à vérifier »** : ce sont les prix et les frais de livraison vus dans tes conversations. Le bot ne s'en sert pas tant que tu ne les as pas recopiés toi-même dans `data/catalogue.md`.
3. Sur Render, passe **MODE** à **actif**. Le bot commence à répondre, avec ton style.

Tu peux relancer l'analyse quand tu veux : le bot continue de noter tes réponses aux clientes qu'il t'a passées.

## Les réglages utiles

| Réglage | Effet |
|---|---|
| `MODE=apprentissage` / `MODE=actif` | Le bot apprend sans répondre / le bot répond |
| `BOT_ACTIF=0` | Le bot écoute mais n'envoie rien (mode essai, visible dans les journaux Render) |
| `REPONDRE_COMMENTAIRES=0` | Le bot ne répond qu'aux messages privés |
| `PAUSE_HEURES=12` | Combien de temps le bot se tait avec une cliente quand tu lui réponds toi-même |
| `CLAUDE_MODEL` | Le modèle qui écrit les réponses |

## Comment il se comporte

- **Il attend 4 secondes** avant de répondre, pour lire d'un coup les 2 ou 3 messages qu'une cliente envoie à la suite.
- **Tu réponds toi-même** à une cliente depuis Instagram : le bot se tait avec elle pendant `PAUSE_HEURES`.
- **Il te passe la main** : il prévient la cliente qu'une personne va lui répondre, se tait avec elle pendant 48 heures et t'envoie une alerte.
- **Avant d'enregistrer une commande**, il récapitule et attend le « oui » de la cliente.
- **Aucune promesse de résultat** : pas de centimètres, pas de taille de bonnet, pas de « garanti ». C'est ce qui protège ton compte Meta.
- **S'il ne sait pas**, il n'invente rien : il dit que le livreur confirme les frais, ou il te passe la main.

## Essayer sans Instagram

Sur un ordinateur avec Node 20 ou plus récent :
1. Crée un fichier `.env` avec seulement `ANTHROPIC_API_KEY=...`.
2. Lance `npm run essai` et écris comme une cliente pour voir les réponses. Rien n'est envoyé dans la Sheet.

Pour lancer les tests automatiques, utilise `npm test`. Ils simulent Instagram, la voix, l'IA et la Sheet, et doivent tous passer.

## Limites à connaître

- Instagram ne permet de répondre en privé que **dans les 24 heures** après le dernier message de la cliente, et une seule fois par commentaire, dans les 7 jours.
- Le bot garde en mémoire les 20 derniers messages de chaque cliente. Si le serveur redémarre, il peut oublier les conversations en cours, sans autre conséquence.
- La transcription de la darija est bonne mais pas parfaite. Quand il ne comprend pas, le bot demande de répéter ou d'écrire.
