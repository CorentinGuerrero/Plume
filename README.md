# Plume

Carnet Markdown pour macOS, avec sauvegarde locale puis synchronisation GitHub facultative.

## Installer Plume sur Mac Apple Silicon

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
- ⌘ S sauvegarde immédiatement et lance la synchronisation si le dépôt est connecté. Attends l’état « Synchronisé » avant de changer de machine. Si tu quittes avant le prochain envoi, les changements locaux repartent au démarrage suivant.

## Tableaux

- Utilise le bouton tableau pour insérer une grille. Les tableaux Markdown existants sont détectés automatiquement. Les blocs de code restent intacts.
- Clique sur une cellule pour modifier son Markdown. Tab et Maj + Tab passent d’une cellule à l’autre. Entrée passe à la ligne suivante et Échap annule la saisie en cours.
- Clique sur une case pour la cocher. Sur un lien HTTPS, ⌘ + clic ouvre la destination dans le navigateur.
- Les commandes sous le tableau permettent d’ajouter ou de supprimer des lignes et des colonnes. Le bouton MD affiche le Markdown brut de tous les tableaux de la note. Grille rétablit la vue éditable.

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

## Importer dans Plume

**⌘ ⇧ I** ouvre l’import. Colle une URL HTTPS publique pour lire un article, le README d’un dépôt GitHub ou un fichier Markdown. Plume ne se connecte pas aux sites avec tes identifiants. Une page qui nécessite du JavaScript ou une connexion peut donner un résultat incomplet.

Pour les fichiers locaux, sélectionne des fichiers Markdown ou texte UTF-8, ou un dossier complet. La structure du dossier choisi est recréée, avec des noms adaptés si nécessaire. Les fichiers cachés et node_modules sont ignorés. Les images Markdown locales doivent faire partie de la sélection. Limites par lot : 500 notes, 3 Mo par fichier texte et 25 Mo de texte au total.

Vérifie l’aperçu, la destination et les étiquettes avant de valider. Chaque import crée de nouvelles notes sans écraser celles du carnet. La copie des images en ligne est facultative et contacte leurs serveurs lors de la validation. Sauf exclusion, le contenu importé rejoint la synchronisation habituelle, y compris les URL des sources. Évite les liens contenant des jetons.

Pour les imports web, écris sous **Mes annotations**. Le bouton **Actualiser** compare le texte à la demande. Les modifications du corps importé déclenchent une proposition de copie. Une référence Markdown en fin de fichier conserve l’URL, la date et l’empreinte du contenu. L’éditeur masque cette ligne.

## Garder une note ou un dossier sur ce Mac

- Clique sur le cadenas à côté de **Nouvelle note** pour créer une note locale dès le départ. Tu peux aussi cocher **Garder sur ce Mac** pendant la création d’un dossier ou un import.
- Pour une note existante, utilise le cadenas dans la barre du haut. Pour un dossier, survole son nom et clique sur le cadenas. Le réglage couvre aussi les sous-dossiers, les nouvelles notes et leurs favoris.
- Le cadenas fermé indique une exclusion sur cet appareil. Pour reprendre la synchronisation, clique à nouveau dessus. Si le choix est hérité, réactive d’abord le dossier parent. Une note sortie d’un dossier exclu reste locale jusqu’à réactivation explicite.
- Plume conserve les fichiers Markdown sur le disque. Ce réglage ne chiffre pas les fichiers. Les images utilisées uniquement par des notes exclues ne sont pas envoyées. Une image partagée avec une note synchronisée suit cette dernière.
- Les versions déjà envoyées restent sur GitHub, dans l’historique et sur les autres appareils. Pendant l’exclusion, Plume ne leur applique aucune modification, y compris les suppressions locales. Les réglages restent dans le profil de ce Mac.
- Si le fichier de réglages devient illisible, Plume le met de côté, prévient et s’ouvre avec les notes intactes. GitHub est alors déconnecté et les cadenas sont à remettre avant de le reconnecter.

## Connecter GitHub

1. Clique sur **Connecter GitHub** puis **Se connecter à GitHub**. Plume utilise GitHub CLI (`gh`) installé sur le Mac. Si nécessaire, autorise la connexion dans le navigateur avec le code affiché.
2. Choisis un dépôt privé accessible en écriture ou crée un nouveau dépôt privé dans ton compte personnel. Relis le compte et le dépôt affichés avant de confirmer. Les personnes ayant accès au dépôt peuvent lire les notes synchronisées.
3. Sur une autre machine, sélectionne le même dépôt. Pour changer de dépôt, clique sur le nom du carnet puis sur **Choisir ou créer un autre dépôt**. Les notes synchronisables locales rejoignent le nouveau dépôt après confirmation. L’ancien dépôt reste intact.

Le mode **Utiliser une URL Git** reste disponible à la première connexion pour HTTPS ou SSH avec les accès Git locaux. Vérifie toi-même la visibilité en mode manuel. Les anciennes connexions restent inchangées.

Le dossier distant est `Notes/` sur la branche par défaut (main pour un dépôt vide). Plume parcourt aussi les sous-dossiers. Seuls les fichiers de notes en UTF-8 dont le nom correspond à `^[a-z0-9][a-z0-9_-]{0,149}\.md$` sont gérés. Les autres fichiers, notamment le README à la racine, sont préservés. Utilise des fichiers ordinaires sans mode exécutable. Pour importer un ancien carnet, copie d’abord ses fichiers compatibles dans Notes/ sur GitHub.

Plume synchronise au démarrage, après 8 secondes sans saisie et toutes les deux minutes. En cas d’échec, le texte reste sur le disque. Vérifie les accès Git et clique sur « Synchroniser ». Aucun push forcé. Si deux appareils modifient une même note, les deux textes sont conservés dans des fichiers distincts. En cas de conflit modification/suppression, le texte modifié est conservé. Une suppression normale se propage à la prochaine synchro. Le dossier Corbeille, voisin du dossier local Notes, conserve les copies supprimées. L’historique Git contient également les versions déjà envoyées.

## Tests

`npm test` utilise des dépôts Git temporaires et une interface simulée avec jsdom. Aucun accès GitHub nécessaire. Les sources de l’application et le dépôt des notes sont indépendants.

## Distribuer une version

Sur macOS, `npm run dist:mac` crée l’application, le DMG de l’architecture courante et sa somme SHA-256 dans `dist/`. Pour vérifier l’image de la première version sur Apple Silicon, exécute `cd dist && shasum -a 256 -c Plume-1.0.0-arm64.dmg.sha256`.

Après mise à jour de la version npm et du journal des changements, un tag Git correspondant à la version (par exemple `v1.0.0`) déclenche les tests et la création d’un brouillon GitHub Releases. Vérifie le DMG avant de publier le brouillon. Pour un fork, adapte le champ `repository.url` avant compilation pour que Plume vérifie le bon dépôt.

Pour activer l’installation automatique sur Mac, compile avec une identité **Developer ID Application** dans `PLUME_SIGN_IDENTITY` et un profil du trousseau pour notarytool dans `PLUME_NOTARY_PROFILE`. La commande de distribution soumet alors l’application à Apple, agrafe le ticket et produit également le ZIP et le flux JSON pour Squirrel.Mac. Remplace les fichiers communautaires du brouillon par le DMG signé au niveau de l’application, sa somme, le ZIP et le JSON de cette même compilation. Adapte les notes de version et conserve cette identité pour les versions suivantes. Le premier passage de la version communautaire à la version signée est manuel.

## Licence

Plume est distribué sous licence [MIT](LICENSE). Les dépendances conservent leurs licences respectives.
