'use client';

import { useEffect, useState } from 'react';
import useSystems from '@/lib/hooks/useSystems';
import SystemCheckboxes from './SystemCheckboxes';

export default function GameSystemsEditor({ userGame, onUpdate }) {
  const { systems, loading, error, reload } = useSystems();
  const [selectedIds, setSelectedIds] = useState((userGame.systems || []).map(item => item.systemId));
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setSelectedIds((userGame.systems || []).map(item => item.systemId));
  }, [userGame.id, userGame.systems]);

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setSaveError('');
    setSaved(false);
    try {
      const response = await fetch(`/api/user/games/${userGame.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ systemIds: selectedIds }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not save systems.');
      onUpdate(data.userGame);
      setSaved(true);
    } catch (err) {
      setSaveError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="border-t border-gray-800 pt-5 space-y-3">
      {!userGame.systems?.length && <p className="text-pretty text-sm text-gray-400">No system yet</p>}
      <SystemCheckboxes systems={systems} selectedIds={selectedIds} onChange={ids => { setSelectedIds(ids); setSaved(false); }} loading={loading} error={error} onRetry={reload} disabled={saving} />
      {saveError && <p role="alert" className="text-sm text-red-400">{saveError}</p>}
      {saved && <p role="status" className="text-sm text-cyan-400">Systems saved.</p>}
      <button type="submit" disabled={loading || !!error || saving || systems.length === 0} className="cursor-pointer rounded-lg border border-gray-700 px-4 py-2 text-sm text-white hover:border-cyan-500 disabled:opacity-50 disabled:cursor-not-allowed">
        {saving ? 'Saving...' : 'Save Systems'}
      </button>
    </form>
  );
}
