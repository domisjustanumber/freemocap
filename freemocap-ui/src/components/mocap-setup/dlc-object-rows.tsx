// What a pipeline of a DeepLabCut project can do beyond 2D: 3D points, and the position and rotation of a rigid object.
import {useState} from 'react';
import ButtonSm from '@/components/ui-components/ButtonSm';
import SettingRow from '@/components/common/settings-layout/setting-row';
import SettingToggleSwitch from '@/components/common/settings-layout/setting-toggle-switch';
import {useRealtimePipelineSync} from '@/hooks/useRealtimePipelineSync';
import {useElectronIPC} from '@/services';
import {useAppDispatch, useAppSelector} from '@/store/hooks';
import {mocapDlcSettingsChanged} from '@/store/slices/mocap';

const TRIANGULATION_INFO = {
    title: 'Reconstruct 3D from calibrated cameras',
    text: 'It needs at least two calibrated cameras that see the subject. Leave it off for 2D tracking.',
};
const GEOMETRY_INFO = {
    title: 'Rigid object geometry',
    text: <>
        <p>For an object that does not bend: a JSON file with the position of each point on the object. FreeMoCap then finds the position and rotation of the object.</p>
        <p>The names of the points must be the same as in the pipeline. Without a file, you get the points only.</p>
    </>,
};

export default function DlcObjectRows({context}: {context: 'realtime' | 'posthoc'}) {
    const {api} = useElectronIPC();
    const dispatch = useAppDispatch();
    const saved = useAppSelector(state => state.mocap.config);
    const {pipelineConfig, cameraNodeConfig, aggregatorConfig, applyOrUpdatePipelineConfig, error} = useRealtimePipelineSync();
    const live = context === 'realtime';
    const triangulate = live ? aggregatorConfig.triangulation_enabled : saved.dlcTriangulationEnabled ?? false;
    const geometry = (live ? cameraNodeConfig.dlc_geometry_path : saved.dlcGeometryPath) ?? null;
    const [typed, setTyped] = useState(geometry ?? '');

    const setTriangulate = (enabled: boolean) => live
        ? applyOrUpdatePipelineConfig({...pipelineConfig, aggregator_config: {...aggregatorConfig, triangulation_enabled: enabled}})
        : dispatch(mocapDlcSettingsChanged({dlcTriangulationEnabled: enabled}));
    const setGeometry = (path: string | null) => live
        ? applyOrUpdatePipelineConfig({...pipelineConfig, camera_node_config: {...cameraNodeConfig, dlc_geometry_path: path}})
        : dispatch(mocapDlcSettingsChanged({dlcGeometryPath: path}));
    const choose = async () => {
        const path = await api!.fileSystem.selectFile.mutate({
            title: 'Choose object geometry', defaultPath: geometry ?? undefined, filters: [{name: 'Object geometry', extensions: ['json']}]});
        if (path) setGeometry(path);
    };

    return <>
        <SettingRow label="Reconstruct 3D from calibrated cameras" info={TRIANGULATION_INFO}
            control={<SettingToggleSwitch label="Reconstruct 3D from calibrated cameras" isToggled={triangulate} onToggle={setTriangulate}/>}/>
        <SettingRow label="Rigid object geometry" info={GEOMETRY_INFO} inactive={!triangulate} control={<>
            {api ? <button type="button" className="setting-path-button" title={geometry ?? undefined} onClick={() => void choose()}>
                {geometry ? geometry.split(/[\\/]/).pop() : 'Choose geometry…'}</button>
                : <input className="setting-text-input" type="text" aria-label="Path of the object geometry on the server" placeholder="Path on the server (.json)"
                    value={typed} onChange={event => setTyped(event.target.value)} onBlur={() => setGeometry(typed.trim() || null)}/>}
            {api && geometry && <ButtonSm text="Remove" className="setting-action-button" onClick={() => setGeometry(null)}/>}
        </>}/>
        {live && error && <p className="settings-note settings-note-error" role="alert">{error}</p>}
    </>;
}
