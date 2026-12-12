import { Check } from 'lucide-react';
import { formatCleaningPoints, type CleaningCriterionSnapshot } from '@/utils/cleaningPoints';

export default function CleaningCriteriaDetails({ items, cleaner }: { items: readonly CleaningCriterionSnapshot[]; cleaner: string | null }) {
  return <div className="space-y-2">
    {items.map(item => <div key={item.id} className="border border-border rounded-lg p-3 text-sm">
      <div className="flex items-start gap-2"><Check className="h-4 w-4 shrink-0 mt-0.5 text-success" /><p className="font-medium break-words">{item.name}</p></div>
      <p className="text-xs text-muted-foreground mt-1 break-words">Dibersihkan oleh: {cleaner || 'Petugas'}</p>
      <p className="text-xs text-primary mt-1 break-words">Point {cleaner || 'petugas'}: {formatCleaningPoints(item.points)}</p>
    </div>)}
  </div>;
}