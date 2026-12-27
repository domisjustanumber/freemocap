import Checkbox from '@/components/ui-components/Checkbox';
import SegmentedControl from '@/components/ui-components/SegmentedControl';
import type {ReactNode} from 'react';
import {licenseGroups, licenseMode, SOURCES, withLicenseMode, type Filters, type Row} from './library-view';

const MODES = [{value: 'all', label: 'All'}, {value: 'open', label: 'Only open licenses'}, {value: 'non-commercial', label: 'Only non-commercial licenses'}];
const toggled = (items: string[], item: string) => items.includes(item) ? items.filter(other => other !== item) : [...items, item];

function FilterLine({name, children}: {name: string; children: ReactNode}) {
    return <div className="flex flex-wrap items-center" role="group" aria-label={name}>
        <h3 className="settings-group-heading downloads-filter-name">{name}</h3>
        {children}
    </div>;
}

/** The source and the license first; each single license is under Advanced. */
export default function DownloadsFilters({rows, filters, onChange, advanced = false}: {
    rows: Row[]; filters: Filters; onChange: (filters: Filters) => void; advanced?: boolean;
}) {
    const sources = Object.keys(SOURCES).filter(source => rows.some(row => row.source === source));
    return <div className="downloads-filters settings-layout">
        <FilterLine name="Source">{sources.map(source =>
            <Checkbox key={source} label={`${SOURCES[source]} (${rows.filter(row => row.source === source).length})`} checked={!filters.sources.includes(source)}
                onChange={() => onChange({...filters, sources: toggled(filters.sources, source)})}/>)}</FilterLine>
        {rows[0]?.kind === 'provider' ? <p className="settings-note">Execution providers have license pages of their makers, which the license filter cannot sort. Open one to see its pages.</p> : <>
            <FilterLine name="License">
                <SegmentedControl size="sm" className="segmented-control-sm" options={MODES} value={licenseMode(rows, filters)}
                    onChange={mode => onChange(withLicenseMode(rows, filters, mode))}/>
            </FilterLine>
            <details className="settings-disclosure" open={advanced || undefined}>
                <summary>Advanced</summary>
                {licenseGroups(rows, filters).map(group => <FilterLine key={group.name} name={group.name}>{group.licenses.map(({tag, label, count}) =>
                    <Checkbox key={tag} label={`${label} (${count})`} checked={!filters.licenses.includes(tag)}
                        onChange={() => onChange({...filters, onlyNonCommercial: false, licenses: toggled(filters.licenses, tag)})}/>)}</FilterLine>)}
                <FilterLine name="Training data">
                    <Checkbox label="Count its licenses" checked={filters.countTraining} onChange={() => onChange({...filters, countTraining: !filters.countTraining})}/>
                </FilterLine>
            </details>
        </>}
    </div>;
}
