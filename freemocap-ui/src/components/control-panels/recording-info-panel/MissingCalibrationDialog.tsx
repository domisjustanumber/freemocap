import {useNavigate} from 'react-router-dom';
import ButtonSm from '@/components/ui-components/ButtonSm';
import Modal from '@/components/ui-components/Modal';
import {useAppDispatch, useAppSelector} from '@/store/hooks';
import {calibrationQuestionAnswered} from '@/store/slices/mocap/mocap-slice';
import {processMocapRecording} from '@/store/slices/mocap/mocap-thunks';
import {recordingLocationFromPath} from '@/services/recording/recording-location';

/**
 * The question after the server refused an automatic run, because 3D needs a calibration (ADR-YM2H). Nothing is
 * processed before the answer. It shows one recording at a time, and after the "Recording Complete!" dialog is closed.
 */
export function MissingCalibrationDialog({onSetUpCalibration}: {onSetUpCalibration: () => void}) {
    const dispatch = useAppDispatch();
    const navigate = useNavigate();
    const recordingPath = useAppSelector(state => state.mocap.calibrationQuestions[0]);
    const completionShown = useAppSelector(state => state.recording.completionData !== null);
    if (recordingPath === undefined || completionShown) return null;

    const answer = () => dispatch(calibrationQuestionAnswered());
    return <Modal open size="sm" title="This recording has no calibration" onClose={answer} footer={<>
        <ButtonSm text="Not now" buttonType="quaternary" onClick={answer}/>
        <ButtonSm text="Process 2D only" buttonType="secondary" onClick={() => {
            answer();
            void dispatch(processMocapRecording({recordingPath, startStage: 'observations', stopStage: 'observations', baseRunId: 0}));
        }}/>
        <ButtonSm text="Set up calibration" className="primary accent" textColor="text-white" onClick={() => {
            answer();
            onSetUpCalibration();
            navigate('/streaming', {state: {openCalibrationSetup: true}});
        }}/>
    </>}>
        <p className="text md text-gray">{recordingLocationFromPath(recordingPath).recordingId}</p>
        <p className="text md text-white">3D processing needs a calibration. You can process 2D only now, or calibrate first to get 3D as well.</p>
    </Modal>;
}
