import {PipelineProgress, PipelinePhase, PHASE_LABELS} from '@/store/slices/pipelines';

function formatTimeAgo(timestamp: number): string {
    const seconds = Math.floor((Date.now() - timestamp) / 1000);
    if (seconds < 60) return `${seconds}s ago`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    return `${hours}h ago`;
}

interface PipelineProgressBarProps {
    pipeline: PipelineProgress;
}

export default function PipelineProgressBar({pipeline}: PipelineProgressBarProps) {
    const phaseLabel = PHASE_LABELS[pipeline.phase] ?? pipeline.phase;
    const isFailed = pipeline.phase === PipelinePhase.FAILED;
    const isComplete = pipeline.phase === PipelinePhase.COMPLETE;
    const isTerminal = isComplete || isFailed;

    const progressTone = isFailed ? 'danger' : isComplete ? 'success' : 'info';

    return (
        <div className={`pipeline-progress-pad pipeline-progress-row${isTerminal ? ' terminal' : ''}`}>
            <div className="flex flex-row justify-content-space-between items-center pipeline-group-card__label-row">
                <p className="text sm text-white flex-1 mr-1 m-0 truncate pipeline-progress-title">
                    {pipeline.pipelineType} — {pipeline.pipelineId}
                </p>
                <p className="text sm text-gray m-0 flex-shrink-0">
                    {isTerminal && pipeline.completedAt
                        ? `${phaseLabel} ${formatTimeAgo(pipeline.completedAt)}`
                        : pipeline.progress === null ? phaseLabel : `${phaseLabel} ${pipeline.progress}%`
                    }
                </p>
            </div>
            <div className="update-progress-track">
                <div className={`update-progress-fill progress-fill-${progressTone}`} style={{width: `${pipeline.progress ?? 0}%`}}/>
            </div>
            {pipeline.detail && (
                <p className="text sm text-gray block m-0 truncate pipeline-progress-detail">
                    {pipeline.detail}
                </p>
            )}
        </div>
    );
}

