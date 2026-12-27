'use client';

import Link from 'next/link';

export default function SystemCheckboxes({ systems, selectedIds, onChange, loading, error, onRetry, disabled = false }) {
  return (
    <fieldset disabled={disabled || loading} className="space-y-3">
      <legend className="text-sm font-bold text-white mb-2">Where I have it</legend>
      {loading ? <p className="text-sm text-gray-400">Loading systems...</p> : error ? (
        <div>
          <p role="alert" className="text-sm text-red-400">{error}</p>
          <button type="button" disabled={false} onClick={onRetry} className="cursor-pointer text-sm text-cyan-400">Retry loading systems</button>
        </div>
      ) : systems.length === 0 ? (
        <p className="text-pretty text-sm text-gray-400">
          Track where you have each game. <Link href="/systems" className="cursor-pointer text-cyan-400 underline">Add a system</Link> to get started.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-3">
            {systems.map(system => (
              <label key={system.id} className="cursor-pointer flex items-center gap-2 text-sm text-gray-200 break-all">
                <input type="checkbox" className="cursor-pointer accent-cyan-500" checked={selectedIds.includes(system.id)} onChange={event => onChange(event.target.checked ? [...selectedIds, system.id] : selectedIds.filter(id => id !== system.id))} />
                {system.name}
              </label>
            ))}
          </div>
          <p className="text-pretty text-xs text-gray-400">None checked means you don’t have it yet.</p>
        </>
      )}
    </fieldset>
  );
}
