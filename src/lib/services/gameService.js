// Game service for interacting with games across different APIs and our database
import {
  GAME_STATUSES,
  normalizeStatus,
  STATE_TRANSITIONS,
} from "../utils/gameStatus";
export { STATE_TRANSITIONS } from "../utils/gameStatus";
import * as igdbApi from "../api/igdb";
import * as hltbApi from "../api/hltb";
import prisma from "../db";
import { writeBacklog } from "./backlogService";
import { validateSystemOwnership, systemError } from "./systemService";

export function isValidTransition(fromStatus, toStatus) {
  return (
    GAME_STATUSES.includes(toStatus) &&
    getValidTransitions(fromStatus).includes(toStatus)
  );
}

export function getValidTransitions(fromStatus) {
  return STATE_TRANSITIONS[normalizeStatus(fromStatus)];
}

/**
 * Search for games in our database only
 * @param {string} query - Search query
 * @returns {Promise<Array>} - List of games from our database
 */
export async function searchGamesDbOnly(query) {
  return prisma.game.findMany({
    where: {
      title: {
        contains: query,
        mode: "insensitive",
      },
    },
    take: 10,
  });
}

/**
 * Search for games across different sources
 * @param {string} query - Search query
 * @returns {Promise<Array>} - List of games from our database and external APIs
 */
export async function searchGames(query) {
  console.log("[gameService] searchGames called with query:", query);

  // First check if we have these games in our database
  const dbGames = await searchGamesDbOnly(query);

  console.log("[gameService] Database results:", dbGames.length);

  // If we have enough results, just return them
  if (dbGames.length >= 10) {
    console.log("[gameService] Returning DB results only (10+ found)");
    return dbGames;
  }

  // Otherwise, search external API
  console.log("[gameService] Calling IGDB API...");
  const igdbResults = await igdbApi.searchGames(query);
  console.log("[gameService] IGDB raw results:", igdbResults.length);

  // Map the results to our model
  const externalGames = igdbResults.map(igdbApi.mapIgdbGameToModel);
  console.log("[gameService] Mapped external games:", externalGames.length);

  const finalResults = [...dbGames, ...externalGames].slice(0, 20);
  console.log("[gameService] Final results:", finalResults.length);
  return finalResults; // Return at most 20 games
}

/**
 * Add a game to our database with data from external APIs
 * @param {string} igdbId - IGDB game ID
 * @returns {Promise<Object>} - The created game
 */
export async function addGameFromIgdb(igdbId) {
  // Check if game already exists
  const existingGame = await prisma.game.findFirst({
    where: {
      apiId: String(igdbId),
      apiSource: "IGDB",
    },
  });

  if (existingGame) {
    return existingGame;
  }

  try {
    // Get data from IGDB API
    const igdbGame = await igdbApi.getGameDetails(igdbId);
    const gameData = igdbApi.mapIgdbGameToModel(igdbGame);

    // Get HowLongToBeat data
    const hltbData = await hltbApi.getGameCompletionTimes(gameData.title);

    // Combine the data
    const fullGameData = {
      ...gameData,
      ...hltbData,
    };

    // Save to database
    return prisma.game.create({
      data: fullGameData,
    });
  } catch (error) {
    console.error("Error adding game from IGDB:", error);
    throw new Error(`Failed to add game: ${error.message}`);
  }
}

/**
 * Add a game to a user's collection
 * @param {string} userId - User ID
 * @param {string} gameId - Game ID
 * @param {Object} options - Additional options
 * @returns {Promise<Object>} - The created user game
 */
export async function addGameToUserCollection(userId, gameId, options = {}) {
  const { status = "BACKLOG", systemIds, playingOnId, tags } = options;
  if (
    tags !== undefined &&
    (!Array.isArray(tags) ||
      tags.some(tag => typeof tag !== "string" || !tag.trim()))
  ) {
    throw systemError("Types must be a list of non-empty strings");
  }
  const normalizedTags = [
    ...new Set((tags || []).map(tag => tag.toLowerCase().trim())),
  ];
  if (!GAME_STATUSES.includes(status)) throw systemError("Invalid game status");
  if (systemIds !== undefined) await validateSystemOwnership(userId, systemIds);

  // Check if user already has this game
  const existingUserGame = await prisma.userGame.findUnique({
    where: {
      userId_gameId: {
        userId,
        gameId,
      },
    },
  });

  if (existingUserGame) {
    throw Object.assign(systemError("Game is already in your library", 409), {
      userGameId: existingUserGame.id,
    });
  }

  // Create new user game
  try {
    return await writeBacklog(prisma, userId, {
      type: "create",
      data: {
        userId,
        gameId,
        status,
        ...(playingOnId !== undefined && { playingOnId }),
        ...(normalizedTags.length > 0 && {
          tags: { create: normalizedTags.map(tag => ({ tag })) },
        }),
        ...(systemIds !== undefined && {
          systems: { create: systemIds.map(systemId => ({ systemId })) },
        }),
      },
      include: {
        playingOn: true,
        systems: { include: { system: true } },
        tags: true,
      },
    });
  } catch (error) {
    if (error.code === "P2002") {
      const existing = await prisma.userGame.findUnique({
        where: { userId_gameId: { userId, gameId } },
      });
      if (existing) {
        throw Object.assign(
          systemError("Game is already in your library", 409),
          { userGameId: existing.id }
        );
      }
    }
    throw error;
  }
}

/**
 * Update a user's game progress
 * @param {string} userGameId - UserGame ID
 * @param {number} progressPercent - Progress percentage (0-100)
 * @param {string} status - Game status
 * @returns {Promise<Object>} - The updated user game
 */
export async function updateGameProgress(
  userGameId,
  progressPercent,
  status,
  userId
) {
  let data = {};

  if (progressPercent !== undefined) {
    data.progressPercent = Math.max(0, Math.min(100, progressPercent));
  }

  if (status) {
    data.status = status;

    // Set started/completed dates based on status
    if (status === "CURRENTLY_PLAYING" && !data.startedAt) {
      data.startedAt = new Date();
    } else if (status === "COMPLETED" && !data.completedAt) {
      data.completedAt = new Date();
    }
  }

  return writeBacklog(prisma, userId, { type: "update", id: userGameId, data });
}

/**
 * Transition a user's game to a new state with validation
 * @param {string} userGameId - UserGame ID
 * @param {string} newStatus - Target status
 * @returns {Promise<Object>} - The updated user game or error
 */
export async function transitionUserGameState(userGameId, newStatus, userId) {
  const userGame = await prisma.userGame.findUnique({
    where: { id: userGameId, userId },
    select: { userId: true, status: true, startedAt: true, completedAt: true },
  });

  if (!userId || !userGame || userGame.userId !== userId) {
    throw new Error("Game not found");
  }

  const currentStatus = userGame.status;

  if (!isValidTransition(currentStatus, newStatus)) {
    const allowed = getValidTransitions(currentStatus);
    throw new Error(
      `Invalid transition from ${currentStatus} to ${newStatus}. Allowed: ${allowed.join(", ")}`
    );
  }

  const data = { status: newStatus };

  if (newStatus === "CURRENTLY_PLAYING" && !userGame.startedAt) {
    data.startedAt = new Date();
  } else if (newStatus === "COMPLETED" && !userGame.completedAt) {
    data.completedAt = new Date();
  }

  return writeBacklog(prisma, userId, {
    type: "update",
    id: userGameId,
    expectedStatus: currentStatus,
    data,
    include: {
      game: true,
    },
  });
}

/**
 * Add a tag to a user's game
 * @param {string} userGameId - UserGame ID
 * @param {string} tag - Tag to add (case-insensitive, stored lowercase)
 * @returns {Promise<Object>} - The created tag
 */
export async function addTagToUserGame(userGameId, tag) {
  const normalizedTag = tag.toLowerCase().trim();

  if (!normalizedTag) {
    throw new Error("Tag cannot be empty");
  }

  return prisma.userGameTag.create({
    data: {
      userGameId,
      tag: normalizedTag,
    },
  });
}

/**
 * Remove a tag from a user's game
 * @param {string} userGameId - UserGame ID
 * @param {string} tag - Tag to remove
 * @returns {Promise<Object>} - The deleted tag
 */
export async function removeTagFromUserGame(userGameId, tag) {
  const normalizedTag = tag.toLowerCase().trim();

  return prisma.userGameTag.delete({
    where: {
      userGameId_tag: {
        userGameId,
        tag: normalizedTag,
      },
    },
  });
}

/**
 * Get all tags for a user's game
 * @param {string} userGameId - UserGame ID
 * @returns {Promise<Array<string>>} - List of tags
 */
export async function getTagsForUserGame(userGameId) {
  const tags = await prisma.userGameTag.findMany({
    where: { userGameId },
    select: { tag: true },
    orderBy: { tag: "asc" },
  });

  return tags.map(t => t.tag);
}

/**
 * Get all unique tags for a user across all their games
 * @param {string} userId - User ID
 * @returns {Promise<Array<string>>} - List of unique tags
 */
export async function getAllUserTags(userId) {
  const tags = await prisma.userGameTag.findMany({
    where: {
      userGame: {
        userId,
      },
    },
    distinct: ["tag"],
    select: { tag: true },
    orderBy: { tag: "asc" },
  });

  return tags.map(t => t.tag);
}

/**
 * Find user games matching all specified tags (AND logic)
 * @param {string} userId - User ID
 * @param {Array<string>} tags - Tags to match
 * @returns {Promise<Array>} - List of user games with all specified tags
 */
export async function findUserGamesByTags(userId, tags) {
  if (!tags || tags.length === 0) {
    return [];
  }

  const normalizedTags = tags.map(t => t.toLowerCase().trim());

  // Find userGames that have ALL the specified tags
  const userGames = await prisma.userGame.findMany({
    where: {
      userId,
      AND: normalizedTags.map(tag => ({
        tags: {
          some: {
            tag,
          },
        },
      })),
    },
    include: {
      game: true,
      tags: true,
    },
  });

  return userGames;
}
