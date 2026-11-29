import type { FastifyInstance } from 'fastify';
import { getStorageService } from '../services/storage.js';

// The pictures waiting for a review, for the project leads (and admins, for every project).
// A person never sees their own pictures here, because they cannot review them.
export async function workReviewRoutes(app: FastifyInstance) {
  const storage = getStorageService();

  app.get('/work/reviews/pending', { preHandler: [app.authenticate] }, async (request, reply) => {
    const me = request.userId!;
    const admin = ['SUPER_ADMIN', 'ADMIN'].includes(request.user!.role);
    let projectIds: string[] | null = null;
    if (!admin) {
      const leads = await app.prisma.projectMember.findMany({ where: { userId: me, role: { in: ['OWNER', 'LEAD'] } }, select: { projectId: true } });
      projectIds = leads.map((l) => l.projectId);
      if (projectIds.length === 0) return reply.send({ success: true, data: [] });
    }
    const rows = await app.prisma.workEntry.findMany({
      where: {
        kind: 'SHOT',
        reviewStatus: null,
        storageKey: { not: null },
        session: { userId: { not: me }, ...(projectIds ? { projectId: { in: projectIds } } : {}) },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { session: { select: { projectId: true, userId: true, linkLabel: true, project: { select: { name: true } } } } },
    });
    const people = new Map((await app.prisma.profile.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.session.userId))] } },
      select: { id: true, fullName: true },
    })).map((p) => [p.id, p.fullName]));
    const items = [];
    for (const r of rows) {
      if (!r.storageKey || !(await storage.exists(r.storageKey))) continue; // deleted after the retention period
      items.push({
        id: r.id,
        projectId: r.session.projectId,
        project: r.session.project.name,
        person: people.get(r.session.userId) ?? '',
        tool: r.session.linkLabel,
        createdAt: r.createdAt,
        reason: r.reason,
        previewUrl: await storage.getPreviewUrl(r.storageKey, 600),
      });
    }
    return reply.send({ success: true, data: items });
  });
}
