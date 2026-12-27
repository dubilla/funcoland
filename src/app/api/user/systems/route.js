import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getUserSystems, createSystem, reorderSystems } from '@/lib/services/systemService';

function errorResponse(error) {
  return NextResponse.json({ error: error.code === 'P2002' ? 'A system with this name already exists' : error.status ? error.message : 'Failed to save systems' }, { status: error.code === 'P2002' ? 409 : error.status || 500 });
}

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  try {
    return NextResponse.json({ systems: await getUserSystems(session.user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  try {
    const { name } = await request.json();
    return NextResponse.json({ system: await createSystem(session.user.id, name) }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  try {
    const { systemIds } = await request.json();
    return NextResponse.json({ systems: await reorderSystems(session.user.id, systemIds) });
  } catch (error) {
    return errorResponse(error);
  }
}
