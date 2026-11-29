import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { acceptShot } from './work-sessions.js';
import { checkExtToken } from '../services/work-ext-token.js';

// What the browser extension sends. No login: the work token (one session, 12 hours) is the credential.
const bad = (reply: any, code: number, c: string, message: string) => reply.code(code).send({ success: false, error: { code: c, message } });

export async function workExtRoutes(app: FastifyInstance) {
  // A picture of the tool tab, through the same rules as the web app: kept only if the tool is on it, else quarantined
  app.post('/work-ext/:sessionId/shot', {
    bodyLimit: 2 * 1024 * 1024,
    schema: { body: z.object({ image: z.string().min(100).max(1_300_000), reason: z.enum(['CHANGE', 'MANUAL', 'HEARTBEAT', 'NOTE', 'STOP']).default('CHANGE') }) },
  }, async (request, reply) => {
    const { sessionId } = request.params as { sessionId: string };
    const tok = checkExtToken(request.headers['x-work-token'], sessionId);
    if (!tok) return bad(reply, 401, 'TOKEN', 'The work token is missing, wrong or expired. Start the work again from the project.');
    const s = await app.prisma.workSession.findFirst({ where: { id: sessionId, userId: tok.uid, projectId: tok.pid } });
    if (!s) return bad(reply, 404, 'NOT_FOUND', 'Work session not found');
    if (s.endedAt) return bad(reply, 409, 'ENDED', 'This work session has ended');
    const { image, reason } = request.body as { image: string; reason: string };
    const buf = Buffer.from(image.replace(/^data:image\/jpeg;base64,/, ''), 'base64');
    return acceptShot(app, s, s.projectId, buf, reason, reply);
  });

  // Something that happened in the tool tab (it was left, it was closed, sharing started or stopped)
  app.post('/work-ext/:sessionId/event', { schema: { body: z.object({ text: z.string().trim().min(1).max(200) }) } }, async (request, reply) => {
    const { sessionId } = request.params as { sessionId: string };
    const tok = checkExtToken(request.headers['x-work-token'], sessionId);
    if (!tok) return bad(reply, 401, 'TOKEN', 'The work token is missing, wrong or expired.');
    const s = await app.prisma.workSession.findFirst({ where: { id: sessionId, userId: tok.uid, projectId: tok.pid } });
    if (!s) return bad(reply, 404, 'NOT_FOUND', 'Work session not found');
    if (s.endedAt) return bad(reply, 409, 'ENDED', 'This work session has ended');
    await app.prisma.workEntry.create({ data: { sessionId: s.id, kind: 'EVENT', text: (request.body as { text: string }).text } });
    await app.prisma.workSession.update({ where: { id: s.id }, data: { lastSeenAt: new Date() } });
    return reply.code(201).send({ success: true, data: { ok: true } });
  });
}
