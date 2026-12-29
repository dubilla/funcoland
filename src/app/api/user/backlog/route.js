import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/db";
import { orderBacklog, writeBacklog } from "@/lib/services/backlogService";

async function readBacklog(userId) {
  const games = await prisma.userGame.findMany({
    where: { userId },
    include: {
      game: true,
      tags: true,
      playingOn: true,
      systems: { include: { system: true } },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  return {
    nowPlaying: games.filter(game => game.status === "CURRENTLY_PLAYING"),
    upNext: orderBacklog(games),
    types: [
      ...new Set(games.flatMap(game => (game.tags || []).map(tag => tag.tag))),
    ].sort(),
  };
}

function errorResponse(error) {
  return NextResponse.json(
    {
      error: error.status
        ? error.message
        : "Could not load or save your backlog. Please try again.",
    },
    { status: error.status || 500 }
  );
}

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session)
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  try {
    return NextResponse.json(await readBacklog(session.user.id));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request) {
  const session = await getServerSession(authOptions);
  if (!session)
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  try {
    let body;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }
    const { id, anchorId, placement } = body || {};
    await writeBacklog(prisma, session.user.id, {
      type: "reorder",
      id,
      anchorId,
      placement,
    });
    return NextResponse.json(await readBacklog(session.user.id));
  } catch (error) {
    return errorResponse(error);
  }
}
