import React, {useEffect, useState} from "react";
import Callout from "@/components/ui-components/Callout";
import {useElectronIPC} from "@/services";

/** In the snap, the camera permission starts off until the user turns it on (ADR-22S3).
 * With the permission off the app sees no camera, so tell the user how to turn it on. */
export const SnapCameraNotice: React.FC = () => {
    const {isElectron, api} = useElectronIPC();
    const [connected, setConnected] = useState<boolean | null>(null);

    useEffect(() => {
        if (!isElectron || !api) return;
        let live = true;
        api.app.snapCameraConnected.query()
            .then(answer => { if (live) setConnected(answer); })
            .catch(() => { if (live) setConnected(null); });
        return () => { live = false; };
    }, [isElectron, api]);

    if (connected !== false) return null;
    return (
        <Callout tone="warning" title="FreeMoCap cannot see your cameras" className="mt-1">
            <p className="text sm text-wrap">
                Turn on the camera permission for FreeMoCap in your software app, or run this command in a terminal:
            </p>
            <p className="text sm text-wrap"><code>sudo snap connect freemocap:camera</code></p>
            <p className="text sm text-wrap">Then restart FreeMoCap.</p>
        </Callout>
    );
};
