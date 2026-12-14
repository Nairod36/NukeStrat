# ☢ NukeStrat

Jeu de stratégie en temps réel sur carte procédurale. Jouez en solo ou rejoignez un salon public ou privé avec trois autres joueurs. Gagnez par conquête ou en gardant la majorité des relais.

Le menu permet de faire tourner les neuf maquettes Blender affichées par Three.js et de comparer leurs niveaux. Sur la carte, cliquez sur un bâtiment de votre nation pour voir ses améliorations ou l’inspecter en 3D.

## Version 0.4.13

Le trousseau de Safari et les gestionnaires de mots de passe remplissent de nouveau l’identifiant et le mot de passe dans la fenêtre de connexion. Les champs de saisie acceptent aussi le copier-coller partout dans le menu.

## Version 0.4.12

- La **Boutique** est prête mais **fermée par défaut**. Un administrateur l’ouvre ou la ferme depuis **Admin → Boutique**, avec une annonce facultative en tête de page. Ouverte, elle apparaît dans le menu principal. Fermée, seule l’équipe en garde un aperçu.
- Catalogue de départ, ajouté une seule fois au premier démarrage de l’API : quatre grades (Soutien 2,99 €, VIP 4,99 € et Commandant suprême 9,99 € pour 30 jours, Fondateur 19,99 € à vie), six skins et trois insignes en vente, plus les insignes compris dans les grades. Tout reste modifiable dans le catalogue.
- Le paiement n’est pas encore branché : les articles affichent « Bientôt disponible ». Les objets sont purement esthétiques et ne sont pas encore dessinés en jeu.

## Version 0.4.11

- Le panneau **Admin** s’organise en onglets : tableau de bord, joueurs, signalements, boutique et journal. Il est ouvert aux administrateurs et aux modérateurs.
- **Joueurs** : recherche par identifiant ou nation, puis fiche du compte avec rôle, grade, objets, suspension (motif et durée), notes internes, déconnexion de toutes les sessions, mot de passe temporaire et suppression. Une suspension bloque la connexion et affiche son motif au joueur.
- **Boutique** : catalogue des grades, skins et insignes, avec prix, durée, couleur du badge, objets compris dans un grade et mise en vente. Le paiement n’est pas encore branché ; les attributions se font depuis la fiche d’un joueur. Un grade apporte au joueur les objets qu’il comprend.
- **Journal** : chaque action de l’équipe est conservée (20 000 dernières lignes).
- Les modérateurs suspendent, annotent et traitent les signalements. Seuls les administrateurs nomment l’équipe, gèrent le catalogue, les grades, les mots de passe et les suppressions. Le compte défini par `NS_ADMIN_ID` reste administrateur principal et ne peut pas être modifié depuis le panneau.

## Version 0.4.10

- Un SAM possède autant de charges que son niveau : il intercepte jusqu’à un, deux ou trois projectiles d’une même salve. Chaque charge se recharge à son tour, en 8, 7 ou 6 secondes selon le niveau. Une amélioration terminée apporte aussitôt sa charge supplémentaire.
- Survolez un SAM pour voir ses charges prêtes et le délai avant la suivante. Le radar ne se replie et le cercle ne passe en pointillés que lorsqu’il ne reste aucune charge.
- La signature multijoueur change : le site et le serveur de salons doivent être publiés ensemble.

## Version 0.4.9

- Dans la radio, le bouton **Joueurs** liste les autres nations de la partie. **Bloquer** coupe tous les messages de ce joueur, publics comme privés, et retire ceux déjà affichés. Il n’en est pas averti. Le blocage est retenu sur cet appareil pour les parties suivantes contre une nation du même nom. **Débloquer** le lève.
- **Signaler** transmet un motif et des précisions facultatives à l’administration, avec les 20 derniers messages que ce joueur vous a adressés. Le serveur joint lui-même ces messages, ce qui empêche d’en fabriquer. La case **Bloquer aussi ce joueur** est cochée par défaut. Un joueur peut être signalé une fois par partie, cinq signalements au plus par partie.
- Le compte administrateur retrouve les signalements sous **Admin → Signalements**, du plus récent au plus ancien, et les marque comme traités. L’API conserve les 2 000 derniers.

## Version 0.4.8

[Radio sur ordinateur](docs/radio-048.jpg) · [Sur mobile](docs/radio-mobile-048.jpg) · [Radio repliée](docs/radio-repliee-048.jpg)

- Dans une partie multijoueur, ouvrez **Radio** depuis la barre du haut. Choisissez **Tous les joueurs**, **Alliés** ou une nation en privé. Sur ordinateur, survolez une nation et appuyez sur **R** pour lui écrire directement.
- Touchez une réponse rapide pour l’envoyer en un geste. Pour un message personnalisé, saisissez jusqu’à 140 caractères. L’épingle permet de joindre une position sur la carte. Sélectionnez un repère reçu pour y centrer la caméra.
- La cloche coupe les notifications. Les 40 derniers messages reçus ou envoyés restent en mémoire sur votre appareil pendant la partie. Le serveur relaie les messages aux joueurs concernés, sans les enregistrer. Il limite les envois à trois messages par joueur en quatre secondes.

## Version 0.4.7

Sur mobile, faites glisser un doigt pour déplacer la carte dès le placement. Pincez à deux doigts pour zoomer, puis continuez avec le doigt restant. Un appui bref garde son action habituelle.

## Version 0.4.6

[Voir la bande-annonce de NukeStrat](src/ui/art/gameplay.mp4) · 27 secondes · 1080p

- Cette partie mise en scène dans le moteur du jeu suit la conquête d’une île, la construction des villes et des ports, puis la frappe d’une bombe H. La caméra rejoint la flotte avant de revenir sur l’île.
- Sur l’accueil, la vidéo tourne en boucle sans son. **Bande-annonce** lance le film depuis le début avec sa bande-son et les commandes de lecture. **V** coupe ou rétablit le son.
- La réduction des animations et le mode économie de données désactivent la lecture automatique du fond.

## Version 0.4.5

[Voir le butin après une conquête sur Continents](docs/butin-045.jpg)

- Un bandeau affiche pendant six secondes le butin de vos conquêtes, y compris lorsque le journal est masqué. Les prises rapprochées sont regroupées.
- Ouvrez **Votre nation → Butin** pour retrouver les montants reçus par adversaire et le total de la partie. Le bilan final rappelle la dernière prise et le cumul.
- Publiez le site et le serveur de salons issus de la même compilation. La signature multijoueur change avec l’enregistrement des conquêtes.

## Version 0.4.4

- Le **Tutoriel** propose une partie guidée à six étapes sur une petite carte avec trois bots en difficulté facile. Le placement est libre de toute limite de temps et le budget de départ est majoré pour la leçon. Une fois le tutoriel terminé, la partie continue.
- **Mes bâtiments** ou **I** affiche les niveaux, les prix et les travaux de toutes vos structures. Cliquez sur un nom pour le localiser ou sur une flèche pour l’améliorer. Sur la carte, le fanion blanc rempli de votre couleur signale vos bâtiments.
- Les fronts indiquent leur vitesse en cases par seconde. Elle dépend des troupes encore engagées et des réserves disponibles chez le défenseur. Les renforts et les pertes actualisent ce rythme. L'expansion neutre a sa propre limite de vitesse.
- La démo en boucle est une capture Full HD du jeu. Les trajectoires en jeu laissent un sillage persistant. La hauteur du vol compte pour la défense.
- Le [kit de réparation des profils](deploy/README.md) permet à l’administrateur d’appliquer la configuration sur son VPS depuis son propre client SSH.

## Version 0.4.3

[Voir le bilan d’une partie sur Archipel](docs/bilan-043.jpg)

- Le menu a reçu un lecteur vidéo agrandi et un bouton de pause pour l’arrière-plan.
- **Classique** garde les relais actifs dès le départ. **Campagne longue** diffère leur décompte jusqu’à la douzième minute de jeu, en solo et en salon. Les deux formats permettent de gagner à tout moment par élimination.
- La progression terrestre ralentit de 12 %. À partir de la deuxième minute, un orage traverse la carte pendant une minute, toutes les deux minutes et demie. Quand la tête d’un front passe sous la pluie, ce front avance encore 20 % moins vite. La mini-carte indique la zone touchée.
- Le bilan animé permet de parcourir l’évolution des territoires, des relais et de vos effectifs. Les instantanés sont conservés en mémoire pour la partie en cours. Leur espacement augmente sur les parties longues.
- Pour le multijoueur, mettez à jour le client et le serveur de jeu ensemble. Les anciennes versions ne partagent pas les mêmes règles de simulation.

## Version 0.4.2

L’accueil présente une boucle muette de 15 secondes tournée avec le moteur du jeu. Le bouton près du numéro de version permet de la suspendre. La vidéo s’arrête dans les fenêtres de réglages et les onglets masqués. L’illustration reste disponible en cas d’erreur de lecture ou si le navigateur demande une réduction des animations ou des données.

Le formulaire de connexion vérifie que le site est relié au service de profils. Si la page HTML du jeu est renvoyée à la place de JSON, consultez la [procédure de réparation](deploy/README.md#réparer-les-profils-sur-un-site-déjà-en-ligne).

## Version 0.4.1

Le blason de l’écran titre ouvre le choix de nation. **Jouer en solo** permet de configurer la carte. **Multijoueur** réunit les salons, leur création et la saisie des codes. **Bâtiments** et **Guide** sont accessibles directement. Les flèches parcourent les quatre commandes. **Entrée** valide et **Échap** revient au menu depuis les pages secondaires. Le bouton de plein écran apparaît sur les navigateurs compatibles.

## Version 0.4.0

- Survolez un bâtiment et appuyez sur **U**, ou faites **Maj + clic** pour lancer son amélioration. En mode visée, U conserve sa fonction de changement de parabole.
- Les enclaves hachurées en orange coûtent 55 % de moins à conquérir. Une liaison terrestre vers une côte, une case neutre ou un allié suffit à lever l’encerclement au prochain bilan d’une seconde.
- **Créer mon profil** enregistre votre nation et sa couleur sur le serveur. Le jeu reste accessible en invité. L’onglet **Admin** est réservé au compte désigné sur le serveur.
- [Installer l’API Go et configurer le suivi](deploy/README.md). La compilation du site et la compilation Go sont indépendantes.

## Lancer

```bash
npm ci
npm run dev        # http://localhost:5173 avec les salons WebSocket
npm test           # règles, synchronisation et salon à quatre joueurs
npm run build      # site dans dist/ et serveur Node dans dist-server/
npm run playtest -- 720   # six parties reproductibles, dont Atlas
npm run sim        # simulation sans affichage (IA contre IA) pour équilibrer
npm run sim -- 600 42 archipelago large 12   # durée (s), graine, carte (continents | mixed | archipelago), taille (small | medium | large | huge | atlas), bots
```

La galerie donne un accès direct aux neuf maquettes et le guide est organisé par chapitre. Le lettrage est dessiné dans `src/ui/TitleScreen.tsx` et le décor est fourni par `src/ui/art/armada.webp`. Pour régénérer les icônes de la barre d’actions depuis la scène du jeu, exécutez `blender -b art/NukeStrat.blend --python-exit-code 1 --python art/menu.py` avec Blender 4.3.

La taille Grande (640 × 400) est proposée au premier lancement. Les préférences déjà enregistrées sont conservées. Le menu propose trois types de carte (continents, continent et îles, archipel), cinq tailles (de 320 × 200 à 1 280 × 800 cases sur Atlas), le nombre d'adversaires, la difficulté, la couleur et la graine, avec un aperçu de la carte qui sera jouée.

## Version du site

L’accueil et le menu de pause indiquent la version chargée et sa date dans le fuseau local. Le numéro vient de `package.json`. Le site embarque aussi un identifiant de compilation dans `dist/version.json`. L’accueil propose d’actualiser si une autre compilation a été publiée. Aucune actualisation automatique ne coupe une partie.

Pour préparer une nouvelle version, utilisez par exemple `npm version patch --no-git-tag-version` avant la compilation. Pour enregistrer l’heure de publication, exécutez `npm run stamp -- /chemin/du/site` dans le dépôt au moment de publier le site. La commande met à jour le champ `deployedAt` du fichier `version.json` livré avec le site. En son absence, le jeu affiche explicitement l’heure de compilation. Servez `index.html` et `version.json` avec revalidation du cache.

## Multijoueur

Choisissez le nom et la couleur de votre nation depuis le blason. Dans **Multijoueur**, cliquez sur **Rejoindre** à côté d’un salon public ou saisissez un code à six caractères. Les salons complets restent visibles jusqu’au lancement. **Jouer en solo** fonctionne aussi sans serveur de salons.

**Créer un salon** propose une visibilité publique par défaut. Sélectionnez **Privé** pour jouer uniquement sur invitation. L’hôte choisit la carte, sa taille, la graine et de zéro à six IA. Dans la salle d’attente, cliquez sur le code pour le copier ou sur **Copier le lien** pour partager une invitation directe. Ouvrir ce lien rejoint le salon avec la nation mémorisée. Tout détenteur du code ou du lien peut entrer tant qu’il reste une place. Les salons sans joueur sont fermés et les invitations expirent au lancement ou après quinze minutes d’attente.

À partir de deux joueurs, l’hôte peut lancer la partie. Le salon accepte quatre humains au maximum. Chaque joueur dispose de 20 secondes pour choisir son départ. Le menu et l’aide ne suspendent pas la partie.

Avant de créer ou de rejoindre un salon, y compris par invitation, le navigateur et le serveur comparent une signature calculée à partir du code de la simulation et du protocole réseau. Chaque navigateur confirme aussi l’empreinte de sa carte initiale avant le premier tour. En cas d’incompatibilité, actualisez la page. Si le message persiste, vérifiez la version du serveur de salons.

Le serveur attribue les nations et ordonne les commandes à 10 tours par seconde. Toutes les cinq secondes, chaque navigateur compare l’empreinte de sa partie à celle du serveur. Pendant la première minute, le navigateur peut reconstruire la partie une fois à partir de la graine, des commandes et des départs reçus. Il ne valide la reprise que si l’empreinte correspond. Si l’écart persiste, si une trame manque ou si la reprise est épuisée, la partie s’arrête sur ce navigateur et une IA reprend sa nation. Les salons restent en mémoire, sans sauvegarde ni reconnexion en cours de partie.

### Hébergement

Avec Node 24, `npm run dev` et `npm run preview` intègrent les salons. Pour un essai à deux sur la même machine, ouvrez deux onglets. Pour un essai sur le réseau local de confiance, lancez `npm run dev -- --host 0.0.0.0` et ouvrez l’adresse réseau indiquée par Vite.

En production, le solo fonctionne avec `dist/` seul. Pour les salons, publiez **le site et le serveur de la même compilation**. Un ancien processus peut continuer à appliquer les règles précédentes même après le remplacement du fichier sur disque.

1. Exécutez `npm ci` puis `npm run build`. Copiez `dist-server/` hors de la racine web. Ce dossier contient le serveur et les licences de ses dépendances.
2. Faites exécuter `node /chemin/vers/dist-server/server.mjs` par votre service Node 24. Si le service charge déjà `server.cjs`, utilisez la sortie autonome du même nom. Avec un service qui utilise déjà `npm run server`, vous pouvez aussi mettre à jour le dépôt et ses dépendances de développement. Dans les deux cas, **redémarrez le service** après la mise à jour. Attendez la fin des parties en cours car le redémarrage ferme les salons en mémoire.
3. Dans le dépôt, exécutez `npm run check:server` avec le même `PORT` que le service. Cette commande compare le fichier `dist/version.json` au serveur local en cours d’exécution, sans ouvrir de salon. Elle renvoie un code non nul si le serveur est incompatible ou inaccessible.
4. Publiez le contenu de `dist/` dans la racine du site. Pour vérifier le répertoire publié, utilisez `npm run check:server -- /chemin/du/site`. Actualisez les onglets déjà ouverts, puis testez le placement avec deux fenêtres.

Le serveur écoute sur `127.0.0.1:8787` par défaut, modifiable via `PORT`. Dans le bloc HTTPS de nginx, ajoutez cette route WebSocket si elle manque puis validez la configuration avant de la recharger.

```nginx
location = /play {
    proxy_pass http://127.0.0.1:8787;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $http_host;
    proxy_read_timeout 75s;
}
```

## Décisions stratégiques

- **Relais.** Cliquez sur A, B ou C dans le bandeau pour situer les balises. La conquête de leur case donne le contrôle. Tenez au moins deux relais pendant 150 secondes consécutives une fois le décompte ouvert pour gagner. Si la majorité change ou disparaît, le compteur repart à zéro.
- **Forêts.** Les cases boisées saines, sans bâtiment ni cratère, rapportent 0,4 × la racine carrée de leur nombre en crédits par seconde, avant l’effet de l’hiver. Chaque groupe de dix accélère les travaux de 2 % dans la limite de 30 %.
- **Bois** — La coupe facultative se règle dans **Nation → Forêts**. Chaque seconde, elle produit la racine carrée du nombre de forêts productives divisée par cinq, arrondie à l’entier supérieur. En contrepartie, les crédits forestiers sont divisés par deux pendant la récolte. À 180 bois, la coupe se suspend. Dépenser 60 bois pendant un chantier ajoute 50 points de pourcentage à la vitesse de construction et d’amélioration pendant 30 secondes. Le bonus profite aussi aux chantiers lancés ensuite et ne se cumule pas avec lui-même.
- **Montagnes** — À défense égale, une case de montagne exige 4,5 fois l’effectif nécessaire en plaine. Cela vaut aussi pour les débarquements.
- **Début de partie** — Les IA se développent avant de construire. Leur premier chantier peut démarrer au plus tôt après 30 secondes en facile, 24 en normal et 18 en difficile, avec un décalage individuel. Le temps de placement est exclu.
- **Villes.** Depuis le panneau de gestion, lancez plusieurs chantiers et retrouvez une ville sur la carte. Six niveaux apportent chacun, après le premier, 6 crédits par seconde et 1 250 places supplémentaires. Le prix d’une ville supplémentaire augmente de 30 % du tarif initial.
- **Son.** Le bouton haut-parleur règle le volume général, les alertes, les effets, l’interface et la musique. Le navigateur conserve les réglages et lance la synthèse locale au premier geste. Le son se suspend en arrière-plan.
- **Réserve de crise.** Après avoir atteint 200 cases, une perte de 35 % du maximum territorial ouvre un choix à usage unique. Récupérez jusqu’à 40 % de la capacité en troupes, ou recevez 1 500 crédits et 80 métal pour reconstruire.
- **Bâtiments.** Chaque palier ajoute des éléments 3D et un bonus que le menu détaille. Les prix et les délais s’affichent au survol. Le bâtiment reste actif pendant les travaux. La capture transfère au nouveau propriétaire les niveaux acquis et le chantier en cours.
- **Impacts** — À proximité de l’eau, une dépression peut devenir navigable et couper une île en deux. Les cuvettes à l’intérieur des terres restent sèches. Les pertes sur une offensive dépendent de la case où se trouve son front. Au centre, la bombe A retire 90 % des troupes engagées, la bombe H peut les éliminer. Les structures détruites perdent leur capacité immédiatement.
- **Visée** — Les courbes indiquent le départ de chaque projectile. Appuyez sur U ou utilisez le bouton pour changer la parabole. La courbe choisie modifie la hauteur dans le jeu. La bombe A utilise des effets ambrés, la H des effets violets. Les sons diffèrent aussi. Sur écran tactile, touchez une case puis confirmez.
- **Alerte** — Une sirène prévient le pays visé. Le bandeau donne le temps de vol restant et permet de localiser la cible.
- **Caméra et classement** — Cliquez sur une nation au classement pour la localiser. Le bouton **Moi**, le drapeau ou Espace vous ramènent chez vous. F ou 0 rétablit la vue globale. La mini-carte reste affichée en partie et permet de changer de région sans modifier le zoom. Les conquêtes et les sillages des débarquements reprennent la couleur du joueur.

## Règles

- **Expansion** : clic gauche sur une terre neutre ou sur un voisin pour l'attaquer avec le pourcentage de troupes choisi. Les troupes envoyées ne défendent plus votre territoire. Deux offensives opposées s'annulent.
- **Effectifs et retraite** — Le total inclut les troupes disponibles, au front et en mer. Le curseur porte sur les disponibles. Les ordres terrestres se regroupent par cible, avec un seul front pour les terres neutres. Le front progresse par vagues dans la direction choisie. Le bouton de retraite reste fixé sur la case visée ou la plage de débarquement et le compteur indique les survivants. Cliquez sur le nom de l’opération pour la localiser, puis sur **Retraite** ou **↶** pour rappeler les survivants. En mer, ils restent embarqués jusqu’au retour. Les cases conquises restent acquises. Le clic droit sur la cible permet aussi de rappeler le front terrestre.
- **Attaque subie** — Le compteur rouge reste au point d’entrée de l’attaque. Cliquez dessus ou sur **Contrer** dans **Votre nation** pour engager au maximum la part choisie avec le curseur. Chaque troupe engagée neutralise une troupe adverse. Le surplus reste disponible. Cliquez sur le nom de l’adversaire dans le panneau pour voir la position actuelle du front.
- **Pertes** — La destruction ou la capture d’un bâtiment terminé réduit les effectifs de l’ancien propriétaire, y compris en mission, selon la part de capacité perdue. Pour un bâtiment sans capacité, la perte est de 2 % par niveau. Les dégâts de zone touchent les troupes restées en défense après cette réduction. Les chantiers initiaux ne provoquent pas de perte supplémentaire.
- **Troupes** — 1 200 places de base et 6 par case saine jusqu’à 300 cases. Une ville ajoute 2 500 places, puis 1 250 par niveau. Les abris et les batteries apportent au plus 1 000 places cumulées. Les unités déployées comptent dans le plafond. La perte d’une ville réduit proportionnellement les effectifs disponibles, embarqués et engagés.
- **Ressources** :
  - 💰 crédits : territoire, villes, puits de pétrole, cargos des ports, ventes au marché, butin des nations éliminées ;
  - ⚙️ métal : mines sur les gisements gris ;
  - ☢️ uranium : gisements verts, rares, à disputer. Il est indispensable aux bombes.
- **Bâtiments** : ville, mine, puits de pétrole, port, bastion (défense), batterie côtière, défense antimissile, abri antiatomique, silo nucléaire.
- **Puits de pétrole** : à poser sur un gisement de pétrole (taches sombres) ; il rapporte des crédits en continu.
- **Port** : sur la côte d'une mer assez grande. Il envoie régulièrement un cargo vers un autre port ; à l'arrivée, les deux ports sont payés, d'autant plus que la route est longue, et davantage entre alliés. Une batterie côtière ennemie peut couler un cargo et empocher une partie de sa cargaison.
- **Marché mondial** (`M`) : achat et vente de métal et d'uranium. Le cours glisse avec les échanges de tout le monde (les IA commercent aussi) puis revient vers son prix de base. Taxe de 25 %, réduite à 10 % avec un port.
- **Butin** — La nation qui prend la dernière case reçoit immédiatement 50 % des crédits restants, arrondis à l’entier inférieur, et la moitié du métal et de l’uranium. Le bois ne fait pas partie du butin. Si la dernière case redevient neutre, personne ne reçoit ces ressources.
- **Silo nucléaire** — Chaque silo terminé offre trois tirs immédiats et récupère un tir toutes les 10 secondes. Le compteur affiche le stock cumulé et le délai avant le prochain tir récupéré.
- **Salve** — Choisissez ×1, ×2 ou ×3, puis la bombe et la cible. Tous les missiles de la salve partent au même instant vers cette case. Les prix affichés couvrent toute la salve. Les silos les plus proches participent selon leur stock. Pour viser plusieurs cases, choisissez ×1 et maintenez Maj en cliquant sur les cases successives.
- **Bombes** — Le rayon de la bombe A est de 13 cases et celui de la bombe H de 28 cases. Elles rasent les bâtiments, tuent des troupes et irradient la zone. Les SAM neutralisent chacun un projectile par charge et ont un plafond de 18, 25 ou 32 selon leur niveau. La visée affiche les portées de 24, 30 ou 36 cases, en cyan pour votre camp et orange pour les adversaires. Les pointillés indiquent une recharge (8, 7 ou 6 secondes).
- **Abri antiatomique** : dans son rayon (10), le territoire résiste aux explosions et la population perd deux fois moins de troupes. Il ne tombe que sous une frappe très proche, ajoute +500 troupes max et atténue l'hiver nucléaire.
- **Batterie côtière** — Elle protège en priorité les côtes visées par un débarquement, puis les croiseurs adverses. Les niveaux couvrent 20, 23 et 26 cases.
- **Croiseur** — Depuis un port terminé, choisissez Créer un croiseur (3 200 crédits et 90 métal). Cliquez en mer pour fixer sa destination. Il tient sa position, protège sa zone et récupère près d’un port ami de votre nation hors combat. Sélectionnez le croiseur ou son port pour changer de cap. Limite d’un par port et de trois par nation.
- **Alliances** : clic droit sur une nation → « Proposer une alliance ». Les demandes reçues s'acceptent ou se refusent dans le panneau Diplomatie (30 s pour répondre). Une alliance dure 5 min, se prolonge dans la dernière minute, et on ne peut ni attaquer ni bombarder un allié. Deux alliés au plus. Rompre une alliance (ou bombarder un allié) fait de vous un traître pendant 2 min : les IA s'en souviennent.
- **Navigation.** Le bouton Flotte affiche le trajet et la durée de la traversée. Jusqu’à cinq navires peuvent voyager simultanément, chacun avec au moins 50 troupes. Cliquez sur un bateau ou sa ligne dans les opérations pour lui donner un nouveau cap. Le rappel trace le trajet de retour. Le clic direct sur une terre sans frontière commune reste disponible.
- **Hiver nucléaire** : chaque explosion réduit la croissance et les revenus de tous. Les nations protégées par des abris en souffrent moins.
- **Victoire** par contrôle des relais ou en restant la dernière nation en vie. Quand il n'en reste que deux, les alliances sont dissoutes (duel final).

## Contrôles

| Action | Contrôle |
| --- | --- |
| Attaquer / s'étendre / débarquer | clic gauche |
| Menu d'actions (construire, bombarder, alliance) | clic droit |
| Déplacer | glisser avec un doigt sur mobile, à la souris ou horizontalement à deux doigts sur le pavé tactile |
| Tourner et incliner la caméra | clic droit + glisser, `Alt` + glisser, `Q` / `E` ou `←` / `→` ; `N` remet le nord en haut (comme la boussole) |
| Radio multijoueur | `R` pour ouvrir ou fermer, survoler une nation puis `R` pour un message privé |
| Carte étendue et retour aux panneaux | `G` |
| Préparer une traversée | `B` ou Flotte |
| Couper ou rétablir le son | `V` |
| Zoomer | molette, pincement à deux doigts sur écran ou pavé tactile, `+` / `-`, boutons en bas à droite |
| Constructions | `1`…`9` |
| Bombes | `A` (A), `Z` (H), `U` pour faire défiler les paraboles |
| Ratio de troupes | curseur, `↑` / `↓` |
| Marché / aide | `M` / `H` ou `?` |
| Mes bâtiments | `I` puis flèche sur la carte ou dans la liste |
| Pause / vitesse | `P`, boutons 1× 2× 4× |
| Centrer sur soi / vue d'ensemble | `Espace` / `F` ou `0` |
| Annuler l'action en cours, sinon menu pause | `Échap` |

## Maquettes 3D

Le fichier `art/NukeStrat.blend` contient les neuf bâtiments. Chaque collection regroupe le corps principal, les pièces de couleur nationale, les éléments animés et les extensions des niveaux II et III, ainsi que IV à VI pour la ville. La collection Studio sert uniquement au rendu F12.

Conservez les origines des pièces mobiles et les propriétés personnalisées `part` et `size`. Après avoir enregistré vos modifications dans Blender, exportez les maillages depuis la racine du dépôt avec Blender 4.3.

```bash
blender -b art/NukeStrat.blend --python-exit-code 1 -P art/export.py
npm test
npm run build
```

L’export produit `src/render/assets/buildings.json` avec des sommets indexés et des ombres de contact. Le menu et la carte partagent cet export. Blender est seulement nécessaire pour régénérer les maquettes. Le script `art/buildings.py` permet de recréer la scène initiale. Il écrase le fichier de travail, pensez à faire une copie des retouches manuelles avant de le lancer.

## Architecture

- `src/net/protocol.ts` regroupe commandes, relecture et empreinte. `scripts/rooms.ts` gère les salons et l’horloge serveur.
- `src/game/strategy.ts` et `src/game/upgrades.ts` définissent les bonus de forêt, les relais et les paliers.

- `src/game/` : simulation déterministe à 10 ticks/s, avec un générateur aléatoire à graine (multijoueur en lockstep).
  - `map.ts` : génération procédurale (continents par bruit et seuil, îles par blobs espacés) ;
  - `game.ts` : territoire, attaques, économie (pétrole, cargos, marché), nucléaire, batteries côtières, alliances, flottes ;
  - `ai.ts` : les nations IA (expansion, débarquements, diplomatie, puits, ports, marché).
- `src/render/` : moteur Three.js impératif (pas de React Three Fiber). Repère : X = x de tuile, Z = y de tuile, Y vers le haut, 1 unité = 1 tuile, mer à Y = 0.
  - `api.ts` : contrat entre l'interface et le rendu (`RendererApi`, `SceneCtx`) ;
  - `renderer.ts` : scène, lumières, ciel, eau ; `camera.ts` : caméra orbitale, cadrage, picking ; `terrain.ts` et `shaders.ts` : relief et matériaux ; `territory.ts` : texture des nations, frontières, radiation ; `trees.ts` : forêts instanciées ; `labels.ts` : noms des nations ;
  - `entities.ts`, `models.ts` : bâtiments, navires, cargos, missiles ; `effects.ts`, `ent-mushroom.ts`, `ent-particles.ts` : explosions, champignon atomique, fumées ;
  - `icons.ts` : icônes vectorielles du HUD ; `palette.ts` : couleurs ; `preview.ts` : aperçu de carte du menu.
- `src/ui/` : interface React 19. `controller.ts` (boucle de jeu, entrées, lien avec le rendu), `store.ts` et `snapshot.ts` (état du HUD publié depuis la simulation, lu par `useSyncExternalStore`), `Menu.tsx`, `GameView.tsx`, `hud/` (panneaux), `help.tsx`, `options.ts` (options de partie et paramètres d'URL).
- `src/main.tsx` : démarrage. `?auto=1&seed=42&map=archipelago&size=medium&bots=9&diff=normal` lance sans menu ; `ff=1500&ai=1&focus=1` avance la partie pour tester ou capturer.
- `scripts/headless-sim.ts` : partie entre IA sans affichage, pour tester et équilibrer.

## Pistes pour la suite

Reconnexion aux salons et dons de ressources entre alliés.
