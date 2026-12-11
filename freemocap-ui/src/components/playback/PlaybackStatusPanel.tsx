export default function PlaybackStatusPanel({title, detail, recording, failed}: {
    title: string; detail: string; recording: string; failed: boolean;
}): React.ReactElement {
    return <div role={failed ? 'alert' : 'status'} className="playback-status-panel">
        <section className="playback-status-surface">
            <div className="playback-status-head">
                <div className={`playback-status-badge${failed ? ' is-failed' : ''}`}>
                    <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                        <rect x="3" y="4" width="18" height="13" rx="3"/><path d="M8 21h8M12 17v4"/>
                        {failed ? <path d="M12 7v4m0 2v1"/> : <path d="M10 8v5m4-5v5"/>}
                    </svg>
                </div>
                <span className="playback-status-kicker">RECORDING PLAYBACK</span>
            </div>
            <h2 className="playback-status-title">{title}</h2>
            <p className="playback-status-detail">{detail}</p>
            <div className="playback-status-recording">{recording || 'Selected recording'}</div>
        </section>
    </div>;
}
