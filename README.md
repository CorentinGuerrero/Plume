# Plume

Carnet Markdown pour macOS, avec sauvegarde locale puis synchronisation GitHub facultative.

## Installer Plume

Choisis `arm64` pour un Mac avec une puce Apple (M1 et suivantes), `x64` pour un Mac Intel. Sur Intel, Apple Intelligence n’existe pas et la dictée n’est pas garantie.

Ouvre le DMG de la version souhaitée et glisse Plume dans Applications. Quitte Plume avant de remplacer une ancienne version. Les notes et les réglages sont conservés dans le profil utilisateur. Plume nécessite macOS 12 ou une version ultérieure.

La version communautaire possède une signature locale ad hoc et n’est pas notariée par Apple. macOS bloque donc sa première ouverture :

1. Ouvre Plume une fois, puis ferme le message de blocage.
2. Ouvre **Réglages Système → Confidentialité et sécurité** et descends jusqu’à la section Sécurité.
3. Clique sur **Ouvrir quand même** à côté de Plume, puis confirme.

N’autorise que le DMG téléchargé depuis les versions officielles de ce dépôt. Sa somme SHA-256 est publiée à côté.

Écrire des notes ne demande rien d’autre. La synchronisation GitHub nécessite Git (`xcode-select --install`) et, pour choisir un dépôt depuis Plume, [GitHub CLI](https://cli.github.com).

Plume consulte les versions publiques de `CorentinGuerrero/Plume` sur GitHub 30 secondes après le lancement de l’application empaquetée, puis toutes les 24 heures. Cette requête est indépendante de la synchronisation des notes et ne transmet ni contenu du carnet ni jeton. Utilise aussi le menu **Plume → Rechercher les mises à jour…**. La version communautaire propose de télécharger le DMG à installer manuellement.

## Démarrer depuis les sources

Installe Git et Node.js 24 LTS. Depuis le répertoire décompressé, exécute :

```sh
npm ci
npm test
npm start
```

Le code de l’application est écrit en TypeScript dans `src/`. La commande `npm run typecheck` vérifie les types sans générer de fichiers. La commande `npm run build` compile le code dans `build/`. Le lancement, les tests et la création du DMG compilent automatiquement ces sources. Les scripts de distribution et les tests utilisent Node.js en JavaScript.

Le premier lancement peut télécharger le binaire Electron. Pour les lancements suivants, utilise simplement `npm start`.

## Écrire et retrouver les notes

- ⌘ N crée une note. La première ligne sert de titre. ⌘ K recherche dans tout le texte.
- ⌘ B et ⌘ I appliquent le gras et l’italique. Les titres, le gras, l’italique, les citations et le code se mettent en forme pendant la frappe. Les délimiteurs de mise en forme redeviennent visibles sur la ligne active. Clique sur une case pour cocher une tâche. Entrée continue une liste. « Aperçu » affiche le Markdown sans charger de contenu externe.
- Plume écrit le texte brut après 350 ms d’inactivité. Le bouton « Notes » révèle le dossier local dans le Finder. Les fichiers sont nommés par identifiant stable pour permettre les changements de titre.
- ⌘ ⌫ supprime la note ouverte, après confirmation, quand le curseur n’est pas dans un texte. Pendant l’écriture, ce raccourci efface jusqu’au début de la ligne, comme partout sur Mac.
- ⌘ S sauvegarde immédiatement et lance la synchronisation si le dépôt est connecté. Attends l’état « Synchronisé » avant de changer de machine. Si tu quittes avant le prochain envoi, les changements locaux repartent au démarrage suivant.

## Tableaux

- Utilise le bouton tableau pour insérer une grille. Les tableaux Markdown existants sont détectés automatiquement. Les blocs de code restent intacts.
- Clique sur une cellule pour modifier son Markdown. Tab et Maj + Tab passent d’une cellule à l’autre. Entrée passe à la ligne suivante et Échap annule la saisie en cours.
- Clique sur une case pour la cocher. Sur un lien HTTPS, ⌘ + clic ouvre la destination dans le navigateur.
- Les commandes sous le tableau permettent d’ajouter ou de supprimer des lignes et des colonnes. Le bouton MD affiche le Markdown brut de tous les tableaux de la note. Grille rétablit la vue éditable.

## Schémas

Le bouton schéma insère un bloc [Mermaid](https://mermaid.js.org) prêt à modifier. Le dessin apparaît sous le bloc pendant la frappe, et le remplace dans l’aperçu et le PDF :

````markdown
```mermaid
flowchart TD
  A[Idée] --> B{Utile ?}
  B -->|Oui| C[Écrire]
  B -->|Non| D[Oublier]
```
````

Les autres types de Mermaid fonctionnent aussi : séquence, Gantt, camembert, carte mentale… Un bloc incomplet signale l’erreur et reste lisible en texte. GitHub affiche ces schémas dans le dépôt. Le dessin est réalisé sur le Mac, sans connexion. L’assistant IA peut en écrire : demande par exemple « ajoute un schéma des étapes ».

## Indentation, images et PDF

- Tab insère deux espaces dans le texte. Sur une liste ou une sélection, Tab décale les lignes vers la droite et Maj + Tab réduit le retrait.
- Utilise le bouton image, colle une capture avec ⌘ V ou dépose un fichier dans l’éditeur. Formats acceptés : PNG, JPEG, GIF et WebP, jusqu’à 12 Mo par image.
- Plume copie les fichiers originaux dans `Notes/.plume-images/`. Les références Markdown partent de la racine du dépôt. Les images sont synchronisées avec les notes, métadonnées comprises. Une même image n’est stockée qu’une fois. Supprimer son lien dans une note conserve le fichier pour les autres notes et l’historique.
- Clique sur PDF ou utilise ⌘ P pour enregistrer la note active au format A4 avec ses images locales. La fenêtre d’enregistrement s’ouvre avant la préparation des images. Une image locale indisponible est remplacée par une mention dans le PDF et Plume affiche un avertissement. Les images distantes ne sont pas téléchargées.

## Organiser le carnet

- Clique sur Dossiers ou sur le +, écris le nom dans la barre latérale et valide avec Entrée ou Créer. Échap annule. Survole un dossier pour créer un sous-dossier, le renommer ou le supprimer une fois vide. Plume accepte jusqu’à 16 niveaux. La vue d’un dossier inclut ses descendants.
- Glisse une note ou un dossier sur son nouveau parent, ou sur « Sans dossier » pour le remettre à la racine. Le bouton de déplacement dans l’éditeur offre aussi une liste de destinations.
- Clique sur l’étoile pour retrouver la note dans Favoris. Plume conserve les dossiers vides et les favoris sur GitHub grâce à des fichiers vides réservés `.plume-folder` et `.plume-star-<nom du fichier>`. Garde des noms de fichiers uniques dans tout le carnet pour les favoris.
- Écris #projet ou #équipe/data dans le texte. Clique sur une étiquette pour filtrer les notes. Une nouvelle note créée dans cette vue reprend l’étiquette.
- Le bouton lune ou soleil mémorise le thème sur cet appareil. ⌘ ⇧ F masque les colonnes pour écrire. Échap les réaffiche.
- Les titres Markdown commençant par `# ` s’éditent dans le champ titre. Les autres fichiers restent intégralement dans le corps tant que tu ne leur ajoutes pas de titre.

## Entête des fichiers

Certains outils (Obsidian, captures web) placent en haut du fichier un bloc entre deux lignes `---`. Plume le range sous le titre, sur une ligne : le site d’origine et la date. Clique sur la date pour lire ou modifier les champs. **MD** montre l’entête en texte brut.

Le bouton **Ajouter une entête** de la barre d’outils en crée une avec un lien, la date du jour et des étiquettes. Tu peux aussi coller une entête au début d’une note : elle se range toute seule.

- Le titre vient du `# …` de la note, sinon du champ `title` de l’entête. Dans ce second cas, renommer la note met ce champ à jour.
- Les `tags` de l’entête s’ajoutent aux étiquettes de la note.
- Plume ne modifie rien d’autre dans l’entête. Une entête mal formée reste affichée dans le texte.

## Importer dans Plume

**⌘ ⇧ I** ouvre l’import. Colle une URL HTTPS publique pour lire un article, le README d’un dépôt GitHub ou un fichier Markdown. Plume ne se connecte pas aux sites avec tes identifiants. Une page qui nécessite du JavaScript ou une connexion peut donner un résultat incomplet.

Pour les fichiers locaux, sélectionne des fichiers Markdown ou texte UTF-8, ou un dossier complet. La structure du dossier choisi est recréée, avec des noms adaptés si nécessaire. Les fichiers cachés et node_modules sont ignorés. Les images Markdown locales doivent faire partie de la sélection. Limites par lot : 500 notes, 3 Mo par fichier texte et 25 Mo de texte au total.

Vérifie l’aperçu, la destination et les étiquettes avant de valider. Chaque import crée de nouvelles notes sans écraser celles du carnet. La copie des images en ligne est facultative et contacte leurs serveurs lors de la validation. Sauf exclusion, le contenu importé rejoint la synchronisation habituelle, y compris les URL des sources. Évite les liens contenant des jetons.

Pour les imports web, écris sous **Mes annotations**. Le bouton **Actualiser** compare le texte à la demande. Les modifications du corps importé déclenchent une proposition de copie. Une référence Markdown en fin de fichier conserve l’URL, la date et l’empreinte du contenu. L’éditeur masque cette ligne.

## Écrire avec une IA

**⌘ J** ou le bouton **IA** ouvre l’assistant. Il utilise les outils déjà installés et connectés sur ton Mac, sans clé à saisir dans Plume :

- **Claude** avec [Claude Code](https://claude.com/claude-code). Le texte est envoyé à Anthropic.
- **Codex** avec [Codex CLI](https://developers.openai.com/codex/cli). Le texte est envoyé à OpenAI.
- **Copilot** avec [Copilot CLI](https://github.com/github/copilot-cli). Le texte est envoyé à GitHub.
- **Antigravity** avec [Antigravity CLI](https://antigravity.google/product/antigravity-cli) (`agy`). Le texte est envoyé à Google.
- **Apple Intelligence**, le modèle intégré à macOS 26 ou plus récent, sur un Mac compatible. Active-le dans **Réglages Système → Apple Intelligence et Siri**. Il ne demande ni compte ni installation, et le texte reste sur le Mac.
- **Ollama** avec chacun de tes modèles. L’application Ollama doit être ouverte. Les modèles locaux gardent le texte sur le Mac. Ceux hébergés par Ollama sont signalés « en ligne ».

Choisis l’outil, puis le modèle. Seuls les outils installés apparaissent, et Plume retient ton dernier modèle pour chacun. Certains modèles listés peuvent être refusés selon ton abonnement.

Sélectionne un passage, ou rien pour traiter toute la note, puis choisis **Relire**, **Enrichir**, **Résumer** ou **Titre et #**. Le champ libre sert à une demande sur ce texte, à un sujet pour **Écrire une note**, ou à une question pour **Demander au carnet**.

**Demander au carnet** cherche les passages utiles dans toutes tes notes, sur ton Mac, puis les transmet au modèle choisi. La note ouverte n’a pas de priorité : pour l’interroger seule, utilise **Demander**. La réponse cite ses sources : clique sur un numéro pour ouvrir la note. Un modèle en ligne ne reçoit jamais les notes à cadenas. Avec un modèle local, une note créée à partir d’une réponse qui a pu s’appuyer sur elles est verrouillée d’office.

- L’IA ne modifie jamais une note seule. Relis la proposition, puis choisis **Remplacer**, **Insérer dessous** ou **Nouvelle note**. ⌘ Z annule. Si le texte a changé entre-temps, Plume refuse de l’écraser.
- Rien n’est envoyé avant un clic sur une action. Seuls le texte traité, le titre et ta demande sont transmis, ou les extraits de notes pour une question au carnet. Les images ne le sont pas.
- Une note gardée sur ce Mac n’est accessible qu’à Apple Intelligence et aux modèles Ollama locaux.
- Apple Intelligence convient aux tâches courtes : relire, résumer, trouver un titre, mettre en forme une dictée. Il accepte environ 5 500 caractères à la fois pour une relecture, peut oublier un passage ou mal résumer un fait, et ne cherche pas les contradictions.
- Claude, Codex, Copilot et Antigravity sont lancés dans un dossier vide, sans accès au terminal, à tes fichiers ni à tes extensions, même si une note le demande.
- Une IA peut se tromper. Vérifie les faits, surtout avec un petit modèle local.

### Ce qui part, et ce qui reste

- Avant un envoi à un modèle en ligne, Plume repère sur ton Mac les e-mails, téléphones, IBAN, cartes, numéros de sécurité sociale, mots de passe, clés d’accès et noms de personnes, plus les mots de ta liste. Il les remplace par des repères comme `⟦Personne 1⟧`, puis remet les vraies valeurs dans la réponse.
- Une fenêtre montre ce qui est masqué, le texte exact et une estimation des tokens. Décoche ce qui peut partir tel quel.
- Si macOS ne peut pas repérer les noms, par exemple parce que son modèle de langue manque, Plume le dit et n’envoie rien.
- La détection peut manquer un nom ou en voir un de trop. Elle ne remplace pas le cadenas pour une note vraiment confidentielle.
- **Contradictions** compare la note ouverte à celles qui s’en rapprochent le plus. Plume ne montre que les passages dont les deux citations existent mot pour mot, mais une contradiction peut lui échapper.

## Dicter une note

Clique sur le micro ou utilise ⌘ ⇧ D, parle, puis **Terminer**. La transcription est faite par macOS, sur ton Mac, et l’enregistrement est effacé aussitôt. La première fois, macOS peut télécharger la voix française. **Mettre en forme** corrige la ponctuation avec Apple Intelligence ou un modèle Ollama local. La dictée demande macOS 26 ou une version plus récente.

## Consulter le carnet depuis Claude Code ou Codex

Dans les réglages, active **Laisser ces outils consulter le carnet**, puis clique sur **Connecter**. Plume s’ajoute à la configuration de l’outil. Il peut alors chercher et lire tes notes, sans les modifier, même quand Plume est fermée. Ce qu’il lit part en ligne vers son service : les notes à cadenas sont exclues et le masquage s’applique. L’accès est coupé par défaut et se coupe à tout moment dans les réglages.

## Capture rapide

**⌃ ⌥ Espace**, depuis n’importe quelle app, ouvre une petite barre. Écris, puis **Entrée** : la barre disparaît et tu reprends où tu en étais. Appuie une seconde fois sur le raccourci pour dicter. ⇧ Entrée va à la ligne, Échap annule.

- Le texte rejoint la **note du jour**, dans le dossier `Journal`, précédé de l’heure. Tu peux aussi choisir **Nouvelle note**.
- Le cadenas garde la capture sur ce Mac. Elle va alors dans une note du jour séparée, jamais envoyée sur GitHub.
- Une dictée est transcrite par macOS, puis nettoyée par Apple Intelligence s’il est disponible. Si le résultat s’éloigne de tes mots, Plume garde la transcription d’origine.
- Le texte est enregistré sur le disque avant que la barre se ferme. S’il n’a pas pu être rangé, Plume réessaie plus tard.
- Fermer la fenêtre laisse Plume dans la barre des menus. ⌘ Q quitte. Le micro ne s’ouvre que lorsque tu dictes.

Le raccourci, la destination, le nettoyage et l’ouverture au démarrage du Mac se choisissent dans les réglages, où tout peut aussi être coupé.

## Réglages

L’engrenage ou ⌘ , ouvre les réglages. Chaque fonction s’y coupe séparément. Tu peux interdire tout modèle en ligne et limiter la taille des questions au carnet. Les liens proposés, le masquage et la dictée travaillent sur ton Mac et ne consomment aucun token.

## Relier les notes

Tape `[[` puis quelques lettres, ou clique sur le maillon dans la barre d’édition, pour citer une autre note. Un texte sélectionné devient le lien. ⌘ clic ouvre le lien dans l’éditeur, un clic suffit dans l’aperçu. Sous le texte, Plume montre les notes citées et celles qui citent la note ouverte. Renommer une note met à jour les liens qui pointent vers elle.

Ajoute `#` pour viser un passage : `[[Note#` propose les titres puis les paragraphes de cette note, `[[#` ceux de la note ouverte. Pour un paragraphe, Plume ajoute à la fin de celui-ci un petit repère comme `^a1b2c3`, discret dans l’éditeur et masqué dans l’aperçu et le PDF. La syntaxe est celle d’Obsidian. Si tu modifies ensuite un titre de section, les liens vers ce titre ouvrent toujours la note, mais plus le passage.

Sous le texte, **À relier ?** propose des notes qui parlent du même sujet, ou dont le titre est déjà écrit. Clique pour ajouter le lien, ou sur × pour ne plus voir la proposition.

**Graphe**, dans la barre latérale ou avec ⌘ ⇧ G, dessine les notes et leurs liens. Survole un point pour voir ses voisins, clique pour ouvrir la note, fais glisser pour te déplacer et utilise la molette pour zoomer. Tu peux te limiter à l’entourage de la note ouverte ou ajouter les étiquettes. Il est calculé sur ton Mac.

Les notes à cadenas ne sont pas proposées depuis une note synchronisée, pour que leur titre ne parte pas sur GitHub.

## Corbeille et historique

- **Corbeille**, dans la barre latérale, garde les notes supprimées. Tu peux les relire, les restaurer dans leur dossier ou les supprimer définitivement. Supprimer un dossier y envoie toutes ses notes en une fois.
- Une note supprimée avec une version antérieure à la 1.2 revient sans dossier et avec un cadenas, car son origine n’était pas enregistrée.
- L’horloge, dans la barre du haut, ouvre l’**historique** de la note : une version par synchronisation, avec les différences. Si le texte remplacé n’a jamais été synchronisé, une copie part dans la Corbeille. Sans dépôt GitHub, il n’y a pas d’historique.
- Une image qu’aucune note synchronisée n’utilise plus quitte GitHub. Son fichier reste sur ce Mac.

## Garder une note ou un dossier sur ce Mac

- Clique sur le cadenas à côté de **Nouvelle note** pour créer une note locale dès le départ. Tu peux aussi cocher **Garder sur ce Mac** pendant la création d’un dossier ou un import.
- Pour une note existante, utilise le cadenas dans la barre du haut. Pour un dossier, survole son nom et clique sur le cadenas. Le réglage couvre aussi les sous-dossiers, les nouvelles notes et leurs favoris.
- Le cadenas fermé indique une exclusion sur cet appareil. Pour reprendre la synchronisation, clique à nouveau dessus. Si le choix est hérité, réactive d’abord le dossier parent. Une note sortie d’un dossier exclu reste locale jusqu’à réactivation explicite.
- Plume conserve les fichiers Markdown sur le disque. Ce réglage ne chiffre pas les fichiers. Les images utilisées uniquement par des notes exclues ne sont pas envoyées. Une image partagée avec une note synchronisée suit cette dernière.
- Verrouiller une note ou un dossier déjà envoyé retire sa copie de GitHub à la prochaine synchronisation, avec ses favoris et les images qu’aucune autre note n’utilise. Sur tes autres appareils, la note part dans la Corbeille. Si l’un d’eux l’avait modifiée entre-temps, sa version est d’abord enregistrée ici, verrouillée.
- Les anciennes versions restent lisibles dans l’historique Git du dépôt. Pour les effacer vraiment, connecte Plume à un nouveau dépôt privé puis supprime l’ancien.
- Les cadenas sont propres à ce Mac. Une note créée sur un autre appareil dans un dossier du même nom n’est ni téléchargée ici ni retirée de GitHub.
- Si le fichier de réglages devient illisible, Plume le met de côté, prévient et s’ouvre avec les notes intactes. GitHub est alors déconnecté et les cadenas sont à remettre avant de le reconnecter.

## Connecter GitHub

1. Clique sur **Connecter GitHub** puis **Se connecter à GitHub**. Plume utilise GitHub CLI (`gh`) installé sur le Mac. Si nécessaire, autorise la connexion dans le navigateur avec le code affiché.
2. Choisis un dépôt privé accessible en écriture ou crée un nouveau dépôt privé dans ton compte personnel. Relis le compte et le dépôt affichés avant de confirmer. Les personnes ayant accès au dépôt peuvent lire les notes synchronisées.
3. Sur une autre machine, sélectionne le même dépôt. Pour changer de dépôt, clique sur le nom du carnet puis sur **Choisir ou créer un autre dépôt**. Les notes synchronisables locales rejoignent le nouveau dépôt après confirmation. L’ancien dépôt reste intact.

Le mode **Utiliser une URL Git** reste disponible à la première connexion pour HTTPS ou SSH avec les accès Git locaux. Vérifie toi-même la visibilité en mode manuel. Les anciennes connexions restent inchangées.

Le dossier distant est `Notes/` sur la branche par défaut (main pour un dépôt vide). Plume parcourt aussi les sous-dossiers. Seuls les fichiers de notes en UTF-8 dont le nom correspond à `^[a-z0-9][a-z0-9_-]{0,149}\.md$` sont gérés. Les autres fichiers, notamment le README à la racine, sont préservés. Utilise des fichiers ordinaires sans mode exécutable. Pour importer un ancien carnet, copie d’abord ses fichiers compatibles dans Notes/ sur GitHub.

Plume synchronise au démarrage, après 8 secondes sans saisie et toutes les deux minutes. En cas d’échec, le texte reste sur le disque. Vérifie les accès Git et clique sur « Synchroniser ». Aucun push forcé. Si deux appareils modifient une même note, les deux textes sont conservés dans des fichiers distincts. En cas de conflit modification/suppression, le texte modifié est conservé. Une suppression normale se propage à la prochaine synchro. L’historique Git contient également les versions déjà envoyées.

## Tests

`npm test` utilise des dépôts Git temporaires et une interface simulée avec jsdom. Aucun accès GitHub nécessaire. Les sources de l’application et le dépôt des notes sont indépendants.

## Distribuer une version

Sur macOS, `npm run dist:mac` crée l’application, le DMG de l’architecture courante et sa somme SHA-256 dans `dist/`. `npm run dist:intel` crée la version Intel dans `dist/x64/`, à partir de l’Electron officiel dont la somme est vérifiée. Pour vérifier l’image de la première version sur Apple Silicon, exécute `cd dist && shasum -a 256 -c Plume-1.0.0-arm64.dmg.sha256`.

Après mise à jour de la version npm et du journal des changements, un tag Git correspondant à la version (par exemple `v1.0.0`) déclenche les tests, construit les versions Apple Silicon et Intel, puis crée un brouillon GitHub Releases ou complète la version si elle existe déjà. Vérifie le DMG avant de publier le brouillon. Pour un fork, adapte le champ `repository.url` avant compilation pour que Plume vérifie le bon dépôt.

Pour activer l’installation automatique sur Mac, compile avec une identité **Developer ID Application** dans `PLUME_SIGN_IDENTITY` et un profil du trousseau pour notarytool dans `PLUME_NOTARY_PROFILE`. La commande de distribution soumet alors l’application à Apple, agrafe le ticket et produit également le ZIP et le flux JSON pour Squirrel.Mac. Remplace les fichiers communautaires du brouillon par le DMG signé au niveau de l’application, sa somme, le ZIP et le JSON de cette même compilation. Adapte les notes de version et conserve cette identité pour les versions suivantes. Le premier passage de la version communautaire à la version signée est manuel.

## Licence

Plume est distribué sous licence [MIT](LICENSE). Les dépendances conservent leurs licences respectives.
