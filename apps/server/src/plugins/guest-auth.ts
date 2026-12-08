import { createHash, randomBytes } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { eq } from 'drizzle-orm';
import type { Database } from '../db/client.ts';
import { users } from '../db/schema.ts';
import { AppError } from '../errors.ts';

const COOKIE = 'vaani_guest';
const COOKIE_MAX_AGE_S = 180 * 24 * 60 * 60;

declare module 'fastify' {
  interface FastifyRequest {
    userId: string;
  }
}

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/**
 * Guests are identified by a random 256-bit cookie. There is nothing to sign or guess, and since only
 * its hash is stored, a leaked database does not let anyone in.
 */
export async function authenticate(db: Database, request: FastifyRequest): Promise<string | null> {
  const token = request.cookies[COOKIE];
  if (!token) return null;
  const user = await db.query.users.findFirst({ where: eq(users.authId, hashToken(token)), columns: { id: true } });
  return user?.id ?? null;
}

export const requireGuest = (db: Database) => async (request: FastifyRequest) => {
  const userId = await authenticate(db, request);
  if (!userId) throw new AppError(401, 'unauthorized', 'Your guest session has expired. Reload the page.');
  request.userId = userId;
};

export async function createGuest(db: Database, reply: FastifyReply) {
  const token = randomBytes(32).toString('base64url');
  const [user] = await db.insert(users).values({ authId: hashToken(token) }).returning({ id: users.id });
  reply.setCookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: 'auto',
    path: '/',
    maxAge: COOKIE_MAX_AGE_S,
  });
  return user!.id;
}

/**
 * The app is served from one origin, so a state-changing or WebSocket request that names another one
 * is cross-site. Cookies are sent with WebSocket handshakes and CORS does not apply to them, which
 * makes this check the only thing between another website and a visitor's recordings.
 */
export async function rejectCrossOrigin(request: FastifyRequest) {
  const isUpgrade = request.headers.upgrade !== undefined;
  if (!isUpgrade && (request.method === 'GET' || request.method === 'HEAD')) return;
  const { origin, host } = request.headers;
  if (origin && URL.canParse(origin) && new URL(origin).host === host) return;
  throw new AppError(403, 'cross_origin', 'Requests from other sites are not allowed.');
}
