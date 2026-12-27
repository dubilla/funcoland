import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { setGameSystems } from '@/lib/services/systemService';

export async function PUT(request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  try {
    const { userGameIds, systemIds } = await request.json();
    return NextResponse.json({ userGames: await setGameSystems(session.user.id, userGameIds, systemIds) });
  } catch (error) {
    return NextResponse.json({ error: error.status ? error.message : 'Failed to set game systems' }, { status: error.status || 500 });
  }
}
