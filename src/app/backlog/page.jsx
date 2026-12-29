"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import useSystems from "@/lib/hooks/useSystems";
import Link from "next/link";
import PlayingSystemControl from "@/components/PlayingSystemControl";
import TypeFilter from "@/components/TypeFilter";

const buttonClass =
  "cursor-pointer rounded-lg border border-gray-700 px-3 py-2 text-sm text-gray-300 hover:border-cyan-400 hover:text-cyan-300 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400";

async function request(url, body) {
  const response = await fetch(
    url,
    body === undefined
      ? undefined
      : {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
  );
  const data = await response.json();
  if (!response.ok)
    throw new Error(
      data.error || "Could not save your backlog. Please try again."
    );
  return data;
}

export default function BacklogPage() {
  return (
    <Suspense
      fallback={
        <p role="status" className="p-6 text-gray-400">
          Loading backlog...
        </p>
      }
    >
      <BacklogContent />
    </Suspense>
  );
}

function BacklogContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const systemId = searchParams.get("system") || "";
  const type = searchParams.get("type") || "";
  const {
    systems,
    loading: systemsLoading,
    error: systemsError,
    reload: reloadSystems,
  } = useSystems();
  const selectedSystem = systems.find(system => system.id === systemId);
  const [backlog, setBacklog] = useState({ nowPlaying: [], upNext: [] });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const hasSystem = game =>
    game.systems?.some(system => system.systemId === systemId);
  const hasType = game => !type || game.tags?.some(tag => tag.tag === type);
  const nowPlaying = backlog.nowPlaying.filter(
    game =>
      hasType(game) &&
      (!systemId ||
        (game.playingOnId ? game.playingOnId === systemId : hasSystem(game)))
  );
  const upNext = backlog.upNext.filter(
    game => hasType(game) && (!systemId || hasSystem(game))
  );
  const types = backlog.types || [];

  function selectFilter(name, value) {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(name, value);
    else params.delete(name);
    const query = params.toString();
    router.push(query ? `/backlog?${query}` : "/backlog", { scroll: false });
  }

  async function loadBacklog() {
    setLoading(true);
    setLoadError("");
    try {
      setBacklog(await request("/api/user/backlog"));
    } catch (error) {
      setLoadError(error.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadBacklog();
  }, []);

  async function save(id, action, successMessage, propagateError = false) {
    setBusy(true);
    setActionError(null);
    setMessage("");
    try {
      setBacklog(await action());
      setMessage(successMessage);
    } catch (error) {
      setActionError({ id, message: error.message });
      if (propagateError) throw error;
    } finally {
      setBusy(false);
    }
  }

  function move(game, index, direction) {
    const anchor = upNext[index + direction];
    if (!anchor) return;
    save(
      game.id,
      () =>
        request("/api/user/backlog", {
          id: game.id,
          anchorId: anchor.id,
          placement: direction < 0 ? "before" : "after",
        }),
      "Backlog order saved."
    );
  }

  function changeStatus(game, status, playingOnId) {
    return save(
      game.id,
      async () => {
        await request(`/api/user/games/${game.id}`, {
          status,
          ...(playingOnId !== undefined && { playingOnId }),
        });
        return request("/api/user/backlog");
      },
      status === "BACKLOG"
        ? `${game.game.title} returned to the top of Up Next.`
        : `${game.game.title} updated.`,
      status === "CURRENTLY_PLAYING"
    );
  }

  function gameRow(game, index, playing) {
    return (
      <li
        key={game.id}
        className="rounded-xl border border-gray-800 bg-[#0f172a] p-4 sm:p-5"
      >
        <div className="flex items-start gap-3">
          {!playing && (
            <span className="pt-1 text-sm tabular-nums text-gray-400">
              {index + 1}.
            </span>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`/games/${game.id}/edit`}
                className="cursor-pointer break-words text-lg font-bold text-white hover:text-cyan-300"
              >
                {game.game.title}
              </Link>
              {!game.systems?.length && (
                <span className="rounded bg-cyan-500/15 px-2 py-1 text-xs text-cyan-300">
                  No system yet
                </span>
              )}
            </div>
            {playing && (
              <>
                <p className="mt-1 text-sm tabular-nums text-gray-400">
                  {game.progressPercent || 0}% complete
                </p>
                <div className="mt-2">
                  <PlayingSystemControl
                    userGame={game}
                    disabled={busy}
                    onSave={playingOnId =>
                      save(
                        game.id,
                        async () => {
                          await request(`/api/user/games/${game.id}`, {
                            playingOnId,
                          });
                          return request("/api/user/backlog");
                        },
                        "Playing system saved.",
                        true
                      )
                    }
                  />
                </div>
              </>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              {playing ? (
                <>
                  <button
                    onClick={() => changeStatus(game, "BACKLOG")}
                    disabled={busy}
                    className={buttonClass}
                  >
                    Return to backlog
                  </button>
                  <button
                    onClick={() => changeStatus(game, "COMPLETED")}
                    disabled={busy}
                    className={buttonClass}
                  >
                    Finish
                  </button>
                  <button
                    onClick={() => changeStatus(game, "ABANDONED")}
                    disabled={busy}
                    className={buttonClass}
                  >
                    Abandon
                  </button>
                </>
              ) : (
                <>
                  <button
                    onClick={() => move(game, index, -1)}
                    disabled={busy || index === 0}
                    aria-label={`Move ${game.game.title} up`}
                    className={buttonClass}
                  >
                    ↑ Up
                  </button>
                  <button
                    onClick={() => move(game, index, 1)}
                    disabled={busy || index === upNext.length - 1}
                    aria-label={`Move ${game.game.title} down`}
                    className={buttonClass}
                  >
                    ↓ Down
                  </button>
                  <PlayingSystemControl
                    userGame={game}
                    starting
                    disabled={busy}
                    onSave={playingOnId =>
                      changeStatus(game, "CURRENTLY_PLAYING", playingOnId)
                    }
                  />
                </>
              )}
            </div>
            {actionError?.id === game.id && (
              <p role="alert" className="mt-3 text-pretty text-sm text-red-400">
                {actionError.message}
              </p>
            )}
          </div>
        </div>
      </li>
    );
  }

  return (
    <div className="min-h-dvh bg-[#0a0e27] px-4 py-8 text-white sm:px-6">
      <div className="mx-auto max-w-3xl">
        <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-balance text-3xl font-black text-cyan-400">
              MY BACKLOG
            </h1>
            <p className="mt-2 text-pretty text-sm text-gray-400">
              Everything you plan to play, in your order.
            </p>
          </div>
          <Link
            href="/games/add"
            className="cursor-pointer rounded-lg bg-cyan-500 px-4 py-2 font-bold text-gray-950 hover:bg-cyan-400"
          >
            Add games
          </Link>
        </div>
        <div
          role="group"
          aria-label="Filter by system"
          className="mb-6 flex flex-wrap gap-2"
        >
          <button
            type="button"
            aria-pressed={!systemId}
            onClick={() => selectFilter("system", "")}
            className={
              buttonClass +
              " aria-pressed:border-cyan-400 aria-pressed:bg-cyan-500/15 aria-pressed:text-cyan-300"
            }
          >
            All
          </button>
          {systems.map(system => (
            <button
              key={system.id}
              type="button"
              aria-pressed={systemId === system.id}
              onClick={() => selectFilter("system", system.id)}
              className={
                buttonClass +
                " max-w-full break-words aria-pressed:border-cyan-400 aria-pressed:bg-cyan-500/15 aria-pressed:text-cyan-300"
              }
            >
              {system.name}
            </button>
          ))}
        </div>
        <TypeFilter
          types={types}
          value={type}
          onChange={value => selectFilter("type", value)}
        />
        {systemsLoading && (
          <p role="status" className="mb-4 text-sm text-gray-400">
            Loading systems...
          </p>
        )}
        {systemsError && (
          <div className="mb-4">
            <p role="alert" className="text-pretty text-sm text-red-400">
              {systemsError}
            </p>
            <button
              type="button"
              onClick={reloadSystems}
              className={buttonClass}
            >
              Retry loading systems
            </button>
          </div>
        )}
        {systemId && !systemsLoading && !systemsError && !selectedSystem && (
          <p role="status" className="mb-4 text-pretty text-sm text-gray-400">
            This system is no longer available. Choose All to see your backlog.
          </p>
        )}
        {loading ? (
          <div
            role="status"
            className="space-y-4 rounded-xl border border-gray-800 bg-[#0f172a] p-6"
          >
            <span className="sr-only">Loading backlog...</span>
            <div className="h-5 w-32 rounded bg-gray-800" />
            <div className="h-20 rounded bg-gray-800" />
            <div className="h-20 rounded bg-gray-800" />
          </div>
        ) : loadError ? (
          <div className="rounded-xl border border-gray-800 bg-[#0f172a] p-6">
            <p role="alert" className="mb-4 text-pretty text-sm text-red-400">
              {loadError}
            </p>
            <button onClick={loadBacklog} className={buttonClass}>
              Try again
            </button>
          </div>
        ) : (
          <div aria-busy={busy}>
            <section aria-labelledby="now-playing-heading" className="mb-8">
              <h2
                id="now-playing-heading"
                className="mb-4 text-balance text-xl font-bold"
              >
                Now Playing{" "}
                <span className="text-sm font-normal tabular-nums text-gray-400">
                  ({nowPlaying.length})
                </span>
              </h2>
              {nowPlaying.length ? (
                <ul className="space-y-3">
                  {nowPlaying.map((game, index) => gameRow(game, index, true))}
                </ul>
              ) : (
                <p className="text-pretty text-sm text-gray-400">
                  {type
                    ? "Nothing playing with these filters. Start a game from Up Next or choose another type."
                    : systemId
                      ? `Nothing playing on ${selectedSystem?.name || "this system"} right now. Start a game from Up Next when you’re ready.`
                      : "Nothing playing right now. Start a game from Up Next when you’re ready."}
                </p>
              )}
            </section>
            <section aria-labelledby="up-next-heading">
              <h2
                id="up-next-heading"
                className="mb-2 text-balance text-xl font-bold"
              >
                Up Next{" "}
                <span className="text-sm font-normal tabular-nums text-gray-400">
                  ({upNext.length})
                </span>
              </h2>
              <p className="mb-4 text-pretty text-sm text-gray-400">
                Move games up or down to choose what comes next. New games join
                the end.{" "}
                {(systemId || type) &&
                  "Moves also update your overall backlog order."}
              </p>
              {upNext.length ? (
                <ol className="space-y-3">
                  {upNext.map((game, index) => gameRow(game, index, false))}
                </ol>
              ) : (
                <div className="rounded-xl border border-gray-800 bg-[#0f172a] p-6">
                  <p className="text-pretty text-sm text-gray-300">
                    {type
                      ? "Nothing next with these filters. Choose another type or add a game to your backlog."
                      : systemId
                        ? `Nothing next on ${selectedSystem?.name || "this system"}. Add a game to your backlog and link it to this system to plan your next adventure.`
                        : "Your Up Next list is clear. Add a game to plan your next adventure."}
                  </p>
                </div>
              )}
            </section>
            <p role="status" className="mt-4 text-pretty text-sm text-cyan-300">
              {busy ? "Saving..." : message}
            </p>
            <Link
              href="/games"
              className="mt-6 inline-block cursor-pointer text-sm text-cyan-400 hover:text-cyan-300"
            >
              View all games, including completed and abandoned →
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
