import SettingsSummaryChip from '@/components/common/settings-layout/settings-summary-chip';

/** The label of a pipeline, a model or a plugin that comes from an experimental source. */
export const ExperimentalMark = () => <><span className="icon icon-size-20 warning-icon" aria-hidden="true"/><SettingsSummaryChip tone="caution">Experimental</SettingsSummaryChip></>;
export const ExperimentalNote = () => <p className="settings-note text-warning">Experimental: for tests, not for recordings that matter.</p>;
