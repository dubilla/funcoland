import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { renameSystem, removeSystem } from '@/lib/services/systemService';

export async function PATCH(request, { params }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  try {
    const { name } = await request.json();
    return NextResponse.json({ system: await renameSystem(session.user.id, params.id, name) });
  } catch (error) {
    return NextResponse.json({ error: error.code === 'P2002' ? 'A system with this name already exists' : error.status ? error.message : 'Failed to rename system' }, { status: error.code === 'P2002' ? 409 : error.status || 500 });
  }
}

export async function DELETE(request, { params }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  try {
    await removeSystem(session.user.id, params.id);
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: error.status ? error.message : 'Failed to remove system' }, { status: error.status || 500 });
  }
}
