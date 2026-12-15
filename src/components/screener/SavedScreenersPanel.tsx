import React, { useState } from 'react';
import { Bookmark, Edit3, Play, Trash2 } from 'lucide-react';
import type { NavRouteId } from '../../config/navigation';
import type { SavedScreenerDto, SavedScreenersListResponseDto } from '../../types/foundation';
import { formatIstTimestamp } from '../../utils/marketStatus';
import {
  EmptyState,
  GlassCard,
  LoadingSkeleton,
  Modal,
  PrimaryButton,
  SecondaryButton,
  TextInput,
} from '../ui';

export interface SavedScreenersPanelProps {
  isAuthenticated: boolean;
  isDatabaseConnected: boolean;
  loading: boolean;
  savedScreeners: SavedScreenerDto[];
  quota: SavedScreenersListResponseDto['quota'] | null;
  onRunSaved: (screen: SavedScreenerDto) => void;
  onUpdateSaved: (id: string, patch: { name: string; description: string }) => Promise<void>;
  onDeleteSaved: (id: string) => Promise<void>;
  onNavigate: (route: NavRouteId | 'login' | 'register') => void;
}

export function SavedScreenersPanel({
  isAuthenticated,
  isDatabaseConnected,
  loading,
  savedScreeners,
  quota,
  onRunSaved,
  onUpdateSaved,
  onDeleteSaved,
  onNavigate,
}: SavedScreenersPanelProps) {
  const [editTarget, setEditTarget] = useState<{
    id: string;
    name: string;
    description: string;
  } | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget || editTarget.name.trim().length < 2) return;
    setSavingEdit(true);
    try {
      await onUpdateSaved(editTarget.id, {
        name: editTarget.name.trim(),
        description: editTarget.description.trim(),
      });
      setEditTarget(null);
    } finally {
      setSavingEdit(false);
    }
  };

  if (!isAuthenticated) {
    return (
      <GlassCard padding="lg">
        <EmptyState
          icon={<Bookmark className="h-6 w-6" aria-hidden="true" />}
          title="Sign in to save custom stock screens"
          description={
            isDatabaseConnected
              ? 'Saved screener configurations persist securely to your authenticated PostgreSQL account across sessions.'
              : 'PostgreSQL persistence requires DATABASE_URL to be configured. Sign in once connected to save custom screens.'
          }
          action={
            <div className="flex flex-wrap gap-2">
              <PrimaryButton size="sm" onClick={() => onNavigate('login')}>
                Sign In
              </PrimaryButton>
              <SecondaryButton size="sm" onClick={() => onNavigate('register')}>
                Create Account
              </SecondaryButton>
            </div>
          }
        />
      </GlassCard>
    );
  }

  return (
    <div className="space-y-4">
      <GlassCard padding="md" className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-white">Your Saved Screens</h2>
          <p className="text-xs text-[var(--ts-text-muted)]">
            Persisted filter sets scoped strictly to your account with server-enforced subscription quotas.
          </p>
        </div>
        {quota && (
          <div className="text-xs text-[var(--ts-text-muted)] ts-tabular">
            Saved Screens: <strong className="text-white">{savedScreeners.length}</strong> /{' '}
            {quota.maxSavedScreeners} ({quota.tier})
          </div>
        )}
      </GlassCard>

      {loading ? (
        <LoadingSkeleton variant="table" rows={3} />
      ) : savedScreeners.length === 0 ? (
        <GlassCard padding="lg">
          <EmptyState
            icon={<Bookmark className="h-6 w-6" aria-hidden="true" />}
            title="No saved screens yet"
            description="Configure your exchange scope and filter rules in the Screener tab, then click Save Screen to reuse them anytime."
          />
        </GlassCard>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {savedScreeners.map((screen) => (
            <GlassCard key={screen.id} padding="md" className="flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-white">{screen.name}</h3>
                    {screen.description && (
                      <p className="mt-0.5 text-xs text-[var(--ts-text-secondary)]">
                        {screen.description}
                      </p>
                    )}
                  </div>
                  <span className="rounded border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                    {screen.exchangeScope} · {screen.logic}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {screen.filters.length === 0 ? (
                    <span className="text-[11px] text-[var(--ts-text-muted)]">No filter rules</span>
                  ) : (
                    screen.filters.map((rule, idx) => (
                      <span
                        key={`${screen.id}-${rule.field}-${idx}`}
                        className="rounded border border-[var(--ts-border-subtle)] bg-[var(--ts-bg-surface)] px-2 py-0.5 text-[11px] text-slate-200 ts-tabular"
                      >
                        {rule.field} {rule.operator} {String(rule.value ?? '')}
                        {rule.operator === 'between' && rule.valueTo !== undefined
                          ? `–${rule.valueTo}`
                          : ''}
                      </span>
                    ))
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ts-border-subtle)] pt-2.5 text-[11px] text-[var(--ts-text-muted)]">
                <span>Updated {formatIstTimestamp(screen.updatedAt)}</span>
                <div className="flex items-center gap-1.5">
                  <PrimaryButton
                    size="sm"
                    leftIcon={<Play className="h-3 w-3" aria-hidden="true" />}
                    onClick={() => onRunSaved(screen)}
                  >
                    Re-run
                  </PrimaryButton>
                  <button
                    type="button"
                    aria-label={`Edit saved screen ${screen.name}`}
                    onClick={() =>
                      setEditTarget({
                        id: screen.id,
                        name: screen.name,
                        description: screen.description,
                      })
                    }
                    className="rounded p-1.5 text-[var(--ts-text-muted)] hover:text-white"
                  >
                    <Edit3 className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete saved screen ${screen.name}`}
                    onClick={() => void onDeleteSaved(screen.id)}
                    className="rounded p-1.5 text-[var(--ts-text-muted)] hover:text-rose-400"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </GlassCard>
          ))}
        </div>
      )}

      <Modal
        open={editTarget !== null}
        onClose={() => setEditTarget(null)}
        title="Edit Saved Screen"
      >
        <form onSubmit={handleSaveEdit} className="space-y-3 text-xs">
          <TextInput
            label="Screen Name"
            required
            value={editTarget?.name ?? ''}
            onChange={(e) =>
              setEditTarget((prev) => (prev ? { ...prev, name: e.target.value } : null))
            }
          />
          <TextInput
            label="Description (optional)"
            value={editTarget?.description ?? ''}
            onChange={(e) =>
              setEditTarget((prev) => (prev ? { ...prev, description: e.target.value } : null))
            }
          />
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" size="sm" onClick={() => setEditTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" size="sm" loading={savingEdit}>
              Save Changes
            </PrimaryButton>
          </div>
        </form>
      </Modal>
    </div>
  );
}
