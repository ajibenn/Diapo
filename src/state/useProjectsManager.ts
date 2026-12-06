import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ProjectRecord } from '../types/project';
import {
  deleteProjectAndOrphanMedia,
  getNextDefaultProjectName,
  listProjects,
  saveProjectRecord,
} from '../storage/projectDb';
import { createInitialProjectState } from './useProjectStore';

export const SESSION_ACTIVE_PROJECT_KEY = 'diapo-active-project-id';

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function useProjectsManager() {
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const projectsRef = useRef(projects);
  projectsRef.current = projects;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const loaded = await listProjects();
        if (cancelled) return;
        setProjects(loaded);

        const sessionId = sessionStorage.getItem(SESSION_ACTIVE_PROJECT_KEY);
        if (sessionId && loaded.some((p) => p.id === sessionId)) {
          setActiveProjectId(sessionId);
        } else {
          sessionStorage.removeItem(SESSION_ACTIVE_PROJECT_KEY);
          setActiveProjectId(null);
        }
      } catch {
        if (!cancelled) {
          setProjects([]);
          setActiveProjectId(null);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? null,
    [projects, activeProjectId],
  );

  const openProject = useCallback((id: string) => {
    sessionStorage.setItem(SESSION_ACTIVE_PROJECT_KEY, id);
    setActiveProjectId(id);
  }, []);

  const createProject = useCallback(async () => {
    const name = getNextDefaultProjectName(projectsRef.current.map((p) => p.name));
    const now = Date.now();
    const record: ProjectRecord = {
      id: generateId(),
      name,
      createdAt: now,
      updatedAt: now,
      state: createInitialProjectState(),
      history: { past: [], future: [] },
    };
    await saveProjectRecord(record);
    setProjects((prev) => [record, ...prev]);
    sessionStorage.setItem(SESSION_ACTIVE_PROJECT_KEY, record.id);
    setActiveProjectId(record.id);
    return record;
  }, []);

  const renameProject = useCallback(async (id: string, rawName: string) => {
    const trimmed = rawName.trim();
    if (!trimmed) return;
    const existing = projectsRef.current.find((p) => p.id === id);
    if (!existing) return;
    const updated: ProjectRecord = {
      ...existing,
      name: trimmed,
      updatedAt: Date.now(),
    };
    await saveProjectRecord(updated);
    setProjects((prev) =>
      prev.map((p) => (p.id === id ? updated : p)).sort((a, b) => b.updatedAt - a.updatedAt),
    );
  }, []);

  const deleteProject = useCallback(async (id: string) => {
    await deleteProjectAndOrphanMedia(id);
    setProjects((prev) => prev.filter((p) => p.id !== id));
    if (sessionStorage.getItem(SESSION_ACTIVE_PROJECT_KEY) === id) {
      sessionStorage.removeItem(SESSION_ACTIVE_PROJECT_KEY);
    }
    setActiveProjectId((prev) => (prev === id ? null : prev));
  }, []);

  const closeProjectToList = useCallback(() => {
    sessionStorage.removeItem(SESSION_ACTIVE_PROJECT_KEY);
    setActiveProjectId(null);
  }, []);

  const syncUpdatedProject = useCallback((updated: ProjectRecord) => {
    setProjects((prev) =>
      prev
        .map((p) => (p.id === updated.id ? updated : p))
        .sort((a, b) => b.updatedAt - a.updatedAt),
    );
  }, []);

  return {
    projects,
    activeProject,
    loading,
    openProject,
    createProject,
    renameProject,
    deleteProject,
    closeProjectToList,
    syncUpdatedProject,
  };
}
