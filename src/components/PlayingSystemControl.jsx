"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import useSystems from "@/lib/hooks/useSystems";

const buttonClass =
  "cursor-pointer rounded-lg border border-gray-700 px-3 py-2 text-sm text-gray-300 hover:border-cyan-400 hover:text-cyan-300 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400";

function SystemPicker({ userGame, starting, disabled, onSave, onCancel }) {
  const { systems, loading, error, reload } = useSystems();
  const [selectedId, setSelectedId] = useState(userGame.playingOnId || "");
  const requiresSystem = starting && (userGame.systems || []).length > 1;

  return (
    <div className="mt-3 space-y-3 rounded-lg border border-gray-700 p-3">
      <label className="block space-y-2 text-sm text-gray-300">
        <span>Which system are you playing {userGame.game.title} on?</span>
        <select
          value={selectedId}
          onChange={event => setSelectedId(event.target.value)}
          disabled={disabled || loading || !!error}
          className="block w-full cursor-pointer rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400 disabled:cursor-not-allowed"
        >
          <option value="">
            {loading ? "Loading systems..." : "Pick a system"}
          </option>
          {systems.map(system => (
            <option key={system.id} value={system.id}>
              {system.name}
            </option>
          ))}
        </select>
      </label>
      {error && (
        <div>
          <p role="alert" className="text-pretty text-sm text-red-400">
            {error}
          </p>
          <button
            type="button"
            onClick={reload}
            disabled={disabled}
            className={buttonClass}
          >
            Try again
          </button>
        </div>
      )}
      {!loading && !error && systems.length === 0 && (
        <p className="text-pretty text-sm text-gray-400">
          You haven’t added any systems yet.
        </p>
      )}
      <Link
        href="/systems"
        className="inline-block cursor-pointer text-sm text-cyan-400 hover:text-cyan-300"
      >
        Add a system
      </Link>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => onSave(selectedId)}
          disabled={disabled || loading || !!error || !selectedId}
          className={buttonClass}
        >
          {starting ? "Start on this system" : "Save system"}
        </button>
        {!requiresSystem && (
          <button
            type="button"
            onClick={() => onSave(null)}
            disabled={disabled}
            className={buttonClass}
          >
            {starting ? "Skip for now" : "Clear system"}
          </button>
        )}
        <button
          type="button"
          onClick={onCancel}
          disabled={disabled}
          className={buttonClass}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

export default function PlayingSystemControl({
  userGame,
  starting = false,
  disabled = false,
  onSave,
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [savedGame, setSavedGame] = useState(null);
  const currentGame =
    savedGame?.source === userGame ? savedGame.value : userGame;

  async function save(playingOnId) {
    setSaving(true);
    setError("");
    try {
      if (onSave) {
        await onSave(playingOnId);
      } else {
        const response = await fetch(`/api/user/games/${userGame.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ playingOnId }),
        });
        const data = await response.json();
        if (!response.ok)
          throw new Error(data.error || "Could not save your system.");
        setSavedGame({ source: userGame, value: data.userGame });
        router.refresh();
      }
      setOpen(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  function begin() {
    setError("");
    if (starting && userGame.systems?.length === 1) {
      save(userGame.systems[0].systemId);
    } else {
      setOpen(true);
    }
  }

  return (
    <div>
      {!open && (
        <button
          type="button"
          onClick={begin}
          disabled={disabled || saving}
          className={buttonClass}
        >
          {saving
            ? "Saving..."
            : starting
              ? "Start playing"
              : currentGame.playingOn
                ? `Playing on ${currentGame.playingOn.name}`
                : "Pick a system"}
        </button>
      )}
      {open && (
        <SystemPicker
          userGame={currentGame}
          starting={starting}
          disabled={disabled || saving}
          onSave={save}
          onCancel={() => {
            setOpen(false);
            setError("");
          }}
        />
      )}
      {error && (
        <p role="alert" className="mt-2 text-pretty text-sm text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
