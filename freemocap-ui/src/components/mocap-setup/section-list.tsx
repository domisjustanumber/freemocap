// The list view of a processing window, shared by the Mocap processing window and the real-time processing settings:
// every section with its fold-out. The caller draws the outline with `active` and `pick`.
import {useRef, useState} from 'react';
import StageSection from './stage-section';
import type {ProcessingSection} from './processing-sections';

/** The last section whose top is at or above the top of the list: the section that the reader is in. */
export function sectionAtTop<Id extends string>(tops: readonly (readonly [Id, number])[], listTop: number): Id {
    // 1 px for the rounding of a scroll position.
    return tops.filter(([, top]) => top <= listTop + 1).at(-1)?.[0] ?? tops[0][0];
}

export function useSectionList<Id extends string>(sections: ProcessingSection<Id>[], playback: boolean) {
    const [active, setActive] = useState<Id>(sections[0].id);
    const [folded, setFolded] = useState(() => new Set(sections.filter(section => section.folded).map(section => section.id)));
    const listRef = useRef<HTMLDivElement>(null);
    const panels = useRef<Partial<Record<Id, HTMLDivElement>>>({});
    const setFold = (id: Id, fold: boolean) => setFolded(current => {
        const next = new Set(current);
        if (fold) next.add(id); else next.delete(id);
        return next;
    });
    const follow = () => {
        const tops = sections.flatMap(({id}) => panels.current[id] ? [[id, panels.current[id].getBoundingClientRect().top] as const] : []);
        if (listRef.current && tops.length) setActive(sectionAtTop(tops, listRef.current.getBoundingClientRect().top));
    };
    /** A click in the outline: the section folds out and scrolls to the top of the list. */
    const pick = (id: Id): void => {
        setActive(id);
        setFold(id, false);
        panels.current[id]?.scrollIntoView({behavior: 'smooth', block: 'start'});
    };
    const view = <div ref={listRef} className="mp-list settings-layout" onScroll={follow}>
        {sections.map(section => <div key={section.id} ref={element => {
            if (element) panels.current[section.id] = element;
            else delete panels.current[section.id];
        }}><StageSection section={section} playback={playback} expanded={!folded.has(section.id)}
            onExpandedChange={expanded => setFold(section.id, !expanded)}>{section.content}</StageSection></div>)}
    </div>;
    return {active, pick, view};
}
