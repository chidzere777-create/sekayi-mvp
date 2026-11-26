import { MapPin, Search, SlidersHorizontal } from 'lucide-react';

type WorkerSearchFiltersProps = {
  search: string;
  location: string;
  onSearchChange: (value: string) => void;
  onLocationChange: (value: string) => void;
  onReset: () => void;
};

export function WorkerSearchFilters({ search, location, onSearchChange, onLocationChange, onReset }: WorkerSearchFiltersProps) {
  return <div className="worker-filters" role="search" aria-label="Filter service providers"><label className="field-search"><Search size={17}/><input data-testid="input-worker-search" value={search} onChange={event => onSearchChange(event.target.value)} placeholder="Search a service or skill" aria-label="Search providers"/></label><label className="select-wrap"><MapPin size={16}/><select data-testid="select-worker-location" value={location} onChange={event => onLocationChange(event.target.value)} aria-label="Filter location"><option>All Harare</option><option>Harare</option><option>Chitungwiza</option><option>Glen Norah</option><option>Borrowdale</option></select></label><button type="button" data-testid="button-worker-filter-reset" className="filter-reset" onClick={onReset}><SlidersHorizontal size={15}/>Reset</button></div>;
}
