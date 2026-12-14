import {type ReactNode, useContext, useId} from 'react';
import {BlenderToggle, ExportsToggle, ProcessingInputsLocked, StageToggle} from './processing-run-controls';
import type {ProcessingSection} from './processing-sections';

/**
 * One section of the list view: its switch (its own when it brings one), number, title and state chips, then its
 * settings. The list owns the fold-out, so a click in the outline can fold a section out.
 */
export default function StageSection<Id extends string>({section, playback, expanded, onExpandedChange, children}: {
    section: ProcessingSection<Id>; playback: boolean; expanded: boolean; onExpandedChange: (expanded: boolean) => void; children: ReactNode;
}) {
    const bodyId = useId();
    const locked = useContext(ProcessingInputsLocked);
    return <section className="settings-section mp-section" aria-label={section.title}>
        <div className="settings-section-header mp-section-header">
            {section.toggle !== undefined ? section.toggle : playback && section.stage && <StageToggle stage={section.stage} title={section.title}/>}
            <button type="button" className="mp-section-title" aria-expanded={expanded} aria-controls={bodyId}
                disabled={section.content === null} onClick={() => onExpandedChange(!expanded)}>
                {section.content !== null && <span className="settings-section-chevron"/>}
                {section.number !== null && <span className="mp-outline-number">{section.number}</span>}
                <h2 className="settings-section-title">{section.title}</h2>
            </button>
            {section.summary && <span className="settings-section-summary">{section.summary}</span>}
            {section.id === 'blender' && <BlenderToggle/>}
            {section.id === 'exports' && <ExportsToggle/>}
        </div>
        {section.content !== null && <fieldset id={bodyId} className={`settings-section-body${locked ? ' is-disabled' : ''}`} hidden={!expanded} disabled={locked} inert={locked}>
            {(expanded || !section.folded) && children}
        </fieldset>}
    </section>;
}
