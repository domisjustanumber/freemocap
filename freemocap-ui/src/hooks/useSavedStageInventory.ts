import {useEffect} from 'react';
import {useAppDispatch, useAppSelector} from '@/store/hooks';
import {recordingPathCleared, savedStagesRequested} from '@/store/slices/processing-stages';
import {selectRecordingHeld} from '@/store/slices/pipelines';

/**
 * Load the recording's saved stages whenever its owner mounts or the recording changes, and again when a run that holds
 * the recording ends, so a new run shows without a reopen. While a run holds it, the server refuses the read.
 * Only the newest request updates the store, so overlapping requests cannot overwrite a newer answer.
 */
export function useSavedStageInventory(path: string | null): void {
    const dispatch = useAppDispatch();
    const held = useAppSelector(selectRecordingHeld(path));
    useEffect(() => {
        if (!path) dispatch(recordingPathCleared());
        else if (!held) void dispatch(savedStagesRequested(path));
    }, [dispatch, path, held]);
}
