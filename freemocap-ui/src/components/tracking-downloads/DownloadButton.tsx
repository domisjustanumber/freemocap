import ButtonSm from '@/components/ui-components/ButtonSm';
import IconButton from '@/components/ui-components/IconButton';
import SettingsSummaryChip from '@/components/common/settings-layout/settings-summary-chip';
import type {Progress} from '@/hooks/useTrackingLibrary';

/** One button for each state of a download: Download, its progress, then Remove. */
export default function DownloadButton({name, progress, action, lock, icons = false, disabled = false, onDownload, onChoose, onRemove, onCancel}: {
    /** What it downloads, for assistive technology. */
    name: string;
    progress: Progress | null; action: 'download' | 'choose' | 'remove' | null; lock: string; icons?: boolean; disabled?: boolean;
    onDownload: () => void; onChoose?: () => void; onRemove: () => void; onCancel: () => void;
}) {
    if (progress) return <div className="downloads-going" role="status" aria-label={`${name}: ${progress.text}`}>
        <div className="flex items-center gap-1">
            <span className="text sm num">{progress.text}</span>
            {progress.canCancel && <IconButton icon="close-icon" ariaLabel={`Cancel the download of ${name}`} onClick={onCancel}/>}
        </div>
        <div className="update-progress-track progress-track-sm"><div className="update-progress-fill progress-fill-sm" style={{width: `${progress.percent}%`}}/></div>
    </div>;
    if (action === 'download') return <ButtonSm text="Download" iconClass={icons ? 'download-icon' : ''} className="secondary" disabled={disabled} onClick={onDownload}/>;
    if (action === 'choose') return <ButtonSm text="Choose sizes" className="secondary" onClick={onChoose}/>;
    if (action === 'remove') return <ButtonSm text="Remove" className="secondary" disabled={disabled} onClick={onRemove}/>;
    return <SettingsSummaryChip tone="quiet" title={lock === 'Bundled' || lock === 'Built in' ? 'It came with FreeMoCap, so it can’t be removed' : undefined}>{lock}</SettingsSummaryChip>;
}
