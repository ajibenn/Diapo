# Document de conception — Nouvelles transitions, Mode Auto intelligent et Persistance renforcée

## 1. Intention et contexte

Enrichir l'application **Diapo** (déjà déployée sur `https://ajibenn.github.io/Diapo/`) suite aux retours directs du destinataire :
1. **Protéger au mieux les projets sauvegardés** contre les purges automatiques du système Android/Xiaomi sans rien casser ni modifier dans la base existante.
2. **Enrichir le catalogue de transitions** avec des effets visuels expressifs et lisibles (rotation, carte retournée, rideau/portillon, flou franc, et formes animées rond, cœur, étoile, losange, hexagone).
3. **Ajouter un bouton « Auto » intelligent** (activable volontairement, non imposé) qui choisit des transitions pertinentes en analysant légèrement les images en local (sans IA ni aléatoire aveugle).

---

## 2. Objectifs, hors-périmètre et anti-objectifs

### Objectifs
- **Protection stockage non destructive** : appeler `navigator.storage.persist()` au démarrage de l'application (lorsqu'il est supporté par le navigateur) sans toucher à `DB_NAME` (`diapo-draft-db`), `DB_VERSION` (`2`), ni aux données existantes.
- **9 nouvelles transitions** ajoutées aux 8 existantes (total : 17 transitions), fonctionnant à l'identique dans l'aperçu temps réel et l'export MP4 1080p :
  1. `spin` (**Rotation**) : la photo sortante tourne sur elle-même en rétrécissant jusqu'à `0`, puis la photo entrante tourne en grandissant jusqu'à `100 %`.
  2. `flip` (**Carte retournée**) : retournement horizontal façon carte (`scaleX(cos)`), bascule à mi-course sur la photo suivante.
  3. `curtain` (**Rideau / Portillon**) : la photo sortante est coupée verticalement en deux moitiés qui s'écartent vers la gauche et la droite pour dévoiler la photo suivante derrière.
  4. `blur-peak` (**Flou franc**) : la photo sortante devient nettement floue, bascule à mi-course sur la photo suivante déjà floue, puis redevient nette.
  5. `iris-circle` (**Rond**) : masque circulaire qui s'agrandit du centre jusqu'à couvrir tout l'écran.
  6. `iris-heart` (**Cœur**) : masque en forme de cœur qui s'ouvre depuis le centre.
  7. `iris-star` (**Étoile**) : masque en étoile à 5 branches qui s'ouvre depuis le centre.
  8. `iris-diamond` (**Losange**) : masque losange qui s'ouvre depuis le centre.
  9. `iris-hexagon` (**Hexagone**) : masque hexagonal qui s'ouvre depuis le centre.
- **Mode « Transitions auto » activable par bouton** :
  - Un bouton **Auto** discret et clair (sur la timeline ou dans le sélecteur de transition) calcule et applique en une seule étape d'historique (`↶ Annuler` possible en 1 clic) la transition la plus adaptée entre chaque paire de photos.
  - Zéro IA, zéro téléchargement, zéro hasard pur : analyse locale rapide sur miniatures `32×32 px`.

### Hors-périmètre
- Téléchargement de modèles IA ou reconnaissance faciale lourde.
- Changement de schéma IndexedDB (aucune migration nécessaire pour cette évolution).
- Modification automatique non sollicitée des transitions déjà réglées par l'utilisateur.

### Anti-objectifs
- Toute régression ou perte de projets déjà enregistrés sur le téléphone du destinataire.
- Transitions floues invisibles ou saccadées sur GPU mobile (éviter les filtres CSS lents à chaque frame lors du `blur-peak` si une méthode Canvas rapide est plus fiable).
- Effets répétitifs ou fatigants (ex. mettre `Cœur` ou `Rotation` 5 fois d'affilée).

---

## 3. Architecture et choix techniques

### Persistance renforcée (non destructive)
- Dans `src/storage/storagePersist.ts` (appelé au démarrage depuis `main.tsx`) :
  - Vérifier `navigator.storage?.persist` et `navigator.storage?.persisted`.
  - Si non encore persistant, appeler `await navigator.storage.persist()` dans un `try/catch` silencieux.
  - **Aucune modification** de `diapo-draft-db` ni des stores `projects` / `media`.

### Moteur de rendu des nouvelles transitions (`src/engine/renderer.ts`)
- **`curtain` (Rideau / Portillon)** : dessiner la photo entrante (`to`) en fond, puis pour la photo sortante (`from`), clipper la moitié gauche `[0, 0, width/2, height]` avec `translate(-eased * width/2, 0)` et clipper la moitié droite `[width/2, 0, width/2, height]` avec `translate(+eased * width/2, 0)`.
- **`spin` (Rotation)** : sur fond `#000000`, phase `p < 0.5` dessine `from` centrée avec rotation `0 → +180°` (`Math.PI * t`) et échelle `1 → 0` ; phase `p >= 0.5` dessine `to` centrée avec rotation `-180° → 0` et échelle `0 → 1`.
- **`flip` (Carte retournée)** : sur fond `#000000`, phase `p < 0.5` applique `scale(cos(p * Math.PI), 1)` centrée sur `from` ; phase `p >= 0.5` applique `scale(-cos(p * Math.PI), 1)` centrée sur `to`.
- **`blur-peak` (Flou franc)** : flou progressif avec pic à `p = 0.5` (`blurAmount` `0 → 1 → 0`, croisement d'alpha rapide autour de `p = 0.45..0.55`). Pour garantir fluidité et compatibilité 100 % Chrome Android / WebCodecs sans dépendre du support matériel de `ctx.filter`, utilisation d'un flou par **sous-échantillonnage Canvas** (dessin sur un petit canvas temporaire ex. `3–10 %` de la résolution puis ré-étirement lissé avec `imageSmoothingEnabled = true`), rapide et identique en aperçu et en export MP4.
- **Formes Iris (`iris-circle`, `iris-heart`, `iris-star`, `iris-diamond`, `iris-hexagon`)** : dessiner `from` en fond, puis construire un `Path2D` / tracé Canvas centré en `(width/2, height/2)` mis à l'échelle de `0` jusqu'à couvrir largement les coins (`maxRadius = Math.hypot(width, height)`), `ctx.clip()`, puis dessiner `to`.

### Analyseur local et choix automatique (`src/engine/autoTransitions.ts`)
- **Analyse d'image légère par photo (`analyzePhotoAsset`)** sur un canvas `32×32 px` :
  - `aspect`: `'portrait' | 'landscape' | 'square'` (selon `width / height`).
  - `brightness`: luminance moyenne `[0..1]`.
  - `avgColor`: `[r, g, b]` moyens `[0..255]`.
  - `centerDetailRatio`: contraste/gradients moyens dans la zone centrale (`25%..75%` X, `15%..70%` Y) divisé par le contraste des bords (détecte un sujet proche centré devant un fond plus uniforme).
  - `centerWarmRatio`: proportion de pixels aux teintes chaudes/chair naturelles dans la zone centre-haut (`30%..70%` X, `15%..65%` Y).
- **Décision déterministe par paire `(i, i+1)` (`suggestTransitions(photos, assets)`)** :
  - Calculer entre `photo[i]` et `photo[i+1]` :
    - `brightnessDelta = Math.abs(b2 - b1)`
    - `colorDelta` (distance RGB normalisée `0..1`)
    - `orientationChanged = (aspect1 !== aspect2)`
    - `subjectScore = Math.max(centerDetailRatio1, centerDetailRatio2)` et `warmSubject = Math.max(centerWarmRatio1, centerWarmRatio2)`
  - **Sélection avec anti-répétition stricte** (jamais identique à `i-1`, et les effets marqués `iris-heart`, `iris-star`, `spin`, `flip`, `curtain` espacés d'au moins 2–3 transitions) :
    - Si `brightnessDelta > 0.28` : privilégier `fade-black` ou `blur-peak`.
    - Sinon si `subjectScore > 1.35` et `warmSubject > 0.18` (indice de portrait/personnes centrées, sous réserve du quota d'espacement) : privilégier `iris-heart` (ou `iris-circle` / `zoom-soft`).
    - Sinon si `colorDelta < 0.16 && !orientationChanged` (photos du même moment) : alterner transitions douces (`crossfade`, `zoom-soft`, `blur-fade`, `blur-peak`).
    - Sinon si `orientationChanged || colorDelta >= 0.28` (changement de scène net) : alterner transitions dynamiques (`curtain`, `slide-left`, `slide-right`, `flip`, `spin`, `wipe`, `iris-diamond`, `iris-hexagon`, `iris-star`).
    - Sinon (cas intermédiaire) : alterner entre transitions douces et géométriques légères (`crossfade`, `zoom-soft`, `iris-circle`, `slide-left`).
- **Déclenchement UI** :
  - Bouton **Auto** dans l'en-tête de `PhotoTimeline` (visible dès qu'il y a au moins `2` photos).
  - Applique toutes les transitions calculées via une seule action `APPLY_TRANSITIONS_MAP` dans `useProjectStore`, donc **totalement annulable en un clic sur `↶ Annuler`**.

---

## 4. Points laissés au développeur

- Réglage précis des seuils numériques et du quota d'espacement de `suggestTransitions` (tant que le comportement reste déterministe, sans répétition immédiate et respecte les familles ci-dessus).
- Tracé exact des chemins Canvas (`iris-heart`, `iris-star`, `iris-diamond`, `iris-hexagon`).
- Présentation compacte du sélecteur `TransitionPicker` en grille scrollable pour accueillir proprement les 17 styles sur petit écran mobile.
