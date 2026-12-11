import React from 'react';
import {ROTATION_DEGREE_LABELS, ROTATION_OPTIONS, RotationValue} from '@/store/slices/cameras/cameras-types';
import {useTranslation} from 'react-i18next';
import SegmentedControl from '@/components/ui-components/SegmentedControl';

interface CameraConfigRotationProps {
    rotation?: RotationValue;
    onChange: (rotation: RotationValue) => void;
}

export const CameraConfigRotation: React.FC<CameraConfigRotationProps> = ({
    rotation = -1,
    onChange
}) => {
    const {t} = useTranslation();

    return (
        <div title={t("selectCameraRotation")}>
            <div className="flex flex-row gap-1 flex-wrap" role="group" aria-label={t("cameraRotation")}>
                <SegmentedControl
                    options={ROTATION_OPTIONS.map((option: RotationValue) => ({
                        label: ROTATION_DEGREE_LABELS[option],
                        value: String(option),
                    }))}
                    value={String(rotation)}
                    onChange={(value) => onChange(Number(value) as RotationValue)}
                    size="sm"
                    className="segmented-control-sm"
                />
            </div>
        </div>
    );
};
