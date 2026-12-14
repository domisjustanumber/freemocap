import {useState} from 'react';
import ButtonSm from '@/components/ui-components/ButtonSm';
import {BlenderHandOffModal} from './BlenderHandOffModal';

/** In the snap and the Flatpak, this takes the place of the Blender settings (ADR-VM15). */
export function BlenderHandOffSection({recordingFolderPath}: {recordingFolderPath: string | null | undefined}) {
    const [open, setOpen] = useState(false);
    return <div className="flex flex-col gap-1">
        <p className="text sm text-gray text-wrap">
            This install of FreeMoCap cannot start Blender. Export to Blender saves the add-on file in the
            recording folder and shows how to import the recording in your Blender.
        </p>
        <ButtonSm text="Export to Blender" buttonType="secondary" onClick={() => setOpen(true)} disabled={!recordingFolderPath}/>
        <BlenderHandOffModal open={open} onClose={() => setOpen(false)} recordingFolderPath={recordingFolderPath}/>
    </div>;
}
