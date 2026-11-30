import crypto from 'crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import {
  getLivePasscodeEpoch,
  getVerifiedAdminSession,
  timingSafeCompare,
} from './admin-auth';
import { getSupabaseServerKey } from './supabase-server';

export const STAFF_SESSION_COOKIE = 'filtr_staff_session';
const STAFF_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export interface StaffSessionPayload {
  role: 'STAFF' | 'ADMIN';
  operatorName: string;
  passcodeEpoch: number;
  issuedAt: number;
  expiresAt: number;
}

function getStaffSessionSecret(): string {
  const explicit =
    process.env.STAFF_SESSION_SECRET?.trim() ||
    process.env.ADMIN_SESSION_SECRET?.trim();
  if (explicit) return explicit;
  const fallbackSeed = getSupabaseServerKey() || 'filtr-local-dev-secret';
  return crypto
    .createHmac('sha256', 'filtr-staff-session-derivation-v1')
    .update(fallbackSeed)
    .digest('hex');
}

export function signStaffSessionToken(payload: StaffSessionPayload): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getStaffSessionSecret())
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

export function parseAndVerifyStaffToken(
  token: string | undefined
): StaffSessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getStaffSessionSecret())
    .update(body)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8')
    ) as StaffSessionPayload;
    if (
      (parsed.role !== 'STAFF' && parsed.role !== 'ADMIN') ||
      !parsed.expiresAt ||
      Date.now() > parsed.expiresAt
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function getVerifiedStaffSession(): Promise<StaffSessionPayload | null> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(STAFF_SESSION_COOKIE)?.value;
  const parsed = parseAndVerifyStaffToken(raw);
  if (parsed) {
    const liveEpoch = await getLivePasscodeEpoch();
    if ((parsed.passcodeEpoch ?? 1) >= liveEpoch) {
      return parsed;
    }
  }

  // An active Admin session is also authorized for staff kitchen workflows.
  const adminSession = await getVerifiedAdminSession();
  if (adminSession) {
    return {
      role: 'ADMIN',
      operatorName: adminSession.operatorName,
      passcodeEpoch: adminSession.passcodeEpoch,
      issuedAt: adminSession.issuedAt,
      expiresAt: adminSession.expiresAt,
    };
  }
  return null;
}

export async function requireStaffOrAdmin(): Promise<
  | { ok: true; session: StaffSessionPayload }
  | { ok: false; response: NextResponse }
> {
  const session = await getVerifiedStaffSession();
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Staff authentication required' },
        { status: 401 }
      ),
    };
  }
  return { ok: true, session };
}

export function buildStaffSessionCookieOptions(maxAgeSeconds?: number) {
  return {
    name: STAFF_SESSION_COOKIE,
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: maxAgeSeconds ?? Math.floor(STAFF_SESSION_TTL_MS / 1000),
  };
}

export function createStaffSessionPayload(
  operatorName: string,
  passcodeEpoch: number,
  role: 'STAFF' | 'ADMIN' = 'STAFF'
): StaffSessionPayload {
  const now = Date.now();
  return {
    role,
    operatorName: operatorName.trim() || (role === 'ADMIN' ? 'Admin' : 'Kitchen Staff'),
    passcodeEpoch,
    issuedAt: now,
    expiresAt: now + STAFF_SESSION_TTL_MS,
  };
}

export { timingSafeCompare };
