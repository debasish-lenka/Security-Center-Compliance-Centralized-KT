import { createHmac, timingSafeEqual } from 'crypto';
import { env } from '../utils/env.js';

// A token for the browser extension. It works for ONE work session, for its owner, for 12 hours, and nothing else.
// The web app issues it (POST .../extension-token); the extension sends it in the x-work-token header.
const HOURS = 12;
const sign = (body: string) => createHmac('sha256', env.SESSION_SECRET).update('work-ext:' + body).digest('base64url');

export function issueExtToken(sessionId: string, projectId: string, userId: string): { token: string; expiresAt: string } {
  const exp = Date.now() + HOURS * 3600_000;
  const body = Buffer.from(JSON.stringify({ sid: sessionId, pid: projectId, uid: userId, exp })).toString('base64url');
  return { token: `${body}.${sign(body)}`, expiresAt: new Date(exp).toISOString() };
}

// Returns who the token belongs to, when it is genuine, not expired, and for this session
export function checkExtToken(header: unknown, sessionId: string): { uid: string; pid: string } | null {
  if (typeof header !== 'string') return null;
  const [body, sig] = header.split('.');
  if (!body || !sig) return null;
  const expected = sign(body);
  if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  let p: { sid?: string; pid?: string; uid?: string; exp?: number };
  try { p = JSON.parse(Buffer.from(body, 'base64url').toString()); } catch { return null; }
  if (p.sid !== sessionId || typeof p.exp !== 'number' || p.exp <= Date.now() || !p.uid || !p.pid) return null;
  return { uid: p.uid, pid: p.pid };
}
