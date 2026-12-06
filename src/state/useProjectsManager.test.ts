import 'fake-indexeddb/auto';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { clearAllProjectsAndMedia, saveProjectRecord } from '../storage/projectDb';
import { SESSION_ACTIVE_PROJECT_KEY, useProjectsManager } from './useProjectsManager';
import type { ProjectRecord } from '../types/project';

function makeProject(id: string, name: string, updatedAt = 1000): ProjectRecord {
  return {
    id,
    name,
    createdAt: 1000,
    updatedAt,
    state: {
      aspectRatio: '9:16',
      fitMode: 'blur-fit',
      loopPhotos: false,
      photos: [],
      audioClips: [],
    },
    history: { past: [], future: [] },
  };
}

describe('useProjectsManager', () => {
  beforeEach(async () => {
    sessionStorage.clear();
    await clearAllProjectsAndMedia();
  });

  it('lands on projects list on cold start when sessionStorage is empty', async () => {
    await saveProjectRecord(makeProject('p1', 'Projet 1'));

    const { result } = renderHook(() => useProjectsManager());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.projects).toHaveLength(1);
    expect(result.current.activeProject).toBeNull();
  });

  it('restores activeProject from sessionStorage on background return and falls back cleanly if missing', async () => {
    await saveProjectRecord(makeProject('p1', 'Projet 1'));
    sessionStorage.setItem(SESSION_ACTIVE_PROJECT_KEY, 'p1');

    const { result } = renderHook(() => useProjectsManager());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.activeProject?.id).toBe('p1');

    sessionStorage.setItem(SESSION_ACTIVE_PROJECT_KEY, 'deleted-id');
    const { result: result2 } = renderHook(() => useProjectsManager());
    await waitFor(() => expect(result2.current.loading).toBe(false));
    expect(result2.current.activeProject).toBeNull();
  });

  it('creates Projet 1, renames, closes to list, and deletes cleanly', async () => {
    const { result } = renderHook(() => useProjectsManager());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.createProject();
    });

    expect(result.current.activeProject?.name).toBe('Projet 1');
    expect(sessionStorage.getItem(SESSION_ACTIVE_PROJECT_KEY)).toBe(result.current.activeProject?.id);

    const createdId = result.current.activeProject!.id;
    await act(async () => {
      await result.current.renameProject(createdId, 'Anniversaire');
    });
    expect(result.current.activeProject?.name).toBe('Anniversaire');

    act(() => {
      result.current.closeProjectToList();
    });
    expect(result.current.activeProject).toBeNull();
    expect(sessionStorage.getItem(SESSION_ACTIVE_PROJECT_KEY)).toBeNull();

    await act(async () => {
      await result.current.deleteProject(createdId);
    });
    expect(result.current.projects).toHaveLength(0);
  });
});
