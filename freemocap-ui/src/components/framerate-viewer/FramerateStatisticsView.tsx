// src/components/framerate-viewer/FramerateStatisticsView.tsx
import React, {useEffect, useRef, useState} from "react";
import {DetailedFramerate} from "@/services/server/server-helpers/framerate-store";
import {useTranslation} from "react-i18next";
import {useServer} from "@/services/server/ServerContextProvider";

const STATS_POLL_INTERVAL_MS = 1000;

type FramerateStatisticsViewProps = {
    compact?: boolean;
};

const formatNumber = (num: number | null, precision = 3): string => {
    return num !== null ? num.toFixed(precision) : "N/A";
};

type ProgressiveTooltipProps = {
    shortInfo: string;
    longInfo: string;
    children: React.ReactElement;
};

export const ProgressiveTooltip = ({
    shortInfo,
    longInfo,
    children,
}: ProgressiveTooltipProps) => {
    const [isExpanded, setIsExpanded] = useState(false);

    return (
        <span
            title={isExpanded ? longInfo : shortInfo}
            onClick={() => setIsExpanded(v => !v)}
            className="stats-help"
        >
            {children}
        </span>
    );
};

type HeaderCellWithTooltipProps = {
    label: string;
    shortInfo: string;
    longInfo: string;
    /** Extra classes, for example the column's colour (stats-col-*). */
    className?: string;
};

export const HeaderCellWithTooltip = ({
    label,
    shortInfo,
    longInfo,
    className = "",
}: HeaderCellWithTooltipProps) => {
    const [isExpanded, setIsExpanded] = useState(false);
    const {t} = useTranslation();

    return (
        <th
            title={isExpanded ? longInfo : shortInfo}
            className={`stats-th ${className}`}
            onClick={() => setIsExpanded(v => !v)}
        >
            {label}
        </th>
    );
};

const METRIC_KEYS = ["recent", "mean", "median", "stdDev", "max", "min"] as const;
type MetricKey = typeof METRIC_KEYS[number];
const ROW_KEYS = ["backend", "frontend"] as const;
type RowKey = typeof ROW_KEYS[number];
type RefKey = `${RowKey}-${MetricKey}-${"primary" | "secondary"}` | `${RowKey}-samples`;

function computeCellValues(
    currentData: DetailedFramerate | null,
    aggregateData: DetailedFramerate | null,
): Record<MetricKey, {primary: string; secondary: string}> & {samples: string} {
    const safeFps = (durationMs: number | null | undefined): number | null =>
        durationMs !== null && durationMs !== undefined && durationMs > 0 ? 1000 / durationMs : null;

    return {
        recent: {
            primary: formatNumber(currentData?.mean_frames_per_second ?? null) + " fps",
            secondary: formatNumber(currentData?.mean_frame_duration_ms ?? null) + " ms",
        },
        mean: {
            primary: formatNumber(safeFps(aggregateData?.frame_duration_mean)) + " fps",
            secondary: formatNumber(aggregateData?.frame_duration_mean ?? null) + " ms",
        },
        median: {
            primary: formatNumber(safeFps(aggregateData?.frame_duration_median)) + " fps",
            secondary: formatNumber(aggregateData?.frame_duration_median ?? null) + " ms",
        },
        stdDev: {
            primary: formatNumber(aggregateData?.frame_duration_stddev ?? null) + " ms",
            secondary: formatNumber(aggregateData ? aggregateData.frame_duration_coefficient_of_variation * 100 : null) + " CV%",
        },
        max: {
            primary: formatNumber(safeFps(aggregateData?.frame_duration_min)) + " fps",
            secondary: formatNumber(aggregateData?.frame_duration_min ?? null) + " ms",
        },
        min: {
            primary: formatNumber(safeFps(aggregateData?.frame_duration_max)) + " fps",
            secondary: formatNumber(aggregateData?.frame_duration_max ?? null) + " ms",
        },
        samples: String(aggregateData?.calculation_window_size || 0),
    };
}

// The column colours: the --metric-*-bg tokens, through framerate.css.
const COLUMN_CLASS: Record<MetricKey, string> = {
    recent: 'stats-col-recent',
    mean: 'stats-col-mean',
    median: 'stats-col-median',
    stdDev: 'stats-col-stddev',
    max: 'stats-col-max',
    min: 'stats-col-min',
};

export default function FramerateStatisticsView({
    compact = false,
}: FramerateStatisticsViewProps) {
    const {t} = useTranslation();
    const {getFramerateStore} = useServer();

    const spanRefs = useRef<Record<string, HTMLSpanElement | null>>({});
    const setSpanRef = (key: RefKey) => (el: HTMLSpanElement | null) => {
        spanRefs.current[key] = el;
    };

    useEffect(() => {
        const tick = () => {
            const snapshot = getFramerateStore().getSnapshot();
            const rows: [RowKey, DetailedFramerate | null, DetailedFramerate | null][] = [
                ["backend", snapshot.currentBackendFramerate, snapshot.aggregateBackendFramerate],
                ["frontend", snapshot.currentFrontendFramerate, snapshot.aggregateFrontendFramerate],
            ];

            for (const [rowKey, currentData, aggregateData] of rows) {
                const vals = computeCellValues(currentData, aggregateData);
                for (const metric of METRIC_KEYS) {
                    const pEl = spanRefs.current[`${rowKey}-${metric}-primary`];
                    if (pEl) pEl.textContent = vals[metric].primary;
                    const sEl = spanRefs.current[`${rowKey}-${metric}-secondary`];
                    if (sEl) sEl.textContent = vals[metric].secondary;
                }
                const samplesEl = spanRefs.current[`${rowKey}-samples`];
                if (samplesEl) samplesEl.textContent = `${vals.samples} ${t("samples")}`;
            }
        };
        tick();
        const id = setInterval(tick, STATS_POLL_INTERVAL_MS);
        return () => clearInterval(id);
    }, [getFramerateStore, t]);

    const tooltips = {
        source: {short: t("statsSourceShort"), long: t("statsSourceLong")},
        recent: {short: t("statsCurrentShort"), long: t("statsCurrentLong")},
        mean: {short: t("statsMeanShort"), long: t("statsMeanLong")},
        median: {short: t("statsMedianShort"), long: t("statsMedianLong")},
        stdDev: {short: t("statsStdDevShort"), long: t("statsStdDevLong")},
        max: {short: t("statsMaxShort"), long: t("statsMaxLong")},
        min: {short: t("statsMinShort"), long: t("statsMinLong")},
    };

    const renderMetricCell = (rowKey: RowKey, metric: MetricKey) => (
        <td key={metric} className={`mono ${COLUMN_CLASS[metric]}`}>
            <div>
                <span ref={setSpanRef(`${rowKey}-${metric}-primary`)}>--</span>
            </div>
            <div>
                <span ref={setSpanRef(`${rowKey}-${metric}-secondary`)}>--</span>
            </div>
        </td>
    );

    // The source colours: --chart-backend and --chart-frontend, through framerate.css.
    const renderRow = (rowKey: RowKey, sourceLabel: string, shortTooltip: string, longTooltip: string) => (
        <tr key={rowKey}>
            <td
                title={shortTooltip}
                className={`stats-source-cell stats-source-${rowKey}`}
            >
                {sourceLabel}
                <div className="stats-source-samples">
                    <span ref={setSpanRef(`${rowKey}-samples`)}>--</span>
                </div>
            </td>
            {METRIC_KEYS.map((metric) => renderMetricCell(rowKey, metric))}
        </tr>
    );

    return (
        <div className="overflow-x">
            <table className="data-table compact stats-table">
                <thead>
                    <tr>
                        <HeaderCellWithTooltip label={t("source")} shortInfo={tooltips.source.short} longInfo={tooltips.source.long} className="stats-th-source" />
                        <HeaderCellWithTooltip label={t("Recent")} shortInfo={tooltips.recent.short} longInfo={tooltips.recent.long} className="stats-col-recent" />
                        <HeaderCellWithTooltip label={t("mean")} shortInfo={tooltips.mean.short} longInfo={tooltips.mean.long} className="stats-col-mean" />
                        <HeaderCellWithTooltip label={t("median")} shortInfo={tooltips.median.short} longInfo={tooltips.median.long} className="stats-col-median" />
                        <HeaderCellWithTooltip label={t("stdDevCv")} shortInfo={tooltips.stdDev.short} longInfo={tooltips.stdDev.long} className="stats-col-stddev" />
                        <HeaderCellWithTooltip label={t("max")} shortInfo={tooltips.max.short} longInfo={tooltips.max.long} className="stats-col-max" />
                        <HeaderCellWithTooltip label={t("min")} shortInfo={tooltips.min.short} longInfo={tooltips.min.long} className="stats-col-min" />
                    </tr>
                    <tr className="stats-divider">
                        <td colSpan={7}>
                            <div className="stats-divider-line" />
                        </td>
                    </tr>
                </thead>
                <tbody>
                    {renderRow("backend", t("server"), "Delivered camera-group frames per second", "Counts camera-group frames delivered to this viewer. Skipped capture frames are not counted. This does not measure the cameras' capture or recording rate.")}
                    <tr className="stats-divider">
                        <td colSpan={7}>
                            <div className="stats-divider-line" />
                        </td>
                    </tr>
                    {renderRow("frontend", "Decoded images", "Completed image batches per second", "Measured in the browser when an image batch finishes decoding. Counts a group once regardless of camera count; does not count monitor refreshes or measure camera capture rate.")}
                </tbody>
            </table>
        </div>
    );
}
