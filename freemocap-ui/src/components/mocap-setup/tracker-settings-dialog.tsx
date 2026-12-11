import {useEffect, useRef, type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import Modal from '@/components/ui-components/Modal';
import ButtonSm from '@/components/ui-components/ButtonSm';
import '@/styles/mocap-settings.css';
import './mocap-processing.css';
import './tracker-settings-dialog.css';

/** `footer` replaces the "Done" button. */
export default function TrackerSettingsDialog({title, onClose, children, footer}: {title: string; onClose: () => void; children: ReactNode; footer?: ReactNode}) {
    const dialog = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const previous = document.activeElement as HTMLElement | null;
        dialog.current?.focus();
        return () => previous?.focus();
    }, []);
    // The dialog's events bubble through this wrapper in the React tree: Escape closes this dialog only, Tab stays
    // inside it, and a press inside it does not reach the listeners of the window behind it.
    return createPortal(<div className="dialog-events" onMouseDown={event => event.stopPropagation()}
        onKeyDown={event => {
            if (event.key === 'Escape') {event.stopPropagation(); onClose();}
            if (event.key === 'Tab') {
                const nodes = Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), summary, [role=button][tabindex="0"]') ?? [])
                    .filter(element => element.getClientRects().length > 0);
                if (!nodes?.length) return;
                const first = nodes[0], last = nodes[nodes.length - 1];
                if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) {event.preventDefault(); last.focus();}
                else if (!event.shiftKey && document.activeElement === last) {event.preventDefault(); first.focus();}
            }
        }}>
        <Modal open title={title} onClose={onClose} size="xl" windowControls closeOnEscape={false} panelRef={dialog}
            className="tracker-settings-modal" bodyClassName="tracker-settings-body settings-layout"
            footer={footer ?? <ButtonSm text="Done" className="primary accent" textColor="text-white" onClick={onClose}/>}>
            {children}
        </Modal>
    </div>, document.body);
}
