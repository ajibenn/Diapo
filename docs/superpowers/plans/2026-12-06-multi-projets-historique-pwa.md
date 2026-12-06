# Diapo Multi-projets, Historique & Installation PWA Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ajouter à **Diapo** la gestion complète de plusieurs projets sauvegardés (écran d'accueil « Mes projets » au lancement à froid, renommage, suppression, migration V1), un historique Annuler/Rétablir (`↶` / `↷`) de 100 étapes persistant par projet avec rétention sûre des médias, et un bouton intégré « Installer sur le téléphone ».

**Architecture:** Passage de la base IndexedDB `diapo-draft-db` en version 2 (`projects` + `media` + migration automatique de l'ancien store `project`). Le suivi de session (`sessionStorage.getItem('diapo-active-project-id')`) distingue une ouverture à froid (liste des projets) d'un retour d'arrière-plan (éditeur sur le projet actif). Chaque projet stocke ses piles `past` / `future` d'états JSON légers (max 100 étapes, regroupement curseur ~400 ms) et ne purge un blob `media` que lorsqu'il n'est plus référencé ni par l'état actuel ni par l'historique d'aucun projet.

**Tech Stack:** Vite, React, TypeScript, Vitest, `@testing-library/react`, `fake-indexeddb`, `lucide-react`, `vite-plugin-pwa`.

**Spec:** [2026-12-06-multi-projets-historique-pwa-design.md](file:///f:/baboo%20app/docs/superpowers/specs/2026-12-06-multi-projets-historique-pwa-design.md)

## Global Constraints

- Nom neutre de l'application : **Diapo** ; interface sombre, sobre, sans wording IA/mièvre.
- Sauvegarde automatique continue en local (IndexedDB) — zéro bouton « Enregistrer le projet ».
- Ouverture réelle à froid -> liste **Mes projets** ; passage en arrière-plan (galerie, autre app) -> retour direct dans le montage en cours.
- Noms par défaut : `Projet 1`, `Projet 2`, etc. (plus petit entier >= 1 libre ou incrémenté proprement), renommables et supprimables avec confirmation.
- Historique `↶` / `↷` propre à chaque projet, conservé dans IndexedDB entre sessions et changements de projet, jusqu'à **100 étapes**, sans fuite mémoire ni perte d'image/audio après annulation d'une suppression.
- Bouton **Installer sur le téléphone** via `beforeinstallprompt` visible uniquement tant que non installée (`standalone` / `appinstalled`).

## Review Focus

1. **Annulation après suppression de photo ou musique + redémarrage** : supprimer une photo ou musique, quitter/recharger le projet, puis cliquer `↶` (Annuler) — le média doit revenir intact (blob toujours présent en IndexedDB et `ImageBitmap` rechargé à la volée), et ne doit être supprimé d'IndexedDB qu'une fois expulsé de la fenêtre des 100 étapes ou lors de la suppression complète du projet.
2. **Médias partagés ou suppression d'un projet** : supprimer un projet doit effacer ses médias d'IndexedDB sans jamais supprimer un `mediaId` encore référencé par un autre projet.
3. **Glissement d'un curseur continu (durée photo / découpe audio / volume)** : déplacer un curseur plusieurs fois en < 400 ms sur le même élément ne doit produire qu'**une seule** entrée dans `past`, pour qu'un seul clic sur `↶` revienne à la valeur d'avant le glissement.
4. **Migration transparente d'un brouillon V1 existant** : ouvrir l'appli v2 sur un téléphone contenant déjà un brouillon V1 dans le store `project` (`current`) doit créer automatiquement `Projet 1` dans `projects` avec ses photos, musiques et médias intacts, puis nettoyer l'ancien store `project`.
5. **Détection lancement à froid vs retour d'arrière-plan** : quand `sessionStorage` est vide (nouvelle ouverture), afficher **Mes projets** ; quand `sessionStorage` contient un ID de projet valide (retour après sélection galerie/MIUI discard), rouvrir directement ce projet dans l'éditeur ; si l'ID en `sessionStorage` a été supprimé, retomber proprement sur **Mes projets**.

---

## File Structure

- `src/types/project.ts` — ajouter `ProjectHistory`, `ProjectRecord`, `ProjectSummary`.
- `src/storage/projectDb.ts` (remplace/étend `src/storage/draftStore.ts`) — IndexedDB v2 (`projects`, `media`, migration depuis V1 `project`), CRUD projets, nom par défaut `Projet N`, collecte sécurisée des `mediaId` référencés (`state` + `past` + `future`) avant purge des orphelins.
- `src/engine/history.ts` — gestionnaire pur de pile `past` / `future` (max 100 étapes), `pushHistorySnapshot`, `undoHistory`, `redoHistory`, et regroupement des mutations de curseur (`coalesceKey`, fenêtre `400 ms`).
- `src/state/useProjectsManager.ts` — hook gérant la liste des projets, l'ID actif persisté en `sessionStorage` (lancement à froid vs retour arrière-plan), création (`Projet N`), renommage, suppression et retour liste.
- `src/state/useProjectStore.ts` — adapté pour charger/sauvegarder un `projectId` donné, maintenir `history` (`past` / `future`), exposer `canUndo`, `canRedo`, `undo`, `redo`, recharger à la volée les `ImageBitmap` manquants après `undo`/`redo`, et nettoyer les orphelins hors historique.
- `src/pwa/useInstallPrompt.ts` — hook capturant `beforeinstallprompt` et `appinstalled`, vérifiant le mode `standalone`, et exposant `{ canInstall, promptInstall }`.
- `src/components/ProjectsScreen.tsx` — écran d'accueil « Mes projets » (+ bouton `Installer sur le téléphone`, `+ Nouveau projet`, cartes projets avec nb photos, durée, date, renommage inline, suppression en 2 clics).
- `src/components/TopBar.tsx` — ajout de `← Projets` (remplace `Nouveau`), boutons `↶` (`Annuler`) et `↷` (`Rétablir`), et rappel discret du nom du projet.
- `src/App.tsx`, `src/styles/app.css` — routage entre `ProjectsScreen` et l'éditeur selon `activeProjectId`, styles cartes projets + boutons undo/redo + bouton install.

---

### Task 1: Modèle multi-projets, IndexedDB v2 & Migration V1

**Files:**
- Modify: `src/types/project.ts`
- Create: `src/storage/projectDb.ts` (keep `src/storage/draftStore.ts` re-exporting shared media helpers or clean migration)
- Test: `src/storage/projectDb.test.ts`

**Interfaces:**
- Produces (`src/types/project.ts`):
  - `ProjectHistory = { past: ProjectState[]; future: ProjectState[] }`
  - `ProjectRecord = { id: string; name: string; createdAt: number; updatedAt: number; state: ProjectState; history: ProjectHistory }`
- Produces (`src/storage/projectDb.ts`):
  - `getNextDefaultProjectName(existingNames: string[]): string` -> `'Projet 1'`, `'Projet 2'`, etc.
  - `collectReferencedMediaIds(projects: ProjectRecord[]): Set<string>` (inclut `state`, `history.past`, `history.future`)
  - `listProjects(): Promise<ProjectRecord[]>` (déclenche la migration V1 -> V2 si un brouillon V1 existe, trie par `updatedAt` desc)
  - `getProject(id: string): Promise<ProjectRecord | null>`
  - `saveProjectRecord(record: ProjectRecord): Promise<void>`
  - `deleteProjectAndOrphanMedia(id: string): Promise<void>`
  - `pruneOrphanMedia(allProjects: ProjectRecord[]): Promise<void>`
  - `saveMediaBlob`, `loadMediaBlob`, `deleteMediaBlob` (réutilisés/unifiés avec `draftStore.ts`).

- [ ] **Step 1: Écrire les tests en échec dans `src/storage/projectDb.test.ts`**
  Tester avec `fake-indexeddb/auto` :
  1. `getNextDefaultProjectName([]) === 'Projet 1'`, `getNextDefaultProjectName(['Projet 1', 'Projet 3']) === 'Projet 2'`.
  2. Migration automatique d'un brouillon V1 (`project/current` en DB v1) vers un `ProjectRecord` nommé `'Projet 1'` en DB v2 avec conservation des blobs médias.
  3. `collectReferencedMediaIds` inclut les médias présents uniquement dans `history.past` ou `history.future` ; `deleteProjectAndOrphanMedia` supprime les blobs propres au projet supprimé tout en conservant un `mediaId` encore référencé dans un autre projet.
- [ ] **Step 2: Vérifier RED** (`npx vitest run src/storage/projectDb.test.ts`).
- [ ] **Step 3: Implémenter `src/types/project.ts` et `src/storage/projectDb.ts`** (et mettre à jour `draftStore.ts` pour partager la même DB v2 sans casser `draftStore.test.ts`).
- [ ] **Step 4: Vérifier GREEN** (`npx vitest run src/storage/projectDb.test.ts src/storage/draftStore.test.ts`).
- [ ] **Step 5: Commit**.

---

### Task 2: Moteur d'historique pur (100 étapes + regroupement curseur) & Store projet

**Files:**
- Create: `src/engine/history.ts`
- Modify: `src/state/useProjectStore.ts`
- Test: `src/engine/history.test.ts`

**Interfaces:**
- Produces (`src/engine/history.ts`):
  - `MAX_HISTORY_STEPS = 100`
  - `SLIDER_COALESCE_MS = 400`
  - `HistoryMeta = { lastCoalesceKey: string | null; lastPushTimeMs: number }`
  - `pushHistory(history: ProjectHistory, prevState: ProjectState, nextState: ProjectState, options?: { coalesceKey?: string; nowMs?: number; meta?: HistoryMeta }): { history: ProjectHistory; meta: HistoryMeta }`
  - `undoHistory(history: ProjectHistory, currentState: ProjectState): { state: ProjectState; history: ProjectHistory } | null`
  - `redoHistory(history: ProjectHistory, currentState: ProjectState): { state: ProjectState; history: ProjectHistory } | null`
- Produces (`src/state/useProjectStore.ts`):
  - `useProjectStore(projectRecord: ProjectRecord | null, onProjectUpdated?: (record: ProjectRecord) => void)` retournant en plus `{ canUndo, canRedo, undo, redo }` (avec rechargement à la volée des `ImageBitmap` manquants dans `assets` après `undo`/`redo`, sauvegarde auto de `{ ...record, state, history, updatedAt }` dans `projectDb`, et rétention des blobs médias tant qu'ils sont dans `state`/`past`/`future`).

- [ ] **Step 1: Écrire les tests en échec dans `src/engine/history.test.ts`**
  Tester :
  1. `pushHistory` borne `past` à `100` étapes max et vide `future`.
  2. `undoHistory` / `redoHistory` restaurent exactement l'état précédent/suivant et gèrent les bornes vides (`null`).
  3. Regroupement curseur : 5 appels consécutifs avec `coalesceKey: 'photo-duration:p1'` à 80 ms d'intervalle ne créent qu'**une** seule entrée dans `past` (un seul `undoHistory` revient à l'état initial d'avant le glissement).
- [ ] **Step 2: Vérifier RED** (`npx vitest run src/engine/history.test.ts`).
- [ ] **Step 3: Implémenter `src/engine/history.ts` et adapter `src/state/useProjectStore.ts`**.
- [ ] **Step 4: Vérifier GREEN** (`npx vitest run src/engine/history.test.ts src/storage/draftStore.test.ts src/storage/projectDb.test.ts`).
- [ ] **Step 5: Commit**.

---

### Task 3: Hook `useProjectsManager` (sessionStorage froid/arrière-plan) & `useInstallPrompt`

**Files:**
- Create: `src/state/useProjectsManager.ts`
- Create: `src/pwa/useInstallPrompt.ts`
- Test: `src/state/useProjectsManager.test.ts`

**Interfaces:**
- Produces (`src/state/useProjectsManager.ts`):
  - `SESSION_ACTIVE_PROJECT_KEY = 'diapo-active-project-id'`
  - `useProjectsManager()` -> `{ projects, activeProject, loading, openProject, createProject, renameProject, deleteProject, closeProjectToList, syncUpdatedProject }`
- Produces (`src/pwa/useInstallPrompt.ts`):
  - `useInstallPrompt()` -> `{ canInstall: boolean; promptInstall: () => Promise<void> }`

- [ ] **Step 1: Écrire les tests en échec dans `src/state/useProjectsManager.test.ts`**
  Tester avec `fake-indexeddb/auto` + `sessionStorage` :
  1. À froid (`sessionStorage` vide), `activeProject` est `null` (affiche la liste **Mes projets**), même si des projets existent en base.
  2. Quand `sessionStorage` contient un ID de projet existant (retour d'arrière-plan), `activeProject` restaure automatiquement ce projet à l'ouverture ; s'il contient un ID inexistant, `activeProject` retombe proprement à `null`.
  3. `createProject()` crée `'Projet 1'`, écrit son ID dans `sessionStorage`, `renameProject()` met à jour son nom en base, `closeProjectToList()` vide `sessionStorage`, et `deleteProject()` le supprime de la liste et d'IndexedDB.
- [ ] **Step 2: Vérifier RED** (`npx vitest run src/state/useProjectsManager.test.ts`).
- [ ] **Step 3: Implémenter `src/state/useProjectsManager.ts` et `src/pwa/useInstallPrompt.ts`**.
- [ ] **Step 4: Vérifier GREEN** (`npx vitest run src/state/useProjectsManager.test.ts`).
- [ ] **Step 5: Commit**.

---

### Task 4: Écran « Mes projets », Boutons `↶` / `↷` dans `TopBar` & Bouton d'installation

**Files:**
- Create: `src/components/ProjectsScreen.tsx`
- Modify: `src/components/TopBar.tsx`, `src/App.tsx`, `src/styles/app.css`
- Modify: `src/App.test.tsx`

- [ ] **Step 1: Mettre à jour `src/App.test.tsx` (RED)**
  Tester :
  1. Au lancement à froid (`activeProject === null`), affiche `Mes projets`, `+ Nouveau projet`, les cartes projets (nb photos, durée), bouton `Installer sur le téléphone` quand `canInstall` est true, renommage et suppression avec confirmation.
  2. Dans l'éditeur (quand `activeProject` est ouvert), la barre haute affiche `← Projets`, `Annuler` (`↶`), `Rétablir` (`↷`), le format, le cadrage et `Exporter` (sans l'ancien bouton `Nouveau`), et le clic sur `↶` / `↷` appelle `undo()` / `redo()`.
- [ ] **Step 2: Vérifier RED** (`npx vitest run src/App.test.tsx`).
- [ ] **Step 3: Implémenter `ProjectsScreen.tsx` et mettre à jour `TopBar.tsx`, `App.tsx`, `app.css`**.
- [ ] **Step 4: Vérifier GREEN** (`npx vitest run` sur toute la suite + `npm run build`).
- [ ] **Step 5: Commit**.
