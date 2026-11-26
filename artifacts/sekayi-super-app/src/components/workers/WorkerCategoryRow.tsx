import { useMemo } from 'react';
import { Hammer, Leaf, Wrench, Sparkles, Brush, CarFront, Blocks, PlugZap } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { workerCategories } from '../../api/workers';

const icons: LucideIcon[] = [PlugZap, Wrench, Blocks, Hammer, Brush, CarFront, Leaf, Sparkles];

export function WorkerCategoryRow({ selected, onSelect }: { selected: string; onSelect: (category: string) => void }) {
  const entries = useMemo(() => workerCategories.map((category, index) => ({ category, Icon: icons[index] })), []);
  return <div className="service-chips" role="group" aria-label="Filter by service category" data-testid="worker-category-row">{entries.map(({ category, Icon }, index) => <button type="button" key={category} className={selected === category ? 'active' : ''} aria-pressed={selected === category} data-testid={`worker-category-${index + 1}`} onClick={() => onSelect(category)}><span className="service-chip-icon"><Icon size={18} aria-hidden="true"/></span><span className="service-chip-label">{category}</span></button>)}</div>;
}
