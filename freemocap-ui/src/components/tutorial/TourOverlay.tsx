import React from 'react';
import {useTranslation} from 'react-i18next';
import ButtonSm from '@/components/ui-components/ButtonSm';
import ButtonCard from '@/components/ui-components/ButtonCard';
import Modal from '@/components/ui-components/Modal';
import {useTutorial} from './TutorialContext';

// Centered modal for 'branch' and 'info' steps, in the shared Modal shell. A click on
// the backdrop or the close button skips the tour; Escape does not (as before).
// A single choice renders as one primary button (intro/finish); 2+ choices render
// as ButtonCards, matching the welcome screen's direction picker.
export const TourOverlay: React.FC = () => {
    const {t} = useTranslation();
    const {currentStep, choose, skip} = useTutorial();

    if (!currentStep || (currentStep.kind !== 'branch' && currentStep.kind !== 'info')) return null;

    const choices = currentStep.choices ?? [];
    const isSingle = choices.length === 1;

    return (
        <Modal
            open
            onClose={skip}
            title={t(currentStep.titleKey)}
            size="sm"
            closeOnEscape={false}
            className="tour-modal"
        >
            <div className="flex flex-col gap-3">
                <p className="tour-text text md text-gray">
                    {t(currentStep.textKey)}
                </p>

                {isSingle ? (
                    <ButtonSm
                        text={t(choices[0].labelKey)}
                        textColor="text-white"
                        className="primary accent full-width justify-center"
                        onClick={() => choose(choices[0].id)}
                    />
                ) : (
                    <div className="flex gap-2 mt-2">
                        {choices.map((c) => (
                            <ButtonCard
                                key={c.id}
                                text={t(c.labelKey)}
                                iconClass={`${c.iconClass ?? ''} icon-size-42`}
                                onClick={() => choose(c.id)}
                            />
                        ))}
                    </div>
                )}
            </div>
        </Modal>
    );
};

