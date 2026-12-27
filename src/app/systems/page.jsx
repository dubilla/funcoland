'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';

const buttonClass = 'cursor-pointer rounded-lg border border-gray-700 px-3 py-2 text-sm text-gray-300 hover:border-cyan-400 hover:text-cyan-300 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400';
const inputClass = 'w-full rounded-lg border border-gray-700 bg-[#0a0e27] px-3 py-2 text-white focus:border-cyan-400 focus:outline-none focus:ring-1 focus:ring-cyan-400 disabled:opacity-50';

async function requestSystems(url, options) {
  const response = await fetch(url, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Could not save your systems. Please try again.');
  return data;
}

function jsonRequest(method, body) {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

export default function SystemsPage() {
  const [systems, setSystems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [newName, setNewName] = useState('');
  const [draftNames, setDraftNames] = useState({});
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [message, setMessage] = useState('');
  const dialogRef = useRef(null);

  async function loadSystems() {
    setLoading(true);
    setLoadError('');
    try {
      const data = await requestSystems('/api/user/systems');
      setSystems(data.systems);
    } catch (error) {
      setLoadError(error.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadSystems(); }, []);

  async function saveAction(scope, action) {
    setBusy(true);
    setActionError(null);
    setMessage('');
    try {
      await action();
    } catch (error) {
      setActionError({ scope, message: error.message });
    } finally {
      setBusy(false);
    }
  }

  function addSystem(event) {
    event.preventDefault();
    const name = newName.trim();
    if (!name) return;
    saveAction('add', async () => {
      const data = await requestSystems('/api/user/systems', jsonRequest('POST', { name }));
      setSystems(previous => [...previous, data.system]);
      setNewName('');
      setMessage(`${data.system.name} added.`);
    });
  }

  function renameSystem(event, system) {
    event.preventDefault();
    const name = (draftNames[system.id] ?? system.name).trim();
    if (!name || name === system.name) return;
    saveAction(system.id, async () => {
      const data = await requestSystems(`/api/user/systems/${system.id}`, jsonRequest('PATCH', { name }));
      setSystems(previous => previous.map(item => item.id === system.id ? data.system : item));
      setDraftNames(previous => ({ ...previous, [system.id]: data.system.name }));
      setMessage('System renamed. Its game badges have been updated.');
    });
  }

  function reorderSystem(index, direction) {
    const ordered = [...systems];
    const target = index + direction;
    if (target < 0 || target >= ordered.length) return;
    [ordered[index], ordered[target]] = [ordered[target], ordered[index]];
    saveAction(systems[index].id, async () => {
      const data = await requestSystems('/api/user/systems', jsonRequest('PATCH', { systemIds: ordered.map(system => system.id) }));
      setSystems(data.systems);
      setMessage('System order saved.');
    });
  }

  function confirmRemoval(system) {
    setRemoving(system);
    setActionError(null);
    dialogRef.current.showModal();
  }

  function removeSystem() {
    if (!removing) return;
    saveAction('remove', async () => {
      await requestSystems(`/api/user/systems/${removing.id}`, { method: 'DELETE' });
      setSystems(previous => previous.filter(system => system.id !== removing.id));
      setMessage(`${removing.name} removed. Your games are still in your collection.`);
      dialogRef.current.close();
      setRemoving(null);
    });
  }

  return (
    <div className="min-h-dvh bg-[#0a0e27] px-4 py-8 text-white sm:px-6">
      <div className="mx-auto max-w-3xl">
        <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-balance text-3xl font-black text-cyan-400">MY SYSTEMS</h1>
            <p className="mt-2 text-pretty text-sm text-gray-400">The consoles, computers and handhelds you play on. Use any names that work for you.</p>
          </div>
          <Link href="/games" className="cursor-pointer text-sm text-cyan-400 hover:text-cyan-300">Back to My Games →</Link>
        </div>

        {loading ? (
          <div role="status" className="space-y-4 rounded-2xl border border-gray-800 bg-[#0f172a] p-6">
            <span className="sr-only">Loading systems...</span>
            <div className="h-5 w-32 rounded bg-gray-800" />
            <div className="h-10 rounded bg-gray-800" />
            <div className="h-10 rounded bg-gray-800" />
          </div>
        ) : loadError ? (
          <div className="rounded-2xl border border-gray-700 bg-[#0f172a] p-6">
            <p role="alert" className="mb-4 text-pretty text-sm text-red-400">{loadError}</p>
            <button onClick={loadSystems} className={buttonClass}>Try again</button>
          </div>
        ) : (
          <>
            <section className="mb-6 rounded-2xl border border-cyan-500/20 bg-[#0f172a] p-6" aria-labelledby="add-system-heading">
              <h2 id="add-system-heading" className="text-balance text-lg font-bold">{systems.length ? 'Add a system' : 'Add your first system'}</h2>
              {!systems.length && <p className="mt-2 text-pretty text-sm text-gray-400">Add a system, then mark where you have each game. Games with none checked stay in your collection.</p>}
              <form onSubmit={addSystem} className="mt-4">
                <label htmlFor="system-name" className="mb-2 block text-sm text-gray-300">System name</label>
                <div className="flex flex-wrap gap-3">
                  <input id="system-name" value={newName} onChange={event => setNewName(event.target.value)} placeholder="PS5, Switch, Steam Deck..." required disabled={busy} className={inputClass + ' min-w-0 flex-1'} />
                  <button type="submit" disabled={busy || !newName.trim()} className="cursor-pointer rounded-lg bg-cyan-500 px-4 py-2 font-bold text-gray-950 hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-40">Add system</button>
                </div>
                {actionError?.scope === 'add' && <p role="alert" className="mt-3 text-pretty text-sm text-red-400">{actionError.message}</p>}
              </form>
            </section>

            {systems.length > 0 && (
              <section aria-labelledby="systems-heading" aria-busy={busy}>
                <h2 id="systems-heading" className="mb-2 text-balance text-lg font-bold">Your systems</h2>
                <p className="mb-4 text-pretty text-sm text-gray-400">This order is used for checkboxes and game badges.</p>
                <ol className="space-y-3">
                  {systems.map((system, index) => (
                    <li key={system.id} className="rounded-xl border border-gray-800 bg-[#0f172a] p-4">
                      <form onSubmit={event => renameSystem(event, system)}>
                        <label htmlFor={`system-${system.id}`} className="sr-only">Name for {system.name}</label>
                        <div className="flex flex-wrap gap-2">
                          <input id={`system-${system.id}`} value={draftNames[system.id] ?? system.name} onChange={event => setDraftNames(previous => ({ ...previous, [system.id]: event.target.value }))} required disabled={busy} className={inputClass + ' min-w-0 flex-1'} />
                          <button type="submit" disabled={busy || !(draftNames[system.id] ?? system.name).trim() || (draftNames[system.id] ?? system.name).trim() === system.name} className={buttonClass}>Save name</button>
                        </div>
                      </form>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button onClick={() => reorderSystem(index, -1)} disabled={busy || index === 0} aria-label={`Move ${system.name} up`} className={buttonClass}>↑ Up</button>
                        <button onClick={() => reorderSystem(index, 1)} disabled={busy || index === systems.length - 1} aria-label={`Move ${system.name} down`} className={buttonClass}>↓ Down</button>
                        <button onClick={() => confirmRemoval(system)} disabled={busy} aria-label={`Remove ${system.name}`} className={buttonClass}>Remove</button>
                      </div>
                      {actionError?.scope === system.id && <p role="alert" className="mt-3 text-pretty text-sm text-red-400">{actionError.message}</p>}
                    </li>
                  ))}
                </ol>
              </section>
            )}
            <p role="status" className="mt-4 text-pretty text-sm text-cyan-300">{busy ? 'Saving...' : message}</p>
          </>
        )}

        <dialog ref={dialogRef} role="alertdialog" aria-labelledby="remove-title" aria-describedby="remove-description" onCancel={event => { if (busy) event.preventDefault(); }} onClose={() => setRemoving(null)} className="w-full max-w-md rounded-2xl border border-gray-700 bg-[#0f172a] p-6 text-white backdrop:bg-black/70">
          <h2 id="remove-title" className="text-balance text-xl font-bold">Remove {removing?.name}?</h2>
          <p id="remove-description" className="mt-3 text-pretty text-sm text-gray-300">Its badges will be removed from your games. All games will stay in your collection.</p>
          {actionError?.scope === 'remove' && <p role="alert" className="mt-3 text-pretty text-sm text-red-400">{actionError.message}</p>}
          <div className="mt-6 flex justify-end gap-3">
            <button type="button" autoFocus disabled={busy} onClick={() => dialogRef.current.close()} className={buttonClass}>Cancel</button>
            <button type="button" disabled={busy} onClick={removeSystem} className="cursor-pointer rounded-lg bg-cyan-500 px-4 py-2 font-bold text-gray-950 hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-40">{busy ? 'Removing...' : 'Remove system'}</button>
          </div>
        </dialog>
      </div>
    </div>
  );
}
