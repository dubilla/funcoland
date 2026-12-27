import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
// eslint-disable-next-line no-unused-vars
import {
  addGameToUserCollection,
  updateGameProgress,
} from "@/lib/services/gameService";
import prisma from "@/lib/db";
import { ACTIVE_STATUSES, GAME_STATUSES } from "@/lib/utils/gameStatus";

// Add a game to user's collection
export async function POST(request) {
  // Check if user is authenticated
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  try {
    const { gameId, queueId, status, systemIds, playingOnId } =
      await request.json();

    if (!gameId) {
      return NextResponse.json(
        { error: "Game ID is required" },
        { status: 400 }
      );
    }

    const userId = session.user.id;
    const userGame = await addGameToUserCollection(userId, gameId, {
      queueId,
      status,
      systemIds,
      playingOnId,
    });

    return NextResponse.json({ userGame });
  } catch (error) {
    console.error("Error adding game to collection:", error);
    return NextResponse.json(
      {
        error: error.status
          ? error.message
          : "Failed to add game to collection",
        ...(error.status === 409 && { userGameId: error.userGameId }),
      },
      { status: error.status || 500 }
    );
  }
}

// Get user's games
export async function GET(request) {
  // Check if user is authenticated
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status");
    const userId = session.user.id;

    const where = { userId };
    if (status) {
      if (!GAME_STATUSES.includes(status)) {
        return NextResponse.json(
          { error: "Invalid game status" },
          { status: 400 }
        );
      }
      where.status = status === "BACKLOG" ? { notIn: ACTIVE_STATUSES } : status;
    }
    if (searchParams.get("system") === "none") where.systems = { none: {} };

    const userGames = await prisma.userGame.findMany({
      where,
      include: {
        game: true,
        playingOn: true,
        systems: { include: { system: true } },
        queue: {
          select: {
            id: true,
            name: true,
          },
        },
        tags: {
          select: {
            tag: true,
          },
        },
      },
      orderBy: {
        updatedAt: "desc",
      },
    });

    return NextResponse.json({ userGames });
  } catch (error) {
    console.error("Error getting user games:", error);
    return NextResponse.json(
      { error: "Failed to get user games" },
      { status: 500 }
    );
  }
}
