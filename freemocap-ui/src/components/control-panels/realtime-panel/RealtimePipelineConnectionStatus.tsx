import {useAppSelector} from "@/store/hooks";
import {
    selectIsPipelineConnected,
    selectIsPipelineLoading,
    selectPipelineError,
    selectPipelineId,
} from "@/store/slices/realtime";
import "../control-panels.css";

/**
 * Display-only status badge.
 *
 * Connection actions live exclusively in RealtimePipelineConnectionToggle.
 * This component never dispatches — it just reflects Redux state.
 * Previously it had its own click handler that duplicated Toggle's dispatch
 * calls, which created two independent power buttons fighting each other.
 */
export const RealtimePipelineConnectionStatus = () => {
    const isConnected = useAppSelector(selectIsPipelineConnected);
    const pipelineId = useAppSelector(selectPipelineId);
    const isLoading = useAppSelector(selectIsPipelineLoading);
    const error = useAppSelector(selectPipelineError);

    return (
        <div className={`pipeline-status-badge flex flex-col flex-end br-2 ${isConnected ? 'connected' : ''}`}>
            <div className="flex flex-row items-center gap-1">
                <div className={`pipeline-status-indicator mr-2 br-1 flex items-center justify-center p-1 ${isConnected ? 'connected' : ''}`}>
                    {isLoading ? (
                        <span className="icon loader-icon icon-size-20" />
                    ) : isConnected ? (
                        <span className="pipeline-status-mark connected">✓</span>
                    ) : (
                        <span className="pipeline-status-mark">✕</span>
                    )}
                </div>

                <p className="text md text-white">
                    Pipeline: {isConnected ? `connected (id: ${pipelineId})` : 'disconnected'}
                </p>

                {error && (
                    <p className="text sm text-error ml-2">
                        {error}
                    </p>
                )}
            </div>
        </div>
    );
};

export default RealtimePipelineConnectionStatus;
