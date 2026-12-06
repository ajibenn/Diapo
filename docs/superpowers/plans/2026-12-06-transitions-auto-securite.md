# Diapo Transitions, Auto Mode & Storage Persistence Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ajouter 9 nouvelles transitions fluides (`spin`, `flip`, `curtain`, `blur-peak`, `iris-circle`, `iris-heart`, `iris-star`, `iris-diamond`, `iris-hexagon`), un mode « Auto » intelligent activable par bouton et annulable via `↶`, et `navigator.storage.persist()` non destructif.

**Architecture:** Mise à jour ciblée sans refonte : extension du type `TransitionType`, ajout des rendus Canvas 2D dans `renderer.ts` (avec un canvas tampon réutilisé pour `blur-peak` sans allocation par frame), création du module pur `autoTransitions.ts` (analyse sur miniature `32×32 px` + règles déterministes anti-répétition), action `APPLY_TRANSITIONS_MAP` dans `useProjectStore.ts`, et mise à jour de `TransitionPicker.tsx` / `PhotoTimeline.tsx`.

**Tech Stack:** React, TypeScript, Canvas 2D, Vitest, `@testing-library/react`.

**Spec:** [2026-12-06-transitions-auto-securite-design.md](file:///f:/baboo%20app/docs/superpowers/specs/2026-12-06-transitions-auto-securite-design.md)

## Global Constraints

- Aucune modification de schéma IndexedDB (`diapo-draft-db` v2 inchangée, zéro perte de projets existants).
- Rendu fluide sur mobile : zéro allocation Canvas/ImageBitmap par frame pendant `renderFrame`, `ctx.save()` / `ctx.restore()` toujours équilibrés.
- Transitions automatiques uniquement sur clic volontaire du bouton `Auto`, et 100 % annulables en un clic sur `↶ Annuler`.

## Review Focus

1. **Équilibre `ctx.save()` / `ctx.restore()` et zéro crash sur `blur-peak` / `iris-*` / `curtain` / `spin` / `flip`** même si un asset est absent ou `p = 0 / 0.5 / 1`.
2. **Déterminisme et anti-répétition de `suggestTransitions`** : jamais deux transitions identiques consécutives, aucun crash si un `asset` manque, et espacement des effets forts (`iris-heart`, `iris-star`, `spin`, `flip`, `curtain`).
3. **Annulabilité en un clic (`↶`) du bouton `Auto`** : `applyTransitionsMap` enregistre une seule étape dans `history.past`.
4. **Sécurité `navigator.storage.persist()`** : ne lève jamais d'erreur si `navigator.storage` est absent ou refusé (jsdom / navigateur privé).

---

### Task 1: Persistance navigateur & 9 nouvelles transitions Canvas 2D

**Files:**
- Create: `src/storage/storagePersist.ts`
- Test: `src/storage/storagePersist.test.ts`
- Modify: `src/types/project.ts`, `src/engine/renderer.ts`, `src/engine/renderer.test.ts`, `src/main.tsx`

**Interfaces:**
- Produces (`src/storage/storagePersist.ts`): `requestPersistentStorage(): Promise<boolean>`
- Produces (`src/types/project.ts`): `TransitionType` étendu avec `'spin' | 'flip' | 'curtain' | 'blur-peak' | 'iris-circle' | 'iris-heart' | 'iris-star' | 'iris-diamond' | 'iris-hexagon'`.
- Produces (`src/engine/renderer.ts`): `renderFrame` supportant les 17 transitions avec `save`/`restore` équilibrés et sous-échantillonnage réutilisé pour `blur-peak`.

- [ ] **Step 1:** Écrire `src/storage/storagePersist.test.ts` et compléter `src/engine/renderer.test.ts` pour les 17 transitions (incluant `p = 0`, `0.5`, `1` et `blur-peak` sans `ctx.filter`).
- [ ] **Step 2:** Vérifier RED (`npx vitest run src/storage/storagePersist.test.ts src/engine/renderer.test.ts`).
- [ ] **Step 3:** Implémenter `storagePersist.ts`, brancher dans `main.tsx`, étendre `TransitionType` dans `project.ts` et ajouter les 9 rendus dans `renderer.ts`.
- [ ] **Step 4:** Vérifier GREEN (`npx vitest run src/storage/storagePersist.test.ts src/engine/renderer.test.ts`).
- [ ] **Step 5:** Commit.

---

### Task 2: Analyseur léger d'images & transitions intelligentes (« Auto ») + Store

**Files:**
- Create: `src/engine/autoTransitions.ts`
- Test: `src/engine/autoTransitions.test.ts`
- Modify: `src/state/useProjectStore.ts`

**Interfaces:**
- Produces (`src/engine/autoTransitions.ts`):
  - `PhotoVisualMetrics = { aspect: 'portrait' | 'landscape' | 'square'; brightness: number; avgColor: [number, number, number]; centerDetailRatio: number; centerWarmRatio: number }`
  - `analyzeImageData(data: Uint8ClampedArray, width: number, height: number, naturalWidth: number, naturalHeight: number): PhotoVisualMetrics`
  - `analyzePhotoAsset(asset: LoadedPhotoAsset): PhotoVisualMetrics`
  - `pickTransitionForMetrics(prev: PhotoVisualMetrics, next: PhotoVisualMetrics, recentHistory: TransitionType[]): TransitionType`
  - `suggestTransitions(photos: PhotoItem[], assets: Map<string, LoadedPhotoAsset>): Record<string, TransitionType>`
- Produces (`src/state/useProjectStore.ts`):
  - Action `APPLY_TRANSITIONS_MAP` + callback `applyTransitionsMap(map: Record<string, TransitionType>) => void`.

- [ ] **Step 1:** Écrire `src/engine/autoTransitions.test.ts` (vérifier portrait chaud centré -> favorise `iris-heart`/`iris-circle`, grand saut de luminosité -> `fade-black`/`blur-peak`, scène similaire -> transitions douces, changement d'orientation/scène -> transitions dynamiques, zéro répétition consécutive, gestion sûre si asset manquant).
- [ ] **Step 2:** Vérifier RED (`npx vitest run src/engine/autoTransitions.test.ts`).
- [ ] **Step 3:** Implémenter `src/engine/autoTransitions.ts` et ajouter `APPLY_TRANSITIONS_MAP` / `applyTransitionsMap` dans `src/state/useProjectStore.ts`.
- [ ] **Step 4:** Vérifier GREEN (`npx vitest run src/engine/autoTransitions.test.ts src/state/useProjectStore.test.ts`).
- [ ] **Step 5:** Commit.

---

### Task 3: Sélecteur 17 transitions, bouton « Auto » sur la timeline & Build

**Files:**
- Modify: `src/components/TransitionPicker.tsx`, `src/components/PhotoTimeline.tsx`, `src/App.tsx`, `src/styles/app.css`, `src/App.test.tsx`

- [ ] **Step 1:** Mettre à jour `src/App.test.tsx` (RED) pour tester les nouvelles options du sélecteur (`Rideau`, `Rotation`, `Carte`, `Cœur`, `Étoile`, `Losange`, `Hexagone`, `Flou franc`) et le clic sur le bouton `Auto` appelant `applyTransitionsMap`.
- [ ] **Step 2:** Vérifier RED (`npx vitest run src/App.test.tsx`).
- [ ] **Step 3:** Mettre à jour `TransitionPicker.tsx` (grille compacte scrollable des 17 styles), `PhotoTimeline.tsx` (libellés courts + bouton `Auto` dès `photos.length >= 2`), `App.tsx` et `app.css`.
- [ ] **Step 4:** Exécuter `npx vitest run` et `$env:VITE_BASE_PATH='/Diapo/'; npm run build` (GREEN).
- [ ] **Step 5:** Commit et pousser sur `origin/main` pour déploiement automatique sur GitHub Pages.
