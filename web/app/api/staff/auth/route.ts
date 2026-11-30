import { NextRequest, NextResponse } from 'next/server';
import {
  buildStaffSessionCookieOptions,
  createStaffSessionPayload,
  getVerifiedStaffSession,
  signStaffSessionToken,
  timingSafeCompare,
} from '@/lib/staff-auth';
import { fetchAccessPolicyConfig } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';

export async function GET() {
  const session = await getVerifiedStaffSession();
  if (!session) {
    return NextResponse.json({ authenticated: false }, { status: 200 });
  }
  return NextResponse.json({
    authenticated: true,
    role: session.role,
    operatorName: session.operatorName,
    expiresAt: session.expiresAt,
  });
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const passcode = String(body?.passcode ?? body?.pin ?? '').trim();
    const operatorName = String(
      body?.staffName ?? body?.operatorName ?? ''
    ).trim();

    if (!passcode) {
      return NextResponse.json(
        { error: 'Passcode is required' },
        { status: 400 }
      );
    }

    const policy = await fetchAccessPolicyConfig();
    const matchesStaff =
      Boolean(policy.staff_passcode) &&
      timingSafeCompare(passcode, policy.staff_passcode);
    const matchesAdmin =
      Boolean(policy.admin_passcode) &&
      timingSafeCompare(passcode, policy.admin_passcode);

    if (!matchesStaff && !matchesAdmin) {
      return NextResponse.json(
        { error: 'Incorrect staff PIN' },
        { status: 401 }
      );
    }

    const role: 'STAFF' | 'ADMIN' = matchesAdmin ? 'ADMIN' : 'STAFF';
    const payload = createStaffSessionPayload(
      operatorName || (role === 'ADMIN' ? 'Manager' : 'Kitchen Staff'),
      policy.passcode_epoch,
      role
    );
    const token = signStaffSessionToken(payload);

    const response = NextResponse.json({
      authenticated: true,
      role: payload.role,
      operatorName: payload.operatorName,
      expiresAt: payload.expiresAt,
    });
    response.cookies.set({
      ...buildStaffSessionCookieOptions(),
      value: token,
    });
    return response;
  } catch {
    return NextResponse.json(
      { error: 'Authentication failed' },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  const response = NextResponse.json({ authenticated: false });
  response.cookies.set({
    ...buildStaffSessionCookieOptions(0),
    value: '',
  });
  return response;
}
