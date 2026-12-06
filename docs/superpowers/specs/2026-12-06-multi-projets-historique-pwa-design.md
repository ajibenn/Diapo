# Document de conception — Multi-projets, Historique Annuler/Rétablir et Installation PWA

## 1. Intention et contexte

Faire évoluer l'application **Diapo** (PWA existante sur `feat/diapo-pwa`) pour permettre à l'utilisateur final sur Xiaomi Android :
1. D'organiser plusieurs montages distincts sous forme de **projets sauvegardés** dans l'application (noms automatiques `Projet 1`, `Projet 2`…, renommables, supprimables).
2. De corriger facilement ses erreurs grâce à un historique **Annuler / Rétablir** (`↶` / `↷`) généreux, fiable et persistant par projet.
3. D'installer l'application en un clic depuis un bouton intégré dans l'interface, puis de recevoir les mises à jour à distance automatiquement.

---

## 2. Objectifs, hors-périmètre et anti-objectifs

### Objectifs
- **Écran d'accueil « Mes projets » au lancement à froid** : à l'ouverture réelle de l'application, afficher la liste des projets existants et un bouton `+ Nouveau projet`.
- **Retour direct depuis l'arrière-plan** : si l'application passe simplement en arrière-plan (ex. sélection de photos dans la galerie, réponse à un message, changement d'application) et revient au premier plan, rouvrir directement le projet qui était actif, sans repasser par l'écran d'accueil.
- **Sauvegarde automatique continue par projet** : chaque modification est persistée dans IndexedDB en temps réel ; aucun bouton « Sauvegarder » nécessaire, aucune perte en cas d'extinction du téléphone.
- **Gestion simple des projets** : nom par défaut (`Projet 1`, `Projet 2`…), renommage inline ou via modale simple, suppression (avec confirmation) et migration transparente d'un éventuel montage V1 déjà enregistré.
- **Historique Annuler / Rétablir (`↶` / `↷`) par projet** :
  - Accessible directement dans la barre supérieure de l'éditeur.
  - Propre à chaque projet et **conservé dans IndexedDB** même après avoir quitté le projet ou fermé l'application.
  - Capacité généreuse (**100 étapes** conservées par projet) sans saturation mémoire ni bug média lors d'annulation après suppression.
- **Bouton d'installation intégré** : capter `beforeinstallprompt` et afficher un bouton clair **Installer sur le téléphone** tant que l'application n'est pas déjà installée en mode `standalone`.

### Hors-périmètre
- Export/import de fichiers `.diapo` externes dans le gestionnaire de fichiers Android.
- Synchronisation cloud entre plusieurs appareils.
- Historique arborescent ou affichage détaillé de la liste des actions passées.

### Anti-objectifs
- Aucun crash ou fuite mémoire dû au stockage de bitmaps/blobs dans la pile d'historique.
- Aucun média manquant (vignette blanche) après avoir annulé la suppression d'une photo ou d'une musique.
- Aucune perte d'historique d'édition en changeant de projet ou en fermant l'application.

---

## 3. Contraintes et architecture retenue

### Approche retenue (seule voie adaptée)
Étendre la base IndexedDB existante (`diapo-draft-db`) et le store React actuel plutôt que d'introduire des fichiers externes (File System Access API peu homogène sur Android) ou un moteur par commandes inverses fragile :
- **Détection lancement à froid vs retour arrière-plan** :
  - L'identifiant du projet ouvert (`activeProjectId`) est conservé en mémoire de session (`sessionStorage`).
  - Au montage de l'application : si `sessionStorage` ne contient pas d'ID valide (ouverture réelle de l'app), l'utilisateur arrive sur la liste **Mes projets**.
  - S'il contient un `activeProjectId` existant dans la base (retour d'arrière-plan ou rechargement Chrome/MIUI pendant la galerie), l'application rouvre directement ce projet dans l'éditeur.
  - Le bouton **← Projets** dans l'éditeur efface `activeProjectId` de `sessionStorage` et ramène à la liste.

### Modèle de données multi-projets (IndexedDB `diapo-draft-db` v2)
- Store `projects` (clé = `projectId`) :
  - `id: string`
  - `name: string` (défaut : `Projet N`, plus petit entier >= 1 ou `max + 1` non utilisé)
  - `createdAt: number`, `updatedAt: number`
  - `state: ProjectState` (photos, clips audio, format, cadrage, boucle)
  - `history: { past: ProjectState[]; future: ProjectState[] }` (max 100 entrées dans `past`, instantanés JSON légers uniquement — **jamais** de `Blob` ou `ImageBitmap`).
- Store `media` (clé = `mediaId`) :
  - Stocke `{ buffer: ArrayBuffer, type: string }` comme en V1.
  - **Rétention sécurisée des médias pour `Annuler`** : lors de la suppression d'une photo ou d'une musique dans l'éditeur, son blob n'est **pas** supprimé tant que son `mediaId` apparaît encore dans `state`, `past` ou `future` du projet (ni dans aucun autre projet). Le nettoyage des blobs orphelins se fait uniquement lorsque le `mediaId` sort de la fenêtre des 100 étapes (ou lors de la suppression du projet entier).
- **Migration V1 → V2** : à la mise à niveau IndexedDB (ou au premier démarrage v2), si un brouillon V1 existait dans le store `project` (`current`) avec des photos ou de l'audio, il est converti automatiquement en `Projet 1` dans `projects` afin que les montages déjà testés sur le téléphone ne soient pas perdus.

### Comportement de l'historique (`↶` / `↷`)
- **Actions enregistrées** : ajout/suppression/réorganisation de photos ou musiques, changement de durée, changement de transition, « Appliquer à toutes », format (`9:16` / `16:9` / `1:1`), cadrage (`Fond flouté` / `Remplir`), option `Boucler`, découpe/volume/fondus audio.
- **Regroupement des curseurs continus** : les modifications successives d'un même curseur (durée photo, découpe audio début/fin, volume) dans un intervalle court (~`400 ms`) sur le même élément sont fusionnées en **une seule étape d'historique**, pour éviter de saturer la pile en glissant un slider.
- **Chargement des bitmaps lors d'un Annuler/Rétablir** : si `undo()` ou `redo()` rétablit une photo dont le `mediaId` a été libéré du cache mémoire `assets`, son `ImageBitmap` est rechargé à la volée depuis IndexedDB (`loadMediaBlob` + `loadPhotoAsset`).

### Interface utilisateur

#### Écran « Mes projets »
- En-tête : titre sobre **Diapo** + bouton **Installer sur le téléphone** (affiché uniquement si `beforeinstallprompt` est disponible et que l'app n'est pas déjà installée).
- Bouton principal **+ Nouveau projet** (crée immédiatement le projet `Projet N` et l'ouvre dans l'éditeur).
- Liste des projets triés par `updatedAt` décroissant :
  - Nom du projet (tap sur la carte pour ouvrir).
  - Résumé : nombre de photos, durée totale formatée (`mm:ss`), date relative/courte.
  - Bouton **Renommer** (édition rapide du nom, non vide).
  - Bouton **Supprimer** (avec confirmation rapide en 2 temps ou dialogue clair).

#### Barre supérieure de l'éditeur (`TopBar`)
- Bouton **← Projets** (retour à la liste, remplace l'ancien bouton `Nouveau` destructif).
- Boutons **↶** (Annuler, désactivé si `past.length === 0`) et **↷** (Rétablir, désactivé si `future.length === 0`).
- Nom discret ou rappel compact, sélecteur de format (`9:16` / `16:9` / `1:1`), bascule cadrage (`Fond flouté` / `Remplir`), et **Exporter**.
- Bouton **Installer** également accessible si non encore installé (optionnel/discret si déjà sur l'accueil).

---

## 4. Points laissés au développeur

- Détail visuel des cartes projets et de la saisie de renommage (input inline ou modale compacte).
- Stratégie exacte de regroupement/debounce des sliders dans le store.
- Délai ou modalité exacte du nettoyage des blobs orphelins en tâche de fond après dépassement des 100 étapes.

---

## 5. Décisions posées par défaut (à valider ou ajuster)

1. **Capacité d'historique** : **100 étapes** conservées par projet dans IndexedDB (`past` + `future`), avec regroupement des mouvements d'un même curseur (~`400 ms`).
2. **Détection lancement à froid vs retour d'arrière-plan** : utilisation de `sessionStorage` pour garder le projet ouvert lors d'un passage en arrière-plan (galerie, autre appli) et revenir sur la liste **Mes projets** lors d'une véritable réouverture.
3. **Migration transparente** : tout brouillon déjà créé dans la version précédente est automatiquement converti en `Projet 1` à la mise à jour, sans rien perdre.
4. **Rétention des médias** : une photo ou musique supprimée reste en mémoire IndexedDB tant qu'elle figure dans les 100 étapes d'historique du projet (pour garantir un `↶ Annuler` intact), puis est nettoyée automatiquement.
