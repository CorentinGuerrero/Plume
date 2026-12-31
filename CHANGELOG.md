# Historique de Plume

## 1.3.1

- Entête `---` des fichiers venus d’Obsidian ou d’un outil de capture web : elle tient sur une ligne sous le titre, avec le lien et la date, et se déplie en champs modifiables. Le bouton Entête en ajoute une à n’importe quelle note. Son titre et ses `tags` sont reconnus. Elle n’apparaît ni dans le texte, ni dans le PDF.
- Antigravity (`agy`), l’outil de Google, rejoint les moteurs d’IA en ligne.
- Copilot et les autres outils sont aussi trouvés quand Homebrew est installé dans le dossier personnel (`~/homebrew`).
- Copilot n’est plus annoncé « pas connecté » lorsque GitHub CLI n’est pas connecté sur le Mac.

## 1.3.0

- Version pour les Mac Intel, avec macOS 12 ou plus récent. Apple Intelligence n’y est pas disponible.
- Apple Intelligence comme moteur d’IA, sur ce Mac, sans compte ni installation (macOS 26 ou plus récent, Mac compatible). Utilisable avec les notes à cadenas et pour mettre en forme une dictée.
- Capture rapide : ⌃ ⌥ Espace ouvre une petite barre depuis n’importe quelle app. Le texte, tapé ou dicté, rejoint la note du jour ou une nouvelle note. Raccourci, destination et nettoyage se règlent.
- Fermer la fenêtre garde Plume dans la barre des menus lorsque la capture rapide est active. ⌘ Q quitte.

## 1.2.0

- Assistant IA avec Claude Code, Codex, Copilot et Ollama, avec choix du modèle : relire, enrichir, résumer, proposer un titre et des étiquettes, écrire une note. Chaque proposition se relit avant d’être appliquée.
- Les notes gardées sur ce Mac sont réservées aux modèles locaux.
- Un élément « Sur ce Mac » n’est plus conservé sur GitHub : le verrouiller retire du dépôt la copie déjà envoyée, ses favoris et ses images.
- Question à tout le carnet, avec les notes sources citées. Les notes à cadenas restent réservées aux modèles locaux.
- Liens entre notes avec `[[`, notes liées affichées sous le texte et liens mis à jour au renommage.
- Liens vers un titre ou un paragraphe avec `[[Note#`, dans la syntaxe d’Obsidian.
- Graphe des notes et de leurs liens (⌘ ⇧ G), avec étiquettes et entourage de la note ouverte.
- Masquage des données sensibles avant l’envoi à une IA en ligne, avec aperçu du texte exact et estimation des tokens.
- Dictée transcrite sur le Mac, mise en forme par un modèle local (macOS 26 ou plus récent).
- Liens proposés entre les notes proches et recherche de contradictions.
- Accès facultatif au carnet, en lecture seule, pour Claude Code et Codex.
- Page de réglages (⌘ ,).
- Corbeille dans l’app : relire, restaurer, vider. Un dossier se supprime avec tout son contenu.
- Historique d’une note : versions synchronisées, différences et restauration.
- Les images qu’aucune note synchronisée n’utilise plus quittent GitHub.
- Schémas Mermaid (flowchart, séquence, Gantt…) aux couleurs de Plume dans l’éditeur, l’aperçu et le PDF.
- ⌘ ⌫ supprime la note ouverte lorsqu’aucun texte n’est en cours d’édition.

## 1.0.0

- Application en TypeScript avec vérification des échanges entre Electron et l’éditeur.
- Édition Markdown en direct, tableaux modifiables cellule par cellule, images et export PDF.
- Dossiers imbriqués, glisser-déposer, favoris, étiquettes, thème sombre et mode concentration.
- Import de pages web, de README, de fichiers et de dossiers.
- Synchronisation GitHub facultative avec exclusions locales par note ou dossier.
- Distribution macOS Apple Silicon et détection des nouvelles versions sur GitHub.
