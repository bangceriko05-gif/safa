import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { formatCleaningPoints, type CleaningCriterionSnapshot } from '@/utils/cleaningPoints';

export default function CleaningCriteriaDetails({ items, cleaner, renderActions }: { items: readonly (CleaningCriterionSnapshot & { cleaner_name?: string; reviewer_name?: string; rejected_count?: number })[]; cleaner: string | null; renderActions?: (id: string) => ReactNode }) {
  return <div className="space-y-2">
    {items.map(item => <div key={item.id} className="border border-border rounded-lg p-3 text-sm">
      <div className="flex items-start gap-2"><Check className="h-4 w-4 shrink-0 mt-0.5 text-success" /><p className="font-medium break-words">{item.name}</p></div>
      <p className="text-xs text-muted-foreground mt-1 break-words">Dibersihkan oleh: {item.cleaner_name || cleaner || 'Petugas'}</p>
      <p className="text-xs text-primary mt-1 break-words">Point {item.cleaner_name || cleaner || 'petugas'}: {formatCleaningPoints(item.points)}</p>
      {item.reviewer_name && <p className="text-xs text-muted-foreground mt-1">Diperiksa oleh: {item.reviewer_name} · Ditolak {item.rejected_count || 0}x</p>}
      {renderActions?.(item.id)}
    </div>)}
  </div>;
}