import SearchSelect from '../components/SearchSelect';
import { sourceName, type LeadSource } from './types';

export function SourceBadge({ source }: { source: LeadSource | null }) {
  return <span className="sal-source" data-source={source ?? 'UNKNOWN'}>來源：{sourceName[source!] ?? '未標註'}</span>;
}
export function SourceField({ source, disabled = false }: { source: LeadSource | null; disabled?: boolean }) {
  return <label>名單來源
    <SearchSelect name="source" defaultValue={source ?? ''} disabled={disabled}>
      {!source && <option value="">未標註（請選擇來源）</option>}
      {Object.entries(sourceName).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </SearchSelect>
  </label>;
}
