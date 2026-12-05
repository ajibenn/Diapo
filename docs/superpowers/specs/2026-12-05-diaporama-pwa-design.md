# Document de conception — Application de montage photo (PWA)

## 1. Intention et contexte

Créer une application mobile sur mesure, sobre et intuitive, permettant à un proche (sur Xiaomi 11/12 Android) de réaliser facilement un diaporama photo avec transitions et musique, sans menus superflus ni habillage artificiel.

L'utilisateur final n'a pas trouvé d'application existante correspondant simplement à ce besoin pour un usage ponctuel (voire unique). L'application sera d'abord testée directement sur le téléphone du créateur (Xiaomi 13 sous Android 13, connecté en USB via ADB, identifiant `591193900013`), puis partagée via un simple lien Web installable. En cas de bug ou d'ajustement nécessaire après livraison, les mises à jour doivent se déployer automatiquement à distance sans renvoyer de fichier APK.

---

## 2. Objectifs, hors-périmètre et anti-objectifs

### Objectifs (V1)
- **Timeline photo tactile** : ajouter plusieurs photos depuis la galerie, les réorganiser librement par glisser-déposer.
- **Contrôle du rythme** : régler la durée d'affichage de chaque photo (et pouvoir appliquer une durée à toutes les photos en un geste).
- **Transitions variées** : choisir parmi plusieurs styles de transition entre chaque paire de photos (avec option « Appliquer à toutes »).
- **Piste musique séquentielle** : ajouter une ou plusieurs musiques à la suite depuis le téléphone, découper (cut) le début et la fin de chaque morceau, régler le volume et appliquer un fondu d'entrée / sortie vers `0 %`. Si la musique dépasse les photos, possibilité de **boucler les photos jusqu'à la fin de la musique** ou de laisser un fond noir.
- **Aperçu fidèle à tout moment** : lecture fluide et synchronisée (images + transitions + musique) directement dans l'éditeur avant d'exporter.
- **Export vidéo réel en local** : générer un fichier MP4 (vidéo + audio) directement sur le téléphone, prêt à être enregistré ou partagé.
- **Mises à jour automatiques à distance** : chaque ouverture récupère silencieusement la dernière version publiée.

### Hors-périmètre (V1)
- Comptes utilisateur, authentification ou sauvegarde cloud.
- Bibliothèque multi-projets complexe ou historique d'édition en nuage.
- Filtres photo avancés, autocollants, cadres décoratifs ou éditeur de texte animé.
- Import et découpage de clips vidéo (uniquement des photos fixes + une piste audio).

### Anti-objectifs
- Aucun wording artificiel, mièvre ou connoté IA (pas de « App pour Baboo », pas de textes d'assistance bavards).
- Aucune publicité, aucun filigrane sur l'export, aucun menu caché ou réglage technique superflu.
- Aucun décalage visuel ou sonore entre ce qui est joué dans l'aperçu et ce qui est produit dans la vidéo finale.
- Aucune manipulation manuelle d'APK à renvoyer pour appliquer un correctif.

---

## 3. Contraintes

- **Appareils cibles** : smartphones Xiaomi sous Android (Chrome Android). Test initial sur Xiaomi 13 / Android 13 (`2209116AG`, `591193900013`) via `adb reverse` ; utilisation finale sur Xiaomi 11/12 Android.
- **Confidentialité et traitement local** : 100 % du traitement (redimensionnement des images, décodage audio, rendu et encodage MP4) s'exécute localement sur le téléphone. Aucune photo ni musique n'est envoyée sur un serveur.
- **Mises à jour silencieuses** : l'application doit pouvoir se mettre à jour automatiquement à l'ouverture suivante dès qu'une nouvelle version est déployée.
- **Environnement de développement** : Windows, Node.js (`v22.14.0`), Git, ADB configuré ; aucun SDK Android installé (pas de compilation APK locale nécessaire).

---

## 4. Approches envisagées et choix retenu

Trois approches techniques ont été évaluées :

1. **Application Web installable (PWA) avec export MP4 local via WebCodecs — *Retenue***
   - *Principe* : application Web responsive installable sur l'écran d'accueil en plein écran (`standalone`), avec traitement 100 % navigateur (Canvas 2D + WebCodecs + muxer MP4).
   - *Avantages* : aucun APK à installer ni sources inconnues à autoriser ; mises à jour 100 % automatiques et instantanées à distance ; test en direct par câble USB sur le Xiaomi 13 ; aucun SDK Android requis.
   - *Compromis* : s'appuie sur le moteur WebCodecs de Chrome Android (très adapté au 1080p sur des diaporamas photo, moins adapté à du montage vidéo 4K long).

2. **Application Android « coquille » (APK léger + interface chargée à distance)**
   - *Principe* : wrapper natif minimal (Capacitor/WebView) embarqué dans un premier APK.
   - *Compromis* : oblige à installer le SDK Android sur le PC, compiler un APK et faire autoriser les sources inconnues sur le téléphone du destinataire, pour un résultat quasi identique à la PWA.

3. **Application Android native (Kotlin) avec module de mise à jour intégré**
   - *Principe* : application Android pure utilisant `MediaCodec`.
   - *Compromis* : Android interdit la mise à jour silencieuse hors Play Store (validation manuelle requise à chaque correctif) et demande une configuration SDK complète (~2–3 Go) avec des itérations plus lentes.

**Décision :** l'utilisateur a validé l'**approche 1 (PWA)**.

---

## 5. Interface et parcours utilisateur (mobile-first)

L'interface tient sur un écran principal unique, sombre et épuré, pensé pour une prise en main à une main sur téléphone.

- **Identité par défaut *(proposition)*** : nom sobre et neutre **Diapo** (sans mention personnelle ni texte superflu), facilement modifiable.

### Zone haute (~45 % de l'écran) — Aperçu et export
- **Lecteur d'aperçu fidèle** : affiche en temps réel le rendu exact du montage (cadrage, transitions, musique synchronisée).
- **Barre supérieure compacte** :
  - Sélecteur de format : `9:16` (portrait, **défaut proposé**), `16:9` (paysage), `1:1` (carré).
  - Bascule globale de cadrage *(proposition)* : **Adapter (fond flouté)** par défaut pour préserver l'intégralité des photos sans couper les sujets, ou **Remplir (recadré)**.
  - Bouton discret **Nouveau** *(décision ajoutée)* pour vider le brouillon en cours (avec confirmation) et repartir de zéro.
  - Bouton **Exporter** bien accessible.
- **Contrôles de lecture** : bouton Lecture / Pause, curseur temporel manipulable (scrubbing), affichage temps courant / durée totale (`00:12 / 00:36`).

### Zone médiane — Timeline photo tactile
- **Bandeau horizontal défilant** affichant les vignettes des photos dans l'ordre du montage.
- **Bouton `+`** (au début ou à la fin de la timeline) pour sélectionner et ajouter plusieurs photos d'un coup depuis la galerie du téléphone.
- **Glisser-déposer tactile** : maintenir et glisser une vignette pour changer l'ordre des photos de manière fluide.
- **Tap sur une photo** : ouvre un panneau contextuel compact sous/sur la timeline :
  - Durée d'affichage : `1 s` à `10 s` par pas de `0,5 s` (**`3 s` par défaut**).
  - Action rapide **Appliquer à toutes**.
  - Action **Supprimer** la photo de la timeline.
- **Pastille de transition entre deux photos** : un tap ouvre le sélecteur de style :
  - `Aucune` (coupe franche)
  - `Fondu enchaîné` (**défaut**)
  - `Fondu au noir`
  - `Glissé gauche`
  - `Glissé droite`
  - `Zoom doux`
  - `Flou enchaîné`
  - `Balayage`
  - Durée de transition fixe de `0,6 s`, automatiquement bornée à `< 50 %` de la plus courte des deux photos adjacentes pour éviter tout chevauchement invalide.
  - Action rapide **Appliquer à toutes**.

### Zone basse — Piste musique séquentielle
- **Ajout flexible** : bouton **+ Ajouter une musique** (`MP3`, `M4A`, `WAV`, `OGG` depuis le téléphone). Si le premier morceau est plus court que le diaporama, il est possible d'ajouter une autre musique à la suite.
- **Édition de chaque extrait audio** :
  - Nom du fichier et durée retenue.
  - **Découpe (cut) début et fin** : curseurs visuels pour ne garder que l'extrait voulu ou le couper exactement à la fin des photos.
  - **Fondus audio** : fondu d'entrée et **fondu de sortie vers `0 %`** activables/réglables (`1,5 s` par défaut).
  - Réglage du **volume**, réorganisation (si plusieurs morceaux) et suppression.
- **Règle de durée totale** : la durée du montage est `max(durée des photos, durée totale de la piste audio)`. Si la musique continue après la dernière photo, la vidéo bascule par défaut sur un **fond noir** jusqu'à la fin de la piste audio, ou **boucle les photos** en continu si l'option **Boucler** est activée sur la timeline.

### Modale d'export
- Progression claire en pourcentage (`Encodage en cours… 42 %`) avec possibilité d'**Annuler** proprement à tout moment.
- Une fois terminé : fichier MP4 prêt (**1080p**, **30 fps**, H.264 + AAC ou Opus selon le support matériel de l'appareil).
- Deux actions directes : **Enregistrer** (sauvegarde dans la galerie / téléchargements du téléphone) et **Partager** (via l'API native `navigator.share` si disponible sur l'appareil).

---

## 6. Architecture technique

### Socle applicatif et échelle cible
- **Stack** : Vite + React + TypeScript.
- **Échelle cible V1** : dimensionnée pour environ **30 photos (~1 à 2 minutes en 1080p)**, ce qui permet un muxage MP4 rapide et simple en mémoire (évolutif vers un flux écrit sur stockage local si les montages deviennent beaucoup plus longs).
- **Gestion mémoire des images** : lors de l'import, chaque photo est décodée (avec respect de l'orientation EXIF) et mise en cache dans une résolution adaptée à l'export (`max 1920 px` sur le grand côté) afin d'éviter toute saturation mémoire sur mobile.

### Moteur de rendu partagé (`renderFrame`)
- Une fonction pure et déterministe `renderFrame(ctx, timelineState, timeMs, assets)` dessine n'importe quel instant `t` sur un Canvas 2D (image courante, image suivante, progression de transition, cadrage fond flouté ou recadré). Pour tout instant `t` dépassant la durée totale des photos (lorsque la piste audio continue plus longtemps), `renderFrame` affiche un **écran noir** (ou boucle sur les photos via `t % duréePhotos` si `loopPhotos` est activé).
- **Aperçu temps réel** : boucle `requestAnimationFrame` pilotée par l'horloge haute précision de `AudioContext` lorsque la piste audio est présente (ou `performance.now()` sans musique), garantissant une synchronisation exacte.
- **Export vidéo** : la même fonction `renderFrame` est appelée image par image à pas fixe (`1 / 30 s`) pour produire exactement le même rendu que l'aperçu.

### Pipeline d'export local (WebCodecs + MP4)
- **Vidéo** : `VideoEncoder` (codec `avc1` / H.264, `1080p` selon le ratio choisi : `1080×1920` en 9:16, `1920×1080` en 16:9, `1080×1080` en 1:1, `30 fps`).
- **Audio** : `OfflineAudioContext` assemble les extraits audio en séquence (avec leurs découpes début/fin, volumes et fondus vers `0 %`) sur la durée totale `max(durée photos, durée audio)`. Encodage prioritaire via `AudioEncoder` en **AAC** (`mp4a.40.2`) ; si AAC n'est pas supporté nativement par le téléphone cible, repli automatique vers **Opus dans MP4** (natif WebCodecs, léger et lisible sur les lecteurs/galeries Android récents sans alourdir la PWA avec un encodeur WASM tant que la cible reste la sauvegarde galerie).
- **Conteneur** : muxage en MP4 (`mp4-muxer` avec `ArrayBufferTarget` en mémoire) puis création d'un `Blob` `video/mp4`.
- **Résilience** : vérification préalable de `VideoEncoder` / `AudioEncoder` et des codecs supportés au lancement de l'export, avec message clair et sans jargon si le navigateur ne supporte pas l'encodage requis.

### Persistance locale du brouillon *(décision par défaut)*
- Sur Xiaomi / MIUI, le système peut fermer un onglet en arrière-plan (y compris pendant la sélection de photos dans la galerie). Le montage en cours (fichiers médias importés, ordre, durées, transitions, musique) est donc **sauvegardé automatiquement en local** (IndexedDB / OPFS) et restauré à l'ouverture, avec un bouton **Nouveau** pour tout effacer proprement.

### PWA et mises à jour automatiques
- `manifest.webmanifest` configuré en mode `standalone`, thème sombre, icônes adaptées Android.
- **Service Worker** (`vite-plugin-pwa` ou équivalent) configuré pour télécharger les mises à jour automatiquement en arrière-plan, mais **appliquer le rechargement uniquement à l'ouverture suivante ou sur un état inactif** *(décision par défaut)*, afin de ne jamais interrompre un montage ou un export en cours.
- **Test USB** : serveur de dev Vite exposé au Xiaomi 13 via `adb reverse tcp:5173 tcp:5173`.
- **Hébergement** : déploiement statique HTTPS gratuit (Cloudflare Pages, Vercel ou GitHub Pages — choix final au moment du déploiement).

---

## 7. Points laissés au développeur

- Choix de la librairie ou implémentation pour le glisser-déposer tactile fluide sur mobile (ex. `@dnd-kit` avec capteur tactile ou gestionnaire Pointer Events dédié).
- Découpage interne des composants React, hooks et gestion d'état.
- Stratégie de préchargement / cache des bitmaps et flous d'arrière-plan pour maintenir 30–60 fps fluides pendant l'aperçu.
- Choix exact de l'hébergeur statique HTTPS parmi Cloudflare Pages / Vercel / GitHub Pages.

---

## 8. Propositions posées par défaut (à valider ou ajuster)

Les éléments suivants ont été proposés pour offrir un comportement cohérent sans surcharger la discussion :
1. **Nom neutre** : *Diapo* (modifiable).
2. **Format par défaut** : `9:16` (vertical téléphone), avec bascule possible vers `16:9` et `1:1`.
3. **Cadrage photo par défaut** : *Adapter avec fond flouté* (évite de couper des visages/sujets sur des photos horizontales mises en vertical), avec bascule vers *Remplir (recadré)*.
4. **Durée par défaut d'une photo** : `3 secondes` (réglable de `1 s` à `10 s` par pas de `0,5 s`).
5. **Catalogue de transitions** : Aucune, Fondu enchaîné (défaut), Fondu au noir, Glissé gauche, Glissé droite, Zoom doux, Flou enchaîné, Balayage (`0,6 s`).
6. **Fondu musique** : activé par défaut (`1,5 s` au début et à la fin).
7. **Persistance V1 *(décision par défaut)*** : pas de bibliothèque multi-projets, mais sauvegarde automatique locale (IndexedDB/OPFS) du montage en cours pour éviter toute perte si MIUI ferme l'appli en arrière-plan, accompagnée d'un bouton discret *Nouveau* pour repartir à zéro.
8. **Mises à jour sans interruption *(décision par défaut)*** : le Service Worker prépare les mises à jour en tâche de fond et ne recharge l'interface qu'à la réouverture (jamais en plein montage ou export).
