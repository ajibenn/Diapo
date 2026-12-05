# Diapo PWA Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Construire la PWA mobile-first **Diapo** permettant de monter un diaporama photo tactile (réorganisation par glisser-déposer, durées, 8 transitions, piste musique séquentielle avec découpe début/fin et fondu vers 0 %), avec aperçu temps réel fidèle, export MP4 1080p local et mises à jour automatiques silencieuses.

**Architecture:** Un moteur pur et déterministe (`timeline.ts` + `renderFrame`) partagé entre l'aperçu Canvas 2D / WebAudio et l'export image par image via WebCodecs (`VideoEncoder` H.264 + `AudioEncoder` AAC/Opus + `mp4-muxer` en mémoire). Les médias redimensionnés et l'état du montage sont persistés localement dans IndexedDB pour résister aux fermetures d'onglet MIUI, et un Service Worker télécharge les mises à jour en tâche de fond pour les appliquer uniquement à la réouverture.

**Tech Stack:** Vite, React, TypeScript, Vitest, `@testing-library/react`, `fake-indexeddb`, `mp4-muxer`, `vite-plugin-pwa`, `lucide-react`.

**Spec:** [2026-12-05-diaporama-pwa-design.md](file:///f:/baboo%20app/docs/superpowers/specs/2026-12-05-diaporama-pwa-design.md)

## Global Constraints

- Nom neutre de l'application : **Diapo** ; interface sombre, sobre, sans wording artificiel/IA, sans publicité ni filigrane.
- 100 % traitement local sur le téléphone (aucun upload serveur de photos, audio ou vidéo).
- Cible principale : Chrome Android sur smartphones Xiaomi (Xiaomi 11/12 cible ; test USB sur Xiaomi 13 / Android 13 `591193900013` via `adb reverse tcp:5173 tcp:5173`).
- Échelle cible V1 : ~30 photos (~1 à 2 min en 1080p à 30 fps) ; images décodées avec orientation EXIF et mises en cache à `max 1920 px` sur le grand côté.
- Export MP4 : H.264 (`avc1`) + AAC (`mp4a.40.2`) prioritaire ; repli automatique vers Opus dans MP4 si `AudioEncoder` AAC est indisponible sur l'appareil.
- Mises à jour PWA : téléchargement en arrière-plan, application du rechargement uniquement à la réouverture (ou hors montage/export actif).

## Review Focus

1. **Transition plus longue que la moitié d'une photo courte** (ex. photo à `1000 ms`, transition nominale `600 ms`) : `getEffectiveTransitionDuration` doit borner à `< 50 %` (`499 ms` ou `490 ms` < `min(a, b) / 2`) sans jamais produire d'index négatif ou de chevauchement entre deux transitions consécutives.
2. **Piste musique plus longue que les photos** : `getTotalDuration` doit valoir `max(photoTrackMs, audioTrackMs)` et `renderFrame` doit afficher un écran noir pur (`#000000`) dès que `timeMs >= photoTrackMs`, pendant que la musique continue jusqu'à sa fin/découpe.
3. **Fermeture d'onglet en arrière-plan sous Xiaomi MIUI** (notamment pendant la sélection dans la galerie) : le brouillon (photos, ordre, durées, transitions, clips audio, format, cadrage) doit être restauré intégralement depuis IndexedDB au redémarrage, et entièrement purgé par l'action `Nouveau`.
4. **Absence d'encodeur AAC (`mp4a.40.2`) dans `AudioEncoder` sur Xiaomi 11/12** : `checkExportSupport` doit basculer automatiquement sur `opus` dans MP4 ; si `VideoEncoder` H.264 est absent, l'export doit échouer proprement avec un message français clair sans jargon.
5. **Annulation en cours d'export (`AbortSignal`)** : interrompre immédiatement la boucle d'encodage, appeler `.close()` sur les encodeurs ouverts sans rejet non géré ni fuite mémoire.

---

## File Structure

- `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `index.html` — socle Vite + React + TS + PWA (`vite-plugin-pwa`) + Vitest.
- `public/icons/*` — icônes PWA (`192x192`, `512x512` maskable) pour l'installation écran d'accueil Android.
- `src/types/project.ts` — types du domaine (`AspectRatio`, `FitMode`, `TransitionType`, `PhotoItem`, `AudioClip`, `ProjectState`, `LoadedPhotoAsset`).
- `src/engine/timeline.ts` — calculs purs de durées, bornage de transitions, résolution d'image/transition à l'instant `t`, calcul du gain audio (cut + fondus vers 0 %).
- `src/engine/mediaLoader.ts` — décodage photo (EXIF via `createImageBitmap`, redimensionnement `max 1920 px`, pré-rendu fond flouté) et décodage audio (`AudioContext.decodeAudioData`).
- `src/engine/renderer.ts` — dimensions de sortie (`1080×1920`, `1920×1080`, `1080×1080`), cadrage (`blur-fit` / `cover`), et `renderFrame` (écran noir + 8 transitions).
- `src/storage/draftStore.ts` — persistance locale IndexedDB (état du projet + blobs médias) et purge complète.
- `src/state/useProjectStore.ts` — hook/store React pilotant toutes les actions d'édition + sauvegarde auto débouncée vers `draftStore`.
- `src/engine/audioPreview.ts` — ordonnanceur WebAudio temps réel multi-clips séquentiels synchronisé avec `AudioContext.currentTime`.
- `src/components/PreviewPlayer.tsx` — lecteur Canvas 2D + boucle `requestAnimationFrame` + contrôles lecture/pause et scrub temporel.
- `src/engine/audioMixer.ts` — mixage audio hors-ligne via `OfflineAudioContext` pour l'export.
- `src/engine/exporter.ts` — vérification WebCodecs (`H.264` + `AAC`/`Opus`), encodage frame-par-frame 30 fps, muxage `mp4-muxer` (`ArrayBufferTarget`) avec `AbortSignal`.
- `src/components/TopBar.tsx` — sélecteur de format (`9:16`, `16:9`, `1:1`), cadrage, bouton `Nouveau`, bouton `Exporter`.
- `src/components/PhotoTimeline.tsx` — timeline horizontale tactile avec `+` multi-sélection, vignettes, glisser-déposer Pointer Events et pastilles de transition.
- `src/components/PhotoInspector.tsx` — panneau compact durée (`1 s`–`10 s`, pas `0,5 s`), `Appliquer à toutes`, `Supprimer`.
- `src/components/TransitionPicker.tsx` — sélecteur des 8 transitions + `Appliquer à toutes`.
- `src/components/AudioTrack.tsx` — piste musique séquentielle (+ ajout multiple, cut début/fin, raccourci « Couper à la fin des photos », fondus entrée/sortie vers 0 %, volume, réorganisation/suppression).
- `src/components/ExportModal.tsx` — progression `%`, annulation, actions `Enregistrer` et `Partager`.
- `src/pwa/registerSw.ts` — enregistrement Service Worker et déclenchement différé de mise à jour (hors édition/export actif).
- `src/App.tsx`, `src/styles/app.css`, `src/main.tsx` — assemblage mobile-first `100dvh` sombre.

---

### Task 1: Socle Vite/React/TS/PWA + Types & Moteur Timeline

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `index.html`, `public/icons/icon-192.svg`, `public/icons/icon-512.svg`
- Create: `src/types/project.ts`
- Create: `src/engine/timeline.ts`
- Test: `src/engine/timeline.test.ts`

**Interfaces:**
- Produces (`src/types/project.ts`):
  - `AspectRatio = '9:16' | '16:9' | '1:1'`
  - `FitMode = 'blur-fit' | 'cover'`
  - `TransitionType = 'none' | 'crossfade' | 'fade-black' | 'slide-left' | 'slide-right' | 'zoom-soft' | 'blur-fade' | 'wipe'`
  - `PhotoItem = { id: string; mediaId: string; name: string; durationMs: number; transitionAfter: TransitionType }`
  - `AudioClip = { id: string; mediaId: string; name: string; sourceDurationMs: number; trimStartMs: number; trimEndMs: number; volume: number; fadeInMs: number; fadeOutMs: number }`
  - `ProjectState = { aspectRatio: AspectRatio; fitMode: FitMode; photos: PhotoItem[]; audioClips: AudioClip[] }`
  - `ResolvedFrame = { kind: 'empty' } | { kind: 'black' } | { kind: 'single'; photoIndex: number } | { kind: 'transition'; fromIndex: number; toIndex: number; type: TransitionType; progress: number }`
- Produces (`src/engine/timeline.ts`):
  - `DEFAULT_PHOTO_DURATION_MS = 3000`, `DEFAULT_TRANSITION_DURATION_MS = 600`, `DEFAULT_AUDIO_FADE_MS = 1500`
  - `getEffectiveTransitionDuration(a: PhotoItem, b: PhotoItem): number`
  - `getPhotoTrackDuration(photos: PhotoItem[]): number`
  - `getAudioClipEffectiveDuration(clip: AudioClip): number`
  - `getAudioTrackDuration(clips: AudioClip[]): number`
  - `getTotalDuration(state: ProjectState): number`
  - `resolveFrameAtTime(photos: PhotoItem[], timeMs: number): ResolvedFrame`
  - `computeAudioGain(clip: AudioClip, localTimeMs: number): number`

- [ ] **Step 1: Initialiser Git et le projet Vite + React + TS + dépendances**

Initialiser le dépôt Git (`git init`), committer la spec existante, puis installer `react`, `react-dom`, `lucide-react`, `mp4-muxer` et en dev `vite`, `@vitejs/plugin-react`, `vite-plugin-pwa`, `typescript`, `@types/react`, `@types/react-dom`, `vitest`, `jsdom`, `@testing-library/react`, `@testing-library/jest-dom`, `fake-indexeddb`. Configurer `vite.config.ts` avec `VitePWA({ registerType: 'prompt', manifest: { name: 'Diapo', short_name: 'Diapo', display: 'standalone', background_color: '#0d0d10', theme_color: '#0d0d10', ... } })` et `vitest.config.ts` (`environment: 'jsdom'`).

- [ ] **Step 2: Créer `src/types/project.ts`**

Définir tous les types exportés listés dans `Interfaces` (avec `LoadedPhotoAsset = { mediaId: string; bitmap: ImageBitmap; blurredBg: HTMLCanvasElement | ImageBitmap; width: number; height: number }`).

- [ ] **Step 3: Écrire les tests en échec dans `src/engine/timeline.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import {
  computeAudioGain,
  getAudioClipEffectiveDuration,
  getAudioTrackDuration,
  getEffectiveTransitionDuration,
  getPhotoTrackDuration,
  getTotalDuration,
  resolveFrameAtTime,
} from './timeline';

describe('timeline engine', () => {
  it('bounds transition duration to strictly under 50% of the shortest adjacent photo', () => {
    const short = { id: '1', mediaId: 'm1', name: 'a.jpg', durationMs: 1000, transitionAfter: 'crossfade' as const };
    const normal = { id: '2', mediaId: 'm2', name: 'b.jpg', durationMs: 3000, transitionAfter: 'none' as const };
    const effective = getEffectiveTransitionDuration(short, normal);
    expect(effective).toBeLessThan(500);
    expect(effective).toBeGreaterThan(0);
    expect(getEffectiveTransitionDuration({ ...short, transitionAfter: 'none' }, normal)).toBe(0);
  });

  it('computes total duration as max(photoTrack, audioTrack) and returns black after last photo', () => {
    const photos = [
      { id: '1', mediaId: 'm1', name: 'a.jpg', durationMs: 3000, transitionAfter: 'crossfade' as const },
      { id: '2', mediaId: 'm2', name: 'b.jpg', durationMs: 3000, transitionAfter: 'none' as const },
    ];
    // Deux photos de 3000ms avec chevauchement 600ms => 5400ms
    expect(getPhotoTrackDuration(photos)).toBe(5400);
    const clips = [{
      id: 'a1', mediaId: 'au1', name: 'song.mp3',
      sourceDurationMs: 20000, trimStartMs: 2000, trimEndMs: 10000,
      volume: 1, fadeInMs: 1500, fadeOutMs: 1500,
    }];
    expect(getAudioClipEffectiveDuration(clips[0])).toBe(8000);
    expect(getAudioTrackDuration(clips)).toBe(8000);
    expect(getTotalDuration({ aspectRatio: '9:16', fitMode: 'blur-fit', photos, audioClips: clips })).toBe(8000);
    expect(resolveFrameAtTime(photos, 5400)).toEqual({ kind: 'black' });
    expect(resolveFrameAtTime(photos, 7000)).toEqual({ kind: 'black' });
  });

  it('resolves single frames and transitions accurately without overlap glitches', () => {
    const photos = [
      { id: '1', mediaId: 'm1', name: 'a.jpg', durationMs: 3000, transitionAfter: 'slide-left' as const },
      { id: '2', mediaId: 'm2', name: 'b.jpg', durationMs: 3000, transitionAfter: 'none' as const },
    ];
    expect(resolveFrameAtTime(photos, 1000)).toEqual({ kind: 'single', photoIndex: 0 });
    const mid = resolveFrameAtTime(photos, 2700);
    expect(mid.kind).toBe('transition');
    if (mid.kind === 'transition') {
      expect(mid.fromIndex).toBe(0);
      expect(mid.toIndex).toBe(1);
      expect(mid.type).toBe('slide-left');
      expect(mid.progress).toBeCloseTo(0.5, 2);
    }
    expect(resolveFrameAtTime(photos, 4000)).toEqual({ kind: 'single', photoIndex: 1 });
  });

  it('computes audio gain with fade-in and fade-out toward 0%', () => {
    const clip = {
      id: 'a1', mediaId: 'au1', name: 's.mp3',
      sourceDurationMs: 10000, trimStartMs: 0, trimEndMs: 6000,
      volume: 0.8, fadeInMs: 1500, fadeOutMs: 1500,
    };
    expect(computeAudioGain(clip, 0)).toBeCloseTo(0, 4);
    expect(computeAudioGain(clip, 750)).toBeCloseTo(0.4, 2);
    expect(computeAudioGain(clip, 3000)).toBeCloseTo(0.8, 4);
    expect(computeAudioGain(clip, 5250)).toBeCloseTo(0.4, 2);
    expect(computeAudioGain(clip, 6000)).toBeCloseTo(0, 4);
  });
});
```

- [ ] **Step 4: Lancer le test pour vérifier qu'il échoue**

Run: `npx vitest run src/engine/timeline.test.ts`
Expected: FAIL (`Cannot find module './timeline'`).

- [ ] **Step 5: Implémenter `src/engine/timeline.ts`**

Implémenter les fonctions pures selon les signatures et comportements vérifiés par les tests (transition centrée sur la jonction ou chevauchant la fin de photo `i` et le début de `i+1` de `effectiveDuration = Math.min(600, Math.floor(Math.min(a.durationMs, b.durationMs) * 0.49))`, total photo track = somme des durées moins somme des transitions effectives, fade-in + fade-out multiplicatifs plafonnés si `fadeInMs + fadeOutMs > clipDuration`).

- [ ] **Step 6: Lancer les tests pour vérifier qu'ils passent**

Run: `npx vitest run src/engine/timeline.test.ts`
Expected: PASS (4/4 tests).

- [ ] **Step 7: Commit**

```bash
git add docs/superpowers/ package.json tsconfig.json vite.config.ts vitest.config.ts index.html public src/types src/engine/timeline.ts src/engine/timeline.test.ts
git commit -m "feat: scaffold PWA project and implement pure timeline engine"
```

---

### Task 2: Moteur de rendu Canvas 2D partagé & Chargeur d'images

**Files:**
- Create: `src/engine/renderer.ts`
- Create: `src/engine/mediaLoader.ts`
- Test: `src/engine/renderer.test.ts`

**Interfaces:**
- Consumes (`src/types/project.ts`, `src/engine/timeline.ts`): `AspectRatio`, `FitMode`, `LoadedPhotoAsset`, `ProjectState`, `resolveFrameAtTime`.
- Produces (`src/engine/renderer.ts`):
  - `getOutputDimensions(ratio: AspectRatio): { width: number; height: number }` (`9:16` -> `1080×1920`, `16:9` -> `1920×1080`, `1:1` -> `1080×1080`)
  - `drawPhotoFitted(ctx: CanvasRenderingContext2D, asset: LoadedPhotoAsset, fitMode: FitMode, width: number, height: number): void`
  - `renderFrame(ctx: CanvasRenderingContext2D, state: ProjectState, timeMs: number, assets: Map<string, LoadedPhotoAsset>): void`
- Produces (`src/engine/mediaLoader.ts`):
  - `MAX_PHOTO_DIMENSION = 1920`
  - `computeScaledSize(srcWidth: number, srcHeight: number, maxDim?: number): { width: number; height: number }`
  - `loadPhotoAsset(mediaId: string, blob: Blob): Promise<LoadedPhotoAsset>`
  - `decodeAudioMetadata(blob: Blob): Promise<{ durationMs: number }>`

- [ ] **Step 1: Écrire les tests en échec dans `src/engine/renderer.test.ts`**

Tester avec un mock de `CanvasRenderingContext2D` (spies `fillRect`, `drawImage`, `save`, `restore`, `translate`, `scale`, `globalAlpha`, `filter`) :
- `getOutputDimensions('9:16')` -> `{ width: 1080, height: 1920 }`, `'16:9'` -> `{ width: 1920, height: 1080 }`, `'1:1'` -> `{ width: 1080, height: 1080 }`.
- `renderFrame` sur une timeline vide ou lorsque `timeMs >= getPhotoTrackDuration(photos)` remplit le canvas avec `#000000` (écran noir après la fin des photos).
- `renderFrame` à l'instant d'une transition exécute bien un rendu pour chacune des 8 valeurs de `TransitionType` (`none`, `crossfade`, `fade-black`, `slide-left`, `slide-right`, `zoom-soft`, `blur-fade`, `wipe`) sans lever d'erreur et restaure le contexte (`save`/`restore` équilibrés).
- `computeScaledSize(4000, 3000, 1920)` -> `{ width: 1920, height: 1440 }` et `computeScaledSize(1200, 800, 1920)` -> `{ width: 1200, height: 800 }`.

- [ ] **Step 2: Lancer le test pour vérifier qu'il échoue**

Run: `npx vitest run src/engine/renderer.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implémenter `src/engine/renderer.ts` et `src/engine/mediaLoader.ts`**

- Dans `mediaLoader.ts` : utiliser `createImageBitmap(blob, { imageOrientation: 'from-image', resizeWidth, resizeHeight, resizeQuality: 'high' })` après lecture des dimensions naturelles (ou repli via `HTMLImageElement` si `resizeWidth` non supporté), et générer une miniature floutée légère (`blurredBg`) une seule fois au chargement pour éviter de recalculer un flou Canvas coûteux à chaque frame.
- Dans `renderer.ts` : `renderFrame` résout `resolveFrameAtTime(state.photos, timeMs)`, gère `empty`/`black` par un fond `#000000`, et implémente les 8 transitions sur canvas hors-écran ou transformations `ctx` (avec sauvegarde/restauration stricte de `ctx`).

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `npx vitest run src/engine/renderer.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/engine/renderer.ts src/engine/mediaLoader.ts src/engine/renderer.test.ts
git commit -m "feat: add shared Canvas 2D frame renderer and photo media loader"
```

---

### Task 3: Persistance locale IndexedDB & Store du projet

**Files:**
- Create: `src/storage/draftStore.ts`
- Create: `src/state/useProjectStore.ts`
- Test: `src/storage/draftStore.test.ts`

**Interfaces:**
- Consumes (`src/types/project.ts`, `src/engine/mediaLoader.ts`): `ProjectState`, `PhotoItem`, `AudioClip`, `AspectRatio`, `FitMode`, `TransitionType`, `LoadedPhotoAsset`, `loadPhotoAsset`, `decodeAudioMetadata`.
- Produces (`src/storage/draftStore.ts`):
  - `saveProjectState(state: ProjectState): Promise<void>`
  - `loadProjectState(): Promise<ProjectState | null>`
  - `saveMediaBlob(mediaId: string, blob: Blob): Promise<void>`
  - `loadMediaBlob(mediaId: string): Promise<Blob | null>`
  - `deleteMediaBlob(mediaId: string): Promise<void>`
  - `clearDraftStorage(): Promise<void>`
- Produces (`src/state/useProjectStore.ts`):
  - `useProjectStore()` retournant `{ state, assets, audioBlobs, hydrated, addPhotos: (files: File[]) => Promise<void>, reorderPhotos: (fromIndex: number, toIndex: number) => void, setPhotoDuration: (photoId: string, durationMs: number) => void, applyDurationToAll: (durationMs: number) => void, removePhoto: (photoId: string) => void, setTransition: (photoId: string, transition: TransitionType) => void, applyTransitionToAll: (transition: TransitionType) => void, addAudioClips: (files: File[]) => Promise<void>, updateAudioClip: (clipId: string, patch: Partial<Pick<AudioClip, 'trimStartMs' | 'trimEndMs' | 'volume' | 'fadeInMs' | 'fadeOutMs'>>) => void, reorderAudioClips: (fromIndex: number, toIndex: number) => void, removeAudioClip: (clipId: string) => void, setAspectRatio: (ratio: AspectRatio) => void, setFitMode: (mode: FitMode) => void, resetProject: () => Promise<void> }`.

- [ ] **Step 1: Écrire les tests en échec dans `src/storage/draftStore.test.ts`**

Utiliser `fake-indexeddb/auto` :
- `saveProjectState` + `saveMediaBlob` puis `loadProjectState` + `loadMediaBlob` restituent à l'identique les photos, durées, transitions, clips audio et blobs binaires (simulation d'un redémarrage après fermeture MIUI).
- `clearDraftStorage()` supprime à la fois l'état du projet et tous les blobs médias (`loadProjectState()` -> `null`, `loadMediaBlob(...)` -> `null`).
- Tester la logique pure d'actions du store (réordonnancement `reorderPhotos`, `applyDurationToAll`, `applyTransitionToAll`, `removePhoto` nettoyant le blob orphelin, `resetProject` vidant tout).

- [ ] **Step 2: Lancer le test pour vérifier qu'il échoue**

Run: `npx vitest run src/storage/draftStore.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implémenter `src/storage/draftStore.ts` et `src/state/useProjectStore.ts`**

Utiliser une base IndexedDB `diapo-draft-db` avec deux object stores (`project`, `media`). Dans `useProjectStore`, hydrater l'état et décoder les `LoadedPhotoAsset` au montage ; persister chaque mutation d'état (sauvegarde immédiate des blobs à l'import, sauvegarde rapide de `ProjectState`), et libérer les `ImageBitmap.close()` lors d'un `removePhoto` ou `resetProject`.

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `npx vitest run src/storage/draftStore.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/storage/draftStore.ts src/state/useProjectStore.ts src/storage/draftStore.test.ts
git commit -m "feat: add IndexedDB draft persistence and project state store"
```

---

### Task 4: Aperçu audio WebAudio séquentiel & Lecteur synchronisé

**Files:**
- Create: `src/engine/audioPreview.ts`
- Create: `src/components/PreviewPlayer.tsx`
- Test: `src/engine/audioPreview.test.ts`

**Interfaces:**
- Consumes (`src/types/project.ts`, `src/engine/timeline.ts`, `src/engine/renderer.ts`): `ProjectState`, `AudioClip`, `LoadedPhotoAsset`, `getAudioClipEffectiveDuration`, `getTotalDuration`, `renderFrame`, `getOutputDimensions`.
- Produces (`src/engine/audioPreview.ts`):
  - `computeAudioSchedule(clips: AudioClip[], startAtMs: number): Array<{ clipId: string; mediaId: string; delayMs: number; offsetMs: number; playDurationMs: number; clipLocalStartMs: number; clip: AudioClip }>`
  - `AudioPreviewController` (`start(startAtMs: number)`, `stop()`, `getCurrentTimeMs(): number`, `dispose()`).
- Produces (`src/components/PreviewPlayer.tsx`):
  - `<PreviewPlayer state={...} assets={...} audioBlobs={...} onPlayingChange={...} />`

- [ ] **Step 1: Écrire les tests en échec dans `src/engine/audioPreview.test.ts`**

Tester `computeAudioSchedule` sur deux clips séquentiels (clip 1 effectif `4000 ms`, clip 2 effectif `5000 ms` avec `trimStartMs: 2000`) :
- À `startAtMs = 0` : clip 1 démarre à `delayMs = 0`, `offsetMs = clip1.trimStartMs`, `playDurationMs = 4000`; clip 2 démarre à `delayMs = 4000`, `offsetMs = 2000`, `playDurationMs = 5000`.
- À `startAtMs = 5500` (scrub au milieu du clip 2) : clip 1 est ignoré, clip 2 démarre à `delayMs = 0`, `offsetMs = 3500`, `playDurationMs = 3500`, `clipLocalStartMs = 1500`.

- [ ] **Step 2: Lancer le test pour vérifier qu'il échoue**

Run: `npx vitest run src/engine/audioPreview.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implémenter `src/engine/audioPreview.ts` et `src/components/PreviewPlayer.tsx`**

- `AudioPreviewController` décode et met en cache les `AudioBuffer` par `mediaId`, planifie chaque `AudioBufferSourceNode` + `GainNode` (avec enveloppes linéaires `fadeInMs` / `fadeOutMs` vers `0`) calés sur `AudioContext.currentTime`.
- `PreviewPlayer` rend la frame courante dans un `<canvas>` dimensionné selon `aspectRatio`, pilote la lecture via `requestAnimationFrame` en lisant `audioController.getCurrentTimeMs()` (ou `performance.now()` sans musique), inclut lecture/pause, curseur de scrub temporel et compteur `mm:ss / mm:ss`, et notifie `onPlayingChange` au parent.

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `npx vitest run src/engine/audioPreview.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/engine/audioPreview.ts src/components/PreviewPlayer.tsx src/engine/audioPreview.test.ts
git commit -m "feat: add sequential WebAudio preview scheduler and synced PreviewPlayer"
```

---

### Task 5: Exporteur MP4 local WebCodecs

**Files:**
- Create: `src/engine/audioMixer.ts`
- Create: `src/engine/exporter.ts`
- Test: `src/engine/exporter.test.ts`

**Interfaces:**
- Consumes (`src/types/project.ts`, `src/engine/timeline.ts`, `src/engine/renderer.ts`, `src/engine/audioPreview.ts`): `ProjectState`, `LoadedPhotoAsset`, `getTotalDuration`, `getOutputDimensions`, `renderFrame`, `computeAudioSchedule`.
- Produces (`src/engine/audioMixer.ts`):
  - `renderAudioMix(clips: AudioClip[], audioBlobs: Map<string, Blob>, totalDurationMs: number): Promise<AudioBuffer | null>`
- Produces (`src/engine/exporter.ts`):
  - `ExportSupport = { supported: true; videoCodec: string; audioCodec: 'aac' | 'opus' } | { supported: false; reason: string }`
  - `checkExportSupport(width: number, height: number, hasAudio: boolean): Promise<ExportSupport>`
  - `exportProjectToMp4(params: { state: ProjectState; assets: Map<string, LoadedPhotoAsset>; audioBlobs: Map<string, Blob>; onProgress: (ratio: number) => void; signal?: AbortSignal }): Promise<Blob>`

- [ ] **Step 1: Écrire les tests en échec dans `src/engine/exporter.test.ts`**

Avec mocks légers de `globalThis.VideoEncoder`, `globalThis.AudioEncoder`, `globalThis.VideoFrame`, `globalThis.AudioData` et `mp4-muxer` :
- `checkExportSupport` retourne `{ supported: true, audioCodec: 'aac' }` quand `mp4a.40.2` est supporté, et bascule sur `{ supported: true, audioCodec: 'opus' }` quand `mp4a.40.2` retourne `{ supported: false }` mais `opus` est supporté.
- `checkExportSupport` retourne `{ supported: false, reason: ... }` en français clair lorsque `VideoEncoder` est absent.
- `exportProjectToMp4` interrompu via `AbortController.abort()` rejette avec `DOMException('AbortError')` (ou erreur d'annulation dédiée) et appelle `.close()` sur les encodeurs ouverts.
- `exportProjectToMp4` nominal appelle `renderFrame` au pas fixe `1000 / 30` ms sur toute la durée `getTotalDuration(state)`, rapporte une progression croissante jusqu'à `1`, et retourne un `Blob` de type `video/mp4`.

- [ ] **Step 2: Lancer le test pour vérifier qu'il échoue**

Run: `npx vitest run src/engine/exporter.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implémenter `src/engine/audioMixer.ts` et `src/engine/exporter.ts`**

- `audioMixer.ts` utilise `OfflineAudioContext(2, Math.ceil((totalDurationMs / 1000) * 48000), 48000)` et `computeAudioSchedule` pour rendre le mixage exact (cuts + volumes + fondus vers `0 %`).
- `exporter.ts` vérifie les codecs (`avc1.420028` / `avc1.4d002a` selon résolution, puis `mp4a.40.2` sinon `opus`), instancie `Muxer` (`mp4-muxer` avec `ArrayBufferTarget`), encode les frames vidéo avec backpressure (`await videoEncoder.flush()` / pause courte si `encodeQueueSize > 8`), encode les chunks `AudioData` par tranches de 1024 échantillons, vérifie `signal?.aborted` à chaque itération et ferme toujours les encodeurs dans un `finally`.

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `npx vitest run src/engine/exporter.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/engine/audioMixer.ts src/engine/exporter.ts src/engine/exporter.test.ts
git commit -m "feat: add offline audio mixer and local WebCodecs MP4 exporter"
```

---

### Task 6: Interface éditeur mobile-first complète

**Files:**
- Create: `src/components/TopBar.tsx`, `src/components/PhotoTimeline.tsx`, `src/components/PhotoInspector.tsx`, `src/components/TransitionPicker.tsx`, `src/components/AudioTrack.tsx`, `src/components/ExportModal.tsx`
- Create: `src/App.tsx`, `src/styles/app.css`, `src/main.tsx`
- Test: `src/App.test.tsx`

**Interfaces:**
- Consumes: `useProjectStore`, `PreviewPlayer`, `exportProjectToMp4`, `getPhotoTrackDuration`, `getAudioTrackDuration`, `getTotalDuration`.

- [ ] **Step 1: Écrire les tests d'interaction dans `src/App.test.tsx`**

Vérifier avec `@testing-library/react` :
- Rendu initial sans contenu artificiel ni texte promotionnel/IA, avec les contrôles principaux (`9:16`, `16:9`, `1:1`, `Exporter`, `+`, `+ Ajouter une musique`, `Nouveau`).
- Clic sur `Exporter` désactivé quand aucune photo n'est présente ; actif dès qu'au moins une photo est chargée.
- Ouverture du sélecteur de transition et de l'inspecteur photo (`1 s` à `10 s`, `Appliquer à toutes`, `Supprimer`), et raccourci audio « Couper à la fin des photos » ajustant `trimEndMs` lorsque la musique dépasse les photos.

- [ ] **Step 2: Lancer le test pour vérifier qu'il échoue**

Run: `npx vitest run src/App.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implémenter les composants UI et styles mobile-first**

- `app.css` : thème sombre `#0d0d10`, layout `100dvh` sans scroll parasite de page (`overflow: hidden`, zones tactiles >= `44px`, `touch-action` adapté).
- `TopBar.tsx` : sélecteur `9:16` / `16:9` / `1:1`, bascule cadrage `Fond flouté` / `Remplir`, bouton `Nouveau` (avec confirmation), bouton `Exporter`.
- `PhotoTimeline.tsx` : défilement horizontal fluide, bouton `+` (`<input type="file" accept="image/*" multiple />`), appui long (~`180 ms`) + Pointer Events pour réorganiser les vignettes par glisser-déposer sans bloquer le scroll horizontal normal, pastille entre chaque paire ouvrant `TransitionPicker`.
- `PhotoInspector.tsx` & `TransitionPicker.tsx` : panneaux compacts en superposition ou tiroir bas, boutons directs (`Appliquer à toutes`, `Supprimer`).
- `AudioTrack.tsx` : liste séquentielle des morceaux ajoutés (`<input type="file" accept="audio/*" multiple />`), édition par morceau : sliders `Début` / `Fin`, bouton pratique `Couper à la fin des photos`, cases/sliders `Fondu entrée` et `Fondu sortie (0 %)`, `Volume`, monter/descendre/supprimer ; indication visuelle si la piste dépasse la durée des photos (« +X s sur fond noir »).
- `ExportModal.tsx` : lancement de `exportProjectToMp4` (désactive le rechargement SW pendant l'export), barre `%`, bouton `Annuler`, puis `Enregistrer` (téléchargement `<a download="diapo.mp4">`) et `Partager` (`navigator.share` avec `File` si `navigator.canShare` l'accepte).

- [ ] **Step 4: Lancer toute la suite de tests**

Run: `npx vitest run`
Expected: PASS sur l'ensemble des fichiers de test.

- [ ] **Step 5: Commit**

```bash
git add src/components src/App.tsx src/styles/app.css src/main.tsx src/App.test.tsx
git commit -m "feat: build mobile-first timeline, audio track, and export UI"
```

---

### Task 7: Mises à jour PWA non intrusives, Build & Vérification sur Xiaomi 13

**Files:**
- Create: `src/pwa/registerSw.ts`
- Modify: `src/main.tsx`, `src/App.tsx`
- Test: `src/pwa/registerSw.test.ts`

**Interfaces:**
- Produces (`src/pwa/registerSw.ts`):
  - `initServiceWorker(isBusy: () => boolean): void` — enregistre le SW (`virtual:pwa-register`), télécharge silencieusement la mise à jour, applique le rechargement uniquement si `!isBusy()` au démarrage ou à la reprise de visibilité (`visibilitychange` hors montage/export actif).

- [ ] **Step 1: Écrire le test unitaire `src/pwa/registerSw.test.ts`**

Vérifier que lorsqu'une mise à jour SW est prête : si `isBusy()` renvoie `true` (ex. export ou lecture/édition active), `updateSW(true)` n'est pas appelé ; dès que `isBusy()` renvoie `false` au retour en premier plan, la mise à jour est appliquée proprement.

- [ ] **Step 2: Implémenter `src/pwa/registerSw.ts` et le brancher dans `src/App.tsx` / `src/main.tsx`**

- [ ] **Step 3: Exécuter la suite complète de tests et le build de production**

Run: `npx vitest run; npm run build`
Expected: tous les tests PASS, `npm run build` génère `dist/` + `sw.js` + `manifest.webmanifest` sans erreur TypeScript ni Vite.

- [ ] **Step 4: Commit**

```bash
git add src/pwa src/main.tsx src/App.tsx
git commit -m "feat: wire non-intrusive PWA background updates"
```

- [ ] **Step 5: Vérifier en direct sur le Xiaomi 13 branché en USB**

Lancer le serveur Vite (`npm run dev -- --port 5173 --host 127.0.0.1`), activer le tunnel USB `adb -s 591193900013 reverse tcp:5173 tcp:5173`, ouvrir `http://localhost:5173` sur Chrome du Xiaomi 13 (avec ou sans commande `adb shell am start`) et valider avec l'utilisateur :
1. Ajout de photos depuis la galerie + glisser-déposer + transition + musique cut/fondu.
2. Aperçu temps réel fluide et écran noir si audio > photos.
3. Export MP4 réel et lecture dans la galerie du Xiaomi.
