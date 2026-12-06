import { useState } from 'react';
import { Check, FolderOpen, Pencil, Plus, Smartphone, Trash2, X } from 'lucide-react';
import type { ProjectRecord } from '../types/project';
import { getTotalDuration } from '../engine/timeline';

interface ProjectsScreenProps {
  projects: ProjectRecord[];
  canInstall: boolean;
  onInstall: () => void;
  onCreateProject: () => void;
  onOpenProject: (id: string) => void;
  onRenameProject: (id: string, name: string) => void;
  onDeleteProject: (id: string) => void;
}

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatDate(ts: number): string {
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return '';
  }
}

export function ProjectsScreen({
  projects,
  canInstall,
  onInstall,
  onCreateProject,
  onOpenProject,
  onRenameProject,
  onDeleteProject,
}: ProjectsScreenProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const startRename = (proj: ProjectRecord) => {
    setConfirmDeleteId(null);
    setEditingId(proj.id);
    setDraftName(proj.name);
  };

  const submitRename = (id: string) => {
    const trimmed = draftName.trim();
    if (trimmed) {
      onRenameProject(id, trimmed);
    }
    setEditingId(null);
  };

  return (
    <div className="app-shell projects-screen">
      <header className="projects-header">
        <h1 className="brand-title">Diapo</h1>
        {canInstall && (
          <button type="button" className="pill-btn accent install-btn" onClick={onInstall}>
            <Smartphone size={15} />
            <span>Installer sur le téléphone</span>
          </button>
        )}
      </header>

      <button type="button" className="primary-btn new-project-btn" onClick={onCreateProject}>
        <Plus size={18} />
        <span>Nouveau projet</span>
      </button>

      <div className="projects-section-label">Mes projets ({projects.length})</div>

      <div className="projects-list">
        {projects.length === 0 ? (
          <div className="projects-empty">Aucun projet enregistré.</div>
        ) : (
          projects.map((proj) => {
            const photoCount = proj.state.photos.length;
            const totalMs = getTotalDuration(proj.state);
            const isEditing = editingId === proj.id;
            const isConfirmingDelete = confirmDeleteId === proj.id;

            return (
              <div key={proj.id} className="project-card">
                {isEditing ? (
                  <div className="project-rename-row">
                    <input
                      type="text"
                      className="rename-input"
                      value={draftName}
                      autoFocus
                      maxLength={48}
                      aria-label="Nom du projet"
                      onChange={(e) => setDraftName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') submitRename(proj.id);
                        if (e.key === 'Escape') setEditingId(null);
                      }}
                    />
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => submitRename(proj.id)}
                      aria-label="Valider le nom"
                    >
                      <Check size={15} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => setEditingId(null)}
                      aria-label="Annuler le renommage"
                    >
                      <X size={15} />
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      className="project-card-main"
                      onClick={() => onOpenProject(proj.id)}
                    >
                      <div className="project-name-row">
                        <FolderOpen size={16} />
                        <span className="project-name">{proj.name}</span>
                      </div>
                      <div className="project-meta">
                        <span>
                          {photoCount} photo{photoCount > 1 ? 's' : ''}
                        </span>
                        <span>·</span>
                        <span>{formatDuration(totalMs)}</span>
                        <span>·</span>
                        <span>{formatDate(proj.updatedAt)}</span>
                      </div>
                    </button>

                    <div className="project-card-actions">
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => startRename(proj)}
                        aria-label={`Renommer ${proj.name}`}
                      >
                        <Pencil size={14} />
                      </button>

                      {isConfirmingDelete ? (
                        <button
                          type="button"
                          className="pill-btn danger"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            onDeleteProject(proj.id);
                          }}
                          aria-label={`Confirmer suppression ${proj.name}`}
                        >
                          Confirmer
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="icon-btn danger"
                          onClick={() => {
                            setEditingId(null);
                            setConfirmDeleteId(proj.id);
                          }}
                          aria-label={`Supprimer ${proj.name}`}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
