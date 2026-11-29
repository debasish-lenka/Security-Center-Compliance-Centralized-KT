import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { api, workApi } from '@/lib/api';
import { toast } from '@/hooks/use-toast';
import { formatDateTimeIST } from '@/lib/utils';

// Pictures from the work log that wait for a lead's review (the leads of each project; admins see all)
interface Pending { id: string; projectId: string; project: string; person: string; tool: string | null; createdAt: string; reason: string | null; previewUrl: string }
const errText = (e: any) => e?.response?.data?.error?.message ?? 'Try again';

function ReviewRow({ p }: { p: Pending }) {
  const qc = useQueryClient();
  const [note, setNote] = useState('');
  const m = useMutation({
    mutationFn: (status: 'APPROVED' | 'NEEDS_MORE') => workApi.review(p.projectId, p.id, { status, note: note.trim() || null }),
    onSuccess: (_d, status) => {
      toast({ title: status === 'APPROVED' ? 'Picture approved' : 'Sent back: needs more' });
      qc.invalidateQueries({ queryKey: ['work-reviews-pending'] });
    },
    onError: (e) => toast({ title: 'Could not save the review', description: errText(e), variant: 'destructive' }),
  });
  return (
    <div className="grid gap-3 rounded-md border border-dbi-border p-3 md:grid-cols-[220px_1fr]">
      <a href={p.previewUrl} target="_blank" rel="noreferrer"><img src={p.previewUrl} alt="Screenshot to review" className="max-h-40 w-full rounded border border-dbi-border object-contain" /></a>
      <div className="space-y-2 text-sm">
        <p className="font-medium">{p.project} · {p.person}</p>
        <p className="text-xs text-dbi-textSecondary">{p.tool ? `Tool: ${p.tool} · ` : ''}{formatDateTimeIST(p.createdAt)}{p.reason ? ` · ${p.reason.toLowerCase()}` : ''}</p>
        <Textarea rows={2} aria-label="Review note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What is on this picture, or what is missing (at least 5 characters for Needs more)" />
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={m.isPending} onClick={() => m.mutate('APPROVED')}>Approve</Button>
          <Button size="sm" variant="outline" disabled={m.isPending || note.trim().length < 5} onClick={() => m.mutate('NEEDS_MORE')}>Needs more</Button>
        </div>
      </div>
    </div>
  );
}

export function WorkReviews() {
  const q = useQuery({ queryKey: ['work-reviews-pending'], queryFn: async () => (await api.get('/v1/work/reviews/pending')).data.data as Pending[], refetchInterval: 60_000 });
  if (q.isLoading) return <Loader2 className="mx-auto mt-10 h-6 w-6 animate-spin" />;
  const rows = q.data ?? [];
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Pictures to review</h1>
        <p className="text-sm text-dbi-textSecondary">Screenshots from the work log of your projects that nobody has reviewed yet. Approve them, or say what is missing. You never see your own pictures here.</p>
      </div>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Waiting for a review ({rows.length})</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {rows.length === 0 && <p className="text-sm text-dbi-textSecondary">Nothing is waiting. Well done.</p>}
          {rows.map((p) => <ReviewRow key={p.id} p={p} />)}
        </CardContent>
      </Card>
    </div>
  );
}
