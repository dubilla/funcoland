import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import {
  isValidTransition,
  getValidTransitions,
} from "@/lib/services/gameService";
import prisma from "@/lib/db";
import { GAME_STATUSES, normalizeStatus } from "@/lib/utils/gameStatus";
import { writeBacklog } from "@/lib/services/backlogService";
import { authOptions } from "@/lib/auth";
import { validateSystemOwnership } from "@/lib/services/systemService";

// Get a single user game
export async function GET(request, { params }) {
  // Check if user is authenticated
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  try {
    const { id } = params;

    // Find the user game with its related game data
    const userGame = await prisma.userGame.findUnique({
      where: { id },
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
    });

    if (!userGame) {
      return NextResponse.json({ error: "Game not found" }, { status: 404 });
    }

    // Verify this game belongs to the current user
    if (userGame.userId !== session.user.id) {
      return NextResponse.json({ error: "Not authorized" }, { status: 403 });
    }

    return NextResponse.json({ userGame });
  } catch (error) {
    console.error("Error fetching game:", error);
    return NextResponse.json(
      { error: "Failed to fetch game" },
      { status: 500 }
    );
  }
}

// Update a user's game
export async function PATCH(request, { params }) {
  // Check if user is authenticated
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  try {
    const { id } = params;
    const {
      progressPercent,
      status,
      customMainTime,
      customCompletionTime,
      queueId,
      systemIds,
      playingOnId,
    } = await request.json();

    if (status !== undefined && !GAME_STATUSES.includes(status)) {
      return NextResponse.json(
        { error: "Invalid game status" },
        { status: 400 }
      );
    }

    // Verify this game belongs to the current user
    const userGame = await prisma.userGame.findUnique({
      where: { id },
      select: {
        userId: true,
        status: true,
        startedAt: true,
        completedAt: true,
      },
    });

    if (!userGame) {
      return NextResponse.json({ error: "Game not found" }, { status: 404 });
    }

    if (userGame.userId !== session.user.id) {
      return NextResponse.json({ error: "Not authorized" }, { status: 403 });
    }

    // If status is changing, validate the transition
    if (status && status !== normalizeStatus(userGame.status)) {
      if (!isValidTransition(userGame.status, status)) {
        const allowed = getValidTransitions(userGame.status);
        return NextResponse.json(
          {
            error: `Invalid transition from ${userGame.status} to ${status}`,
            allowedTransitions: allowed,
          },
          { status: 400 }
        );
      }
    }

    // Build update data for non-status changes
    const updateData = {};
    if (playingOnId !== undefined) updateData.playingOnId = playingOnId;
    if (status && status !== userGame.status) {
      updateData.status = status;
      if (status === "CURRENTLY_PLAYING" && !userGame.startedAt)
        updateData.startedAt = new Date();
      if (status === "COMPLETED" && !userGame.completedAt)
        updateData.completedAt = new Date();
    }
    if (systemIds !== undefined) {
      await validateSystemOwnership(session.user.id, systemIds);
      updateData.systems = {
        deleteMany: {},
        create: systemIds.map(systemId => ({ systemId })),
      };
    }

    if (progressPercent !== undefined) {
      updateData.progressPercent = Math.max(0, Math.min(100, progressPercent));
    }

    if (customMainTime !== undefined) {
      updateData.customMainTime =
        customMainTime === null ? null : Math.max(0, customMainTime);
    }

    if (customCompletionTime !== undefined) {
      updateData.customCompletionTime =
        customCompletionTime === null
          ? null
          : Math.max(0, customCompletionTime);
    }

    // Handle queueId assignment
    if (queueId !== undefined) {
      if (queueId === null) {
        updateData.queueId = null;
        updateData.queuePosition = null;
      } else {
        // Verify queue belongs to user
        const queue = await prisma.gameQueue.findUnique({
          where: { id: queueId },
          select: { userId: true, _count: { select: { games: true } } },
        });
        if (!queue || queue.userId !== session.user.id) {
          return NextResponse.json(
            { error: "Queue not found" },
            { status: 404 }
          );
        }
        updateData.queueId = queueId;
        updateData.queuePosition = queue._count.games + 1;
      }
    }

    // Update if there's anything to update
    if (Object.keys(updateData).length > 0) {
      if (
        updateData.status ||
        systemIds !== undefined ||
        playingOnId !== undefined
      ) {
        await writeBacklog(prisma, session.user.id, {
          type: "update",
          id,
          expectedStatus: userGame.status,
          data: updateData,
        });
      } else {
        await prisma.userGame.update({ where: { id }, data: updateData });
      }
    }

    // Get the full user game with related data for the response
    const fullUserGame = await prisma.userGame.findUnique({
      where: { id },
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
    });

    return NextResponse.json({ userGame: fullUserGame });
  } catch (error) {
    console.error("Error updating game:", error);
    return NextResponse.json(
      { error: error.status ? error.message : "Failed to update game" },
      { status: error.status || 500 }
    );
  }
}

// Remove a game from user's collection
export async function DELETE(request, { params }) {
  // Check if user is authenticated
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  try {
    const { id } = params;

    // Verify this game belongs to the current user
    const userGame = await prisma.userGame.findUnique({
      where: { id },
      select: { userId: true },
    });

    if (!userGame) {
      return NextResponse.json({ error: "Game not found" }, { status: 404 });
    }

    if (userGame.userId !== session.user.id) {
      return NextResponse.json({ error: "Not authorized" }, { status: 403 });
    }

    // Delete the user game
    await prisma.userGame.delete({
      where: { id },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error removing game from collection:", error);
    return NextResponse.json(
      { error: "Failed to remove game from collection" },
      { status: 500 }
    );
  }
}
