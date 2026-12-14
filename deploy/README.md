# NukeStrat 0.4.11 sur un serveur Linux

Le site et les salons restent utilisables en invité. Les profils et la page Admin nécessitent un deuxième service, indépendant des parties en mémoire. Les noms de nations sont libres. Un profil enregistre un identifiant unique, une nation et sa couleur. Les parties et les victoires ne sont pas associées aux comptes.

## Compilation

Depuis un clone de la même révision, avec Node 24 et Go 1.26 ou plus récent, sous Linux de même architecture que le serveur, exécutez les commandes suivantes.

```sh
npm ci
npm test
npm run build
mkdir -p dist-api
(cd api && go mod verify && go test ./... && CGO_ENABLED=0 go build -trimpath -o ../dist-api/nukestrat-api .)
```

Pour tester localement, lancez `npm run dev` puis, dans un autre terminal, `cd api && NS_ORIGIN=http://localhost:5173 go run .`. Ouvrez exactement cette adresse. Pour que le suivi voie également les salons, utilisez le serveur autonome sur 8787 et le site compilé derrière le proxy décrit ci-dessous. Le serveur de développement Vite intègre ses propres salons.

## Réparer les profils sur un site déjà en ligne

Un appel sans cookie à `/api/me` doit répondre en JSON avec la valeur `null`. Un retour HTTP 200 contenant la page du jeu indique que le serveur web sert le site à la place de l’API. Une réponse 502 indique généralement que le proxy ne joint pas son service.

Après la compilation de l’API ou l’extraction du kit, sur le VPS Linux avec Python 3.8+, curl, systemd et nginx, adaptez le domaine ci-dessous. Le mode `--check` diagnostique sans modifier les fichiers.

```sh
sudo python3 deploy/install_profiles.py jeu.example --check
sudo python3 deploy/install_profiles.py jeu.example
curl -fsS -i https://jeu.example/api/me
```

L’installation cible un seul bloc HTTPS avec `server_name` exact et `listen 443 ssl` dans /etc/nginx. Elle suppose une terminaison TLS locale sur le port 443, joignable par 127.0.0.1. Si le serveur utilise un autre proxy, une configuration sur mesure ou une route concurrente, suivez la procédure manuelle plus bas.

Le programme conserve le fichier d’environnement existant et la base. Il ne remplace pas un service qui répond pour cette origine. Il sauvegarde les fichiers modifiés dans /var/backups, contrôle la configuration avant de recharger nginx, puis vérifie la réponse JSON en HTTPS. En cas d’échec, il tente de restaurer les fichiers et l’état initial du service. Le processus des salons n’est pas redémarré. L’accès admin reste à configurer séparément. N’exécutez pas cette opération pendant une autre mise à jour de la configuration.

Pour tester les règles de sélection et la restauration sans modifier votre système, utilisez `python3 -B -m unittest discover -s deploy`.

## Réparer depuis un poste avec SSH

### Vérifier l’accès depuis le poste qui lance la réparation

Si le domaine public fonctionne mais que la vérification HTTPS sur `127.0.0.1:443` échoue, lancez cette commande depuis la racine du dépôt sur votre Mac ou poste Linux. Remplacez les deux arguments par votre destination SSH et le domaine du jeu.

```sh
bash deploy/repair_profiles.sh root@serveur jeu.example
```

Le poste doit disposer de Bash, ssh, curl, tar et shasum. Le script utilise une seule connexion SSH et transmet les sources de l’API avec un contrôle SHA-256. Le VPS doit pouvoir télécharger Go et les dépendances si l’API locale est absente. Sur Linux x86-64 ou ARM64, la compilation utilise une copie temporaire de Go 1.27.5 dont le script vérifie l’empreinte. Si l’API répond déjà localement, le script passe directement à la configuration nginx.

Gardez le terminal ouvert. Après le rechargement de nginx, le poste vérifie le certificat et demande `/api/me` sur le domaine public sans cookie ni redirection. Seule une réponse HTTP 200 de type `application/json` contenant `null` valide l’installation. En cas de refus, de coupure du canal de confirmation ou de délai dépassé (60 secondes), l’installateur restaure la configuration précédente. Le test public affiche le statut et le type de réponse, sans imprimer la page reçue. Le service de salons reste en place.

### Préparer un kit autonome

Après compilation de l’API **pour Linux et l’architecture du VPS**, un administrateur peut préparer un fichier autonome pour macOS ou Linux. Le dossier de licences contient les licences de Go, bbolt, x/crypto et x/sys, respectivement sous les noms Go.txt, bbolt.txt, x-crypto.txt et x-sys.txt.

```sh
python3 deploy/package_profiles.py jeu.example root@jeu.example /chemin/vers/licences dist-api/profils.sh
sh dist-api/profils.sh --check
sh dist-api/profils.sh
```

Le kit inclut le binaire, les licences et la configuration. Il utilise le client SSH local avec sa vérification habituelle de la clé hôte. Aucun mot de passe n’est enregistré. Vérifiez le destinataire et la provenance du kit avant de l’exécuter. Le serveur vérifie l’intégrité du transfert avec SHA-256, puis exécute la procédure ci-dessus dans un répertoire temporaire privé. Après installation, vérifiez également la réponse publique depuis votre poste avec `curl -fsSi https://jeu.example/api/me`.

## Site et salons

Les signalements de la 0.4.9 passent du serveur de salons à l’API des profils par une écoute locale séparée, `127.0.0.1:8789` (variable `NS_INTERNAL_PORT` de l’API, `NS_REPORTS_URL` du serveur de salons). Ne relayez jamais ce port dans nginx. **Recompilez et redéployez l’API** : la mise à jour automatique du site ne la reconstruit pas. Tant que l’ancienne API tourne, les signalements restent lisibles dans `journalctl -u nukestrat-salons.service` (lignes `[signalement] non transmis`). Le blocage ne dépend que du serveur de salons.

La radio nécessite le client et le serveur de salons 0.4.8. La signature de simulation reste identique à celle de la 0.4.7. Un contrôle de compatibilité réussi ne garantit donc pas la présence de la radio. Vérifiez aussi la version du serveur, puis ouvrez une nouvelle partie à deux et envoyez une réponse rapide. Les anciens clients peuvent continuer à jouer sans les messages. Aucun changement du service de profils ni du proxy n’est nécessaire.

1. Sauvegardez la version en service et la configuration. Attendez la fin des parties avant de redémarrer les salons. Ce redémarrage ferme toutes les parties en mémoire.
2. Pour une unité qui lance `/opt/node24/bin/node /opt/nukestrat/server.cjs`, installez **dist-server/server.cjs** à cet emplacement. Ce fichier est autonome. Pour une unité ESM qui lance déjà `server.mjs`, choisissez **dist-server/server.mjs**. Copiez également les licences hors de la racine publique.
3. Redémarrez `nukestrat-salons.service`. Depuis le dépôt compilé, lancez `/opt/node24/bin/node scripts/check-server.mjs dist`. Le script compare le processus sur le port 8787 à la signature du site. En cas d’écart, vérifiez le chemin de lancement et le dernier redémarrage avant de publier.
4. Publiez le contenu de **dist/** uniquement dans la racine publique. Conservez le proxy WebSocket exact `location = /play` et la revalidation du cache pour le HTML et `version.json`. Exécutez `/opt/node24/bin/node scripts/stamp-release.mjs /var/www/nukestrat` en adaptant la racine. Actualisez les anciens onglets.

## Profils et accès administrateur

1. Installez le binaire en lecture et exécution à `/opt/nukestrat/nukestrat-api`, hors de la racine web. Placez `nukestrat-api.service` dans `/etc/systemd/system/`. Le dossier de données privé est créé par systemd. Il doit rester séparé du répertoire que remplace la mise à jour automatique.
2. Dans `/etc/nukestrat/api.env` accessible uniquement à root (0600), indiquez l’origine publique réelle du jeu, sans barre finale. Remplacez le domaine d’exemple. Pour la première inscription, laissez le rôle admin désactivé.

```ini
NS_ORIGIN=https://jeu.example
NS_ROOMS_PORT=8787
NS_ADMIN_ID=
```

3. Incluez **api.nginx.conf** dans le bloc HTTPS du jeu. Restez sur la même origine. Le proxy doit remplacer l’en-tête X-Real-IP par l’adresse client. Si le site est derrière un autre proxy de confiance, assurez-vous que nginx reçoit cette adresse. N’exposez jamais les ports locaux 8787, 8788 et 8789, ni la route interne de mesures. Testez la configuration avant de recharger nginx.

```sh
systemctl daemon-reload
systemctl enable --now nukestrat-api.service
nginx -t && systemctl reload nginx
```

4. Créez votre propre profil depuis le site. Ouvrez le profil, dépliez **Identifiant technique du profil**, puis recopiez ses 32 caractères dans `NS_ADMIN_ID` sur le serveur. Seul cet identifiant, attribué aléatoirement à l’inscription, ouvre le suivi. Vérifiez le compte avant de lui attribuer le rôle. La première inscription ne donne aucun privilège.
5. Exécutez `systemctl restart nukestrat-api.service` et reconnectez-vous. **Admin** apparaît dans la navigation. Ce compte est l’administrateur principal : depuis **Admin → Joueurs**, il nomme d’autres administrateurs ou des modérateurs, sans toucher au serveur. La version 0.4.11 de l’API est nécessaire pour ces onglets ; la mise à jour automatique du site ne la reconstruit pas. Vérifiez le nombre de visiteurs, la compatibilité des salons et la mise à jour automatique toutes les cinq secondes. Pour révoquer cet accès, videz la variable et redémarrez l’API.

L’API utilise Argon2id avec 32 Mio, deux passes et un sel aléatoire par mot de passe. Le cookie de session est limité à l’hôte, Secure, HttpOnly et SameSite=Strict. Les écritures exigent une origine conforme et du JSON. Les tentatives sont limitées par adresse et identifiant. Une nouvelle connexion invalide la session précédente du même compte. La session expire au bout de 12 heures ou au redémarrage de l’API. Il n’y a pas de récupération par courriel.

La base bbolt contient les profils et les empreintes des mots de passe. Sauvegardez-la sur un support protégé. Pour une copie à froid, arrêtez uniquement le service API, copiez la base puis relancez ce service. Ne publiez ni cette base, ni les fichiers d’environnement, ni les journaux. Les données de supervision sont agrégées. Les compteurs de processus sont remis à zéro au redémarrage.

## Vérification après mise à jour

- Vérifiez que le navigateur reste en invité sans API et que la connexion fonctionne lorsque le service est disponible.
- Essayez un compte ordinaire. Le suivi doit lui être refusé même par appel direct à `GET /api/admin/monitor`.
- Créez un salon dans un navigateur et rejoignez-le depuis un second. Terminez les 20 secondes de placement et construisez une ville sur chaque écran.
- Pour revenir en arrière, restaurez ensemble les fichiers du site et le serveur de salons de la version précédente. Conservez la base des profils hors de ces dossiers.
