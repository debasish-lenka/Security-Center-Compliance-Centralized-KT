// One-off check (not committed): private vault, sharing with a time, copy audit, project folders, search, emergency access.
import { createHmac } from 'crypto';
import { createRequire } from 'module';
import { API_URL, ADMIN_EMAIL, ADMIN_PASSWORD, API_PKG, DB_URL } from './config.mjs';
const { PrismaClient } = createRequire(API_PKG)('@prisma/client');
const db = new PrismaClient({ datasources: { db: { url: DB_URL } } });
const API = API_URL;
const call = async (m, p, b, t) => {
  const r = await fetch(API + p, { method: m, headers: { ...(b ? { 'content-type': 'application/json' } : {}), ...(t ? { authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const A32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const b32 = (s) => { let bits = 0, v = 0; const o = []; for (const c of s) { v = (v << 5) | A32.indexOf(c); bits += 5; if (bits >= 8) { o.push((v >>> (bits - 8)) & 255); bits -= 8; } } return Buffer.from(o); };
const totp = (secret) => { const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000))); const h = createHmac('sha1', b32(secret)).update(m).digest(); const o = h[h.length - 1] & 15; return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, '0'); };
const login = async (email, pw) => {
  const l = await call('POST', '/auth/login', { email, password: pw });
  if (l.body.data?.token) return { ...l.body.data, secret: null };
  const t = l.body.data.mfaToken; const sec = (await call('POST', '/auth/mfa/setup', { mfaToken: t })).body.data.secret;
  return { ...(await call('POST', '/auth/mfa/confirm', { mfaToken: t, code: totp(sec) })).body.data, secret: sec };
};
const res = []; const ok = (n, c, x = '') => { res.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'}  ${n} ${x}`); };

const sa = await login(ADMIN_EMAIL, ADMIN_PASSWORD);
const PW = 'Vault-Sm-Pass-2026';
const stamp = Date.now();
const mk = async (k, role = 'USER') => (await call('POST', '/users', { email: `${k}-${stamp}@test.local`, fullName: `Person ${k}`, role, authType: 'PASSWORD', password: PW }, sa.token)).body.data;
const A = await mk('owner'), B = await mk('recipient'), C = await mk('outsider'), M = await mk('member'), ADM = await mk('admin', 'ADMIN');
const LA = await login(A.email, PW), LB = await login(B.email, PW), LC = await login(C.email, PW), LM = await login(M.email, PW), LADM = await login(ADM.email, PW);

// ---- private vault
const pf = (await call('GET', '/vault/private', null, LA.token)).body.data;
ok('the owner has a private vault', !!pf?.id);
const sec = await call('POST', `/vault/folders/${pf.id}/secrets`, { name: 'my bank login', type: 'LOGIN', username: 'me', value: 'PRIV-VALUE-1', reason: '' }, LA.token);
ok('the owner saves a private secret', sec.status === 201, JSON.stringify(sec.body).slice(0, 100));
const sid = sec.body.data.id;
const list = (await call('GET', '/vault/folders', null, LC.token)).body.data;
ok('someone else does not even see the private vault in the list', !list.some((f) => f.id === pf.id));
ok('someone else cannot open its names', (await call('GET', `/vault/folders/${pf.id}/secrets`, null, LC.token)).status === 404);
const adminList = (await call('GET', '/vault/folders', null, LADM.token)).body.data;
ok('an admin does not see the private vault either', !adminList.some((f) => f.id === pf.id));
ok('a stranger cannot reveal it', (await call('POST', `/vault/secrets/${sid}/reveal`, { password: PW }, LC.token)).status === 403);
ok('an admin cannot reveal it', (await call('POST', `/vault/secrets/${sid}/reveal`, { password: PW }, LADM.token)).status === 403);
ok('a super admin cannot reveal it while the owner is active', (await call('POST', `/vault/secrets/${sid}/reveal`, { code: totp(sa.secret) }, sa.token)).status === 403);

// ---- sharing with a time
const share = await call('POST', `/vault/secrets/${sid}/share`, { userId: B.id, hours: 1 }, LA.token);
ok('the owner shares it with a person for 1 hour', share.status === 200, JSON.stringify(share.body).slice(0, 100));
const shared = (await call('GET', '/vault/shared-with-me', null, LB.token)).body.data;
ok('the recipient sees it under shared with me', shared.some((x) => x.secretId === sid && x.owner === 'Person owner'));
const notes = (await call('GET', '/notifications?limit=50', null, LB.token)).body;
ok('the recipient gets a notification', JSON.stringify(notes).includes('shared a secret with you'));
const rv = await call('POST', `/vault/secrets/${sid}/reveal`, { password: PW }, LB.token);
ok('the recipient can open it', rv.status === 200 && rv.body.data?.value === 'PRIV-VALUE-1', JSON.stringify(rv.body).slice(0, 100));
ok('the recipient cannot change it', (await call('PATCH', `/vault/secrets/${sid}`, { name: 'x', reason: 'hacked' }, LB.token)).status === 403);
const cp = await call('POST', `/vault/secrets/${sid}/copied`, null, LB.token);
ok('a copy is written down', cp.status === 200);
const audit = await db.auditLog.findMany({ where: { resourceType: 'secret', resourceId: sid }, orderBy: { createdAt: 'asc' }, select: { action: true, actorId: true } });
ok('the audit has the view and the copy, with who', audit.some((a) => a.action === 'VIEW' && a.actorId === B.id) && audit.some((a) => a.action === 'COPY' && a.actorId === B.id), JSON.stringify(audit.map((a) => a.action)));
ok('the audit has the share, with who', audit.some((a) => a.action === 'SHARE' && a.actorId === A.id));
await db.secretShare.updateMany({ where: { secretId: sid, userId: B.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
ok('after the time, the share is over', (await call('POST', `/vault/secrets/${sid}/reveal`, { password: PW }, LB.token)).status === 403);
await call('POST', `/vault/secrets/${sid}/share`, { userId: B.id, hours: 1 }, LA.token);
await call('DELETE', `/vault/secrets/${sid}/share/${B.id}`, null, LA.token);
ok('the owner can take a share back at once', (await call('POST', `/vault/secrets/${sid}/reveal`, { password: PW }, LB.token)).status === 403);

// ---- shared vault: open to all members, found by search
const pid = (await call('POST', '/projects', { name: 'Firewall Project ' + stamp, ownerId: sa.user.id, priority: 'LOW', memberIds: [M.id] }, sa.token)).body.data.id;
const pfo = await call('GET', `/vault/project/${pid}`, null, LM.token);
ok('a member opens the project Secrets folder', pfo.status === 200 && pfo.body.data?.name?.startsWith('Firewall Project'), JSON.stringify(pfo.body).slice(0, 100));
const psec = await call('POST', `/vault/folders/${pfo.body.data.id}/secrets`, { name: 'fw admin', type: 'LOGIN', username: 'admin', value: 'SHARED-VALUE', reason: '' }, LM.token);
ok('a member adds a shared secret', psec.status === 201);
ok('the shared project Secrets open for anyone signed in', (await call('GET', `/vault/project/${pid}`, null, LC.token)).status === 200);
ok('anyone signed in can open a shared secret', (await call('POST', `/vault/secrets/${psec.body.data.id}/reveal`, { password: PW }, LC.token)).status === 200);
const found = (await call('GET', '/vault/projects?q=fire', null, LM.token)).body.data;
ok('search finds the project by 3 letters', found.some((p) => p.id === pid && p.folderId === pfo.body.data.id));
ok('search shows it to anyone signed in too', (await call('GET', '/vault/projects?q=fire', null, LC.token)).body.data.some((p) => p.id === pid));
ok('a member opens a shared secret (every member can)', (await call('POST', `/vault/secrets/${psec.body.data.id}/reveal`, { password: PW }, LM.token)).status === 200);

// ---- the owner leaves: emergency access for a super admin only
await db.profile.update({ where: { id: A.id }, data: { status: 'INACTIVE' } });
const em = await call('GET', '/vault/emergency', null, sa.token);
ok('a super admin sees the departed person private vault', em.status === 200 && em.body.data.some((f) => f.id === pf.id && f.ownerStatus === 'INACTIVE'), JSON.stringify(em.body).slice(0, 120));
ok('an admin does not', (await call('GET', '/vault/emergency', null, LADM.token)).status === 403);
const er = await call('POST', `/vault/secrets/${sid}/reveal`, { code: totp(sa.secret) }, sa.token);
ok('the super admin opens it in an emergency', er.status === 200 && er.body.data?.value === 'PRIV-VALUE-1', JSON.stringify(er.body).slice(0, 100));
const eaudit = await db.auditLog.findMany({ where: { resourceType: 'secret', resourceId: sid, action: 'EMERGENCY_VIEW' }, select: { actorId: true } });
ok('the emergency view is in the audit log, with who', eaudit.some((a) => a.actorId === sa.user.id));
const own = await db.notification.count({ where: { type: 'SECRET_EMERGENCY', userId: sa.user.id } });
ok('the person who did it is not told about their own view', own === 0, String(own));

console.log(`${res.filter(Boolean).length}/${res.length} passed`);
await db.$disconnect();
process.exit(res.every(Boolean) ? 0 : 1);
