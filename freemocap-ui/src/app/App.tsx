import React from 'react';
import {Provider} from 'react-redux';
import {CamerasHostProvider} from '@skellycam/cameras';
import {store} from '@/store';
import {camerasHost} from '@/store/cameras-host';
import {ServerContextProvider} from "@/services/server/ServerContextProvider";
import {AppContent} from "@/app/AppContent";
import PipelineMetricsWindowPage from "@/components/pipeline-metrics/PipelineMetricsWindowPage";
import {PIPELINE_METRICS_HASH} from "@/services/electron-ipc/open-pipeline-metrics-window";


function App() {
    // The pipeline metrics window loads this page at its own hash and holds its own transport client.
    if (window.location.hash.startsWith(PIPELINE_METRICS_HASH)) return <PipelineMetricsWindowPage/>;
    return (
        <Provider store={store}>
            <CamerasHostProvider host={camerasHost}>
                <ServerContextProvider>
                    <AppContent/>
                </ServerContextProvider>
            </CamerasHostProvider>
        </Provider>
    );
}

export default App;
