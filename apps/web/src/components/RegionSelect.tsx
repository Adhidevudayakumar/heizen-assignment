import { REGIONS } from '../api';

/** Region filter. "" = all regions. The selected region is passed into every embedded chart. */
export function RegionSelect({ value, onChange }: { value: string; onChange: (region: string) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Region">
      <option value="">All regions</option>
      {REGIONS.map((r) => (
        <option key={r} value={r}>{r}</option>
      ))}
    </select>
  );
}
