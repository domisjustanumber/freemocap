// skeleton-overlay-renderer.ts
//
// Self-describing 2D skeleton overlay. Point names and connections ride the
// observation itself (overlay channels carry names inline; connections are the
// model's parent→child edges), so the renderer knows nothing about RTMPose,
// MediaPipe, or any specific tracker layout.

import {BaseOverlayRenderer, type DrawStyle} from "@/services/server/server-helpers/image-overlay/image-overlay-system";
import type {SkeletonObservation} from './skeleton-types';
import {OverlayLayer, type OverlayFrame} from '../../transport/frame-types';
import {snapshotEqual} from '../../transport/snapshot-equality';

/** `charucoCorners` is null when the frame has no block of the charuco detector. */
export interface OverlayCounts {keypoints: number; landmarks: number; charucoCorners: number | null}

/** The tracker id of the charuco detector (`detector_type` of the server's board skeleton). */
const CHARUCO_TRACKER_ID = 'charuco';

/** The seen inner corners of a charuco block: its "CharucoCorner-<n>" rows with a finite x and y (Tracker names its
 *  board points; the "ArucoMarkerCorner-..." rows are marker corners). */
function seenCharucoCorners({names, columns, data}: OverlayFrame): number {
    const stride = columns.length, x = columns.indexOf('x'), y = columns.indexOf('y');
    let seen = 0;
    for (let row = 0; row < names.length; row++) {
        if (names[row].startsWith('CharucoCorner-') && Number.isFinite(data[row * stride + x]) && Number.isFinite(data[row * stride + y])) seen++;
    }
    return seen;
}

interface PreparedOverlay {
    connectionGroups: OverlayFrame['connectionGroups'];
    layer: OverlayLayer;
    names: readonly string[];
    columns: readonly string[];
    connections: readonly (readonly [string, string])[];
    styles: DrawStyle[];
    edges: Int32Array;
    edgeStyles: DrawStyle[];
    offsets: number[];
}
// Classification used for colour routing. Kept deliberately loose — any name
// containing "left" / "right" is treated as a side, otherwise center.
type Side = 'left' | 'right' | 'center';

function classifySide(name: string): Side {
    const lc = name.toLowerCase();
    if (lc.includes('left') || lc.endsWith('.l')) return 'left';
    if (lc.includes('right') || lc.endsWith('.r')) return 'right';
    return 'center';
}

function classifyHand(name: string): 'left_hand' | 'right_hand' | null {
    const lc = name.toLowerCase();
    // The hand segment + the finger segments (thumb/index/middle/ring/little)
    // are all hand parts; the tracker's hand keypoints carry `left_hand_` too.
    if (!/hand|thumb|index|middle|ring|pinky|finger|little/.test(lc)) return null;
    if (lc.startsWith('left_') || lc.endsWith('.l')) return 'left_hand';
    if (lc.startsWith('right_') || lc.endsWith('.r')) return 'right_hand';
    return null;
}

function classifyFace(name: string): boolean {
    const lc = name.toLowerCase();
    // Face segment names (eyes / ears / nose / jaw / mouth) + the tracker's
    // face_* keypoint prefix.
    return /eye|ear|nose|jaw|mouth/.test(lc) || lc.startsWith('face');
}

/** The colours of the 2D overlay drawn on the camera images. Scene data: the overlay draws on a
 *  canvas, also in a worker and in node tests, where CSS tokens cannot be read, so these stay literal. */
const OVERLAY_PALETTE = {
    center:     {point: '#00AA00', stroke: '#008800', line: 'rgba(20, 255, 20, 0.6)'},
    right:      {point: '#FF4444', stroke: '#AA0000', line: 'rgba(255, 68, 68, 0.6)'},
    left:       {point: '#4488FF', stroke: '#0044AA', line: 'rgba(68, 136, 255, 0.6)'},
    rightHand:  {point: '#FF6400', stroke: '#AA4400', line: '#FF6400'},
    leftHand:   {point: '#00AAFF', stroke: '#0066AA', line: '#00AAFF'},
    face:       {point: '#FFD700', stroke: '#AA9900', line: '#FFD700'},
    /** The tracker label of a tracked hand. */
    handLabel:  '#FFFFFF',
    /** A detection box: detector score >= 0.5, and below it. */
    boxDetected: '#00FF00',
    boxWeak:     '#FF8C00',
} as const;

export class SkeletonOverlayRenderer extends BaseOverlayRenderer {
    // --- Styles keyed by classification ---

    private readonly bodyStyleCenter: DrawStyle = {
        pointColor: OVERLAY_PALETTE.center.point,
        pointStroke: OVERLAY_PALETTE.center.stroke,
        pointRadius: 4,
        lineColor: OVERLAY_PALETTE.center.line,
        lineWidth: 2,
        labelColor: OVERLAY_PALETTE.center.point,
        labelStroke: this.TEXT_STROKE,
        labelFontSize: 8,
        showLabels: false,
    };

    private readonly bodyStyleRight: DrawStyle = {
        pointColor: OVERLAY_PALETTE.right.point,
        pointStroke: OVERLAY_PALETTE.right.stroke,
        pointRadius: 4,
        lineColor: OVERLAY_PALETTE.right.line,
        lineWidth: 2,
        labelColor: OVERLAY_PALETTE.right.point,
        labelStroke: this.TEXT_STROKE,
        labelFontSize: 8,
        showLabels: false,
    };

    private readonly bodyStyleLeft: DrawStyle = {
        pointColor: OVERLAY_PALETTE.left.point,
        pointStroke: OVERLAY_PALETTE.left.stroke,
        pointRadius: 4,
        lineColor: OVERLAY_PALETTE.left.line,
        lineWidth: 2,
        labelColor: OVERLAY_PALETTE.left.point,
        labelStroke: this.TEXT_STROKE,
        labelFontSize: 8,
        showLabels: false,
    };

    private readonly rightHandStyle: DrawStyle = {
        pointColor: OVERLAY_PALETTE.rightHand.point,
        pointStroke: OVERLAY_PALETTE.rightHand.stroke,
        pointRadius: 2,
        lineColor: OVERLAY_PALETTE.rightHand.line,
        lineWidth: 1,
        labelColor: OVERLAY_PALETTE.rightHand.point,
        labelStroke: this.TEXT_STROKE,
        labelFontSize: 8,
        showLabels: false,
    };

    private readonly leftHandStyle: DrawStyle = {
        pointColor: OVERLAY_PALETTE.leftHand.point,
        pointStroke: OVERLAY_PALETTE.leftHand.stroke,
        pointRadius: 2,
        lineColor: OVERLAY_PALETTE.leftHand.line,
        lineWidth: 1,
        labelColor: OVERLAY_PALETTE.leftHand.point,
        labelStroke: this.TEXT_STROKE,
        labelFontSize: 8,
        showLabels: false,
    };

    private readonly faceStyle: DrawStyle = {
        pointColor: OVERLAY_PALETTE.face.point,
        pointStroke: OVERLAY_PALETTE.face.stroke,
        pointRadius: 1,
        lineColor: OVERLAY_PALETTE.face.line,
        lineWidth: 1,
        labelColor: OVERLAY_PALETTE.face.point,
        labelStroke: this.TEXT_STROKE,
        labelFontSize: 6,
        showLabels: false,
    };

    /**
     * Draw the overlay of one camera image on `ctx`, whose (0, 0)-(width, height) is the shown image in upright
     * image pixels (the draw callback of the shared tile). Points AND connections ride the observation itself.
     * The context state is restored before the return. It draws no statistics: the camera view shows them in view
     * pixels (ADR-PKC9). Returns the counts of the keypoints and landmarks that it drew.
     */
    public draw(ctx: CanvasRenderingContext2D, observation: SkeletonObservation, width: number, height: number): OverlayCounts {
        this.begin(ctx, width, height, observation.image_width, observation.image_height);
        return this.drawSkeletonOverlay(observation);
    }

    private readonly preparedLayers: PreparedOverlay[] = [];
    private layerIndex = 0;

    private prepareLayer(values: OverlayFrame, connections: readonly (readonly [string, string])[] = []): PreparedOverlay {
        const position = this.layerIndex++;
        const previous = this.preparedLayers[position];
        if (values.data.length !== values.names.length * values.columns.length)
            throw new Error('Camera overlay values do not match their declared layout');
        if (previous && previous.layer === values.layer && snapshotEqual(previous.names, values.names) && snapshotEqual(previous.columns, values.columns)
            && snapshotEqual(previous.connections, connections)
            && snapshotEqual(previous.connectionGroups, values.connectionGroups)) return previous;
        if (new Set(values.columns).size !== values.columns.length) throw new Error('Camera overlay components must be unique');
        const components = values.layer === OverlayLayer.BOXES ? ['x1', 'y1', 'x2', 'y2', 'confidence', 'detector_ran'] : ['x', 'y', 'visibility'];
        const offsets = components.map(component => values.columns.indexOf(component));
        if (offsets.some(offset => offset < 0)) throw new Error('Camera overlay is missing required components');
        const styles = values.names.map(name => values.connectionGroups !== undefined ? this.bodyStyleCenter : this.styleFor(name));
        const rowsByName = new Map(values.names.map((name, row) => [name, row]));
        // Prepare detector metadata only when it changes, never flatten edges per frame.
        const declaredEdges = values.connectionGroups
            ? values.connectionGroups.flatMap(group => group.pairs.map(pair => ({pair, color: group.color})))
            : connections.map(pair => ({pair, color: undefined}));
        const edges = new Int32Array(declaredEdges.length * 2), edgeStyles: DrawStyle[] = [];
        declaredEdges.forEach(({pair: [first, second], color}, index) => {
            edges[index * 2] = rowsByName.get(first) ?? -1;
            edges[index * 2 + 1] = rowsByName.get(second) ?? -1;
            const firstStyle = this.styleFor(first);
            const style = firstStyle === this.bodyStyleCenter ? this.styleFor(second) : firstStyle;
            edgeStyles.push(color ? {...style, lineColor: color} : style);
        });
        return this.preparedLayers[position] = {layer: values.layer, names: values.names, columns: values.columns, connections,
            connectionGroups: values.connectionGroups, styles, edges, edgeStyles, offsets};
    }

    private drawSkeletonOverlay(observation: SkeletonObservation): OverlayCounts {
        this.ctx.save();
        try {
            this.layerIndex = 0;
            let keypointCount = 0, landmarkCount = 0, charucoCorners: number | null = null;
            for (const values of observation.pointLayers) {
                const drawn = this.drawPointLayer(values, false, values.connections);
                // the board points are not skeleton keypoints: they go on the charuco line (ADR-6GRW)
                if (values.trackerId === CHARUCO_TRACKER_ID) charucoCorners = (charucoCorners ?? 0) + seenCharucoCorners(values);
                else keypointCount += drawn;
            }
            for (const layer of observation.landmarkLayers) landmarkCount += this.drawPointLayer(layer.values, true, layer.connections);
            for (const values of observation.boxLayers) this.drawBoxLayer(values);
            this.preparedLayers.length = this.layerIndex;
            return {keypoints: keypointCount, landmarks: landmarkCount, charucoCorners};
        } finally {
            this.ctx.restore();
        }
    }

    private drawPointLayer(values: OverlayFrame, landmarks: boolean, connections: readonly (readonly [string, string])[] = []): number {
        const prepared = this.prepareLayer(values, connections);
        const {data, names, columns} = values, stride = columns.length;
        const [xOffset, yOffset] = prepared.offsets;
        for (let edge = 0; edge < prepared.edgeStyles.length; edge++) {
            const first = prepared.edges[edge * 2], second = prepared.edges[edge * 2 + 1];
            if (first < 0 || second < 0) continue;
            const x1 = data[first * stride + xOffset] * this.scaleX, y1 = data[first * stride + yOffset] * this.scaleY;
            const x2 = data[second * stride + xOffset] * this.scaleX, y2 = data[second * stride + yOffset] * this.scaleY;
            if (!Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(x2) || !Number.isFinite(y2)) continue;
            const style = prepared.edgeStyles[edge];
            this.ctx.strokeStyle = style.lineColor; this.ctx.lineWidth = style.lineWidth;
            this.ctx.beginPath(); this.ctx.moveTo(x1, y1); this.ctx.lineTo(x2, y2); this.ctx.stroke();
        }
        let finiteCount = 0;
        for (let row = 0; row < names.length; row++) {
            const x = data[row * stride + xOffset] * this.scaleX, y = data[row * stride + yOffset] * this.scaleY;
            if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
            finiteCount++;
            const style = prepared.styles[row];
            // A tracked hand of the hands-only pipeline is labelled at its wrist with its tracker id and side.
            if (values.handedness && values.trackerId && names[row].endsWith('/wrist')) {
                this.drawText(`${values.trackerId} · ${values.handedness}`, x + 5, y - 5, 12,
                    OVERLAY_PALETTE.handLabel, this.TEXT_STROKE, 2);
            }
            this.ctx.beginPath(); this.ctx.arc(x, y, style.pointRadius, 0, Math.PI * 2);
            if (landmarks) {this.ctx.strokeStyle = style.pointColor; this.ctx.lineWidth = 2; this.ctx.stroke();}
            else {
                this.ctx.fillStyle = style.pointColor; this.ctx.fill();
                this.ctx.strokeStyle = style.pointStroke; this.ctx.lineWidth = 2; this.ctx.stroke();
            }
        }
        return finiteCount;
    }

    private drawBoxLayer(values: OverlayFrame): void {
        const prepared = this.prepareLayer(values), stride = values.columns.length;
        const [left, top, right, bottom, confidenceOffset, detectorOffset] = prepared.offsets;
        for (let row = 0; row < values.names.length; row++) {
            const offset = row * stride, data = values.data;
            const x1 = data[offset + left] * this.scaleX, y1 = data[offset + top] * this.scaleY;
            const x2 = data[offset + right] * this.scaleX, y2 = data[offset + bottom] * this.scaleY;
            if (!Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(x2) || !Number.isFinite(y2) || x2 <= x1 || y2 <= y1) continue;
            const color = data[offset + detectorOffset] >= 0.5 ? OVERLAY_PALETTE.boxDetected : OVERLAY_PALETTE.boxWeak;
            const confidence = data[offset + confidenceOffset], name = values.names[row];
            const label = Number.isFinite(confidence) ? `${name} ${confidence.toFixed(2)}` : name;
            this.ctx.strokeStyle = color; this.ctx.lineWidth = 1.5; this.ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
            this.drawText(label, x1, Math.max(y1 - 4, 12), 10, color, this.TEXT_STROKE, 2);
        }
    }
    private styleFor(name: string): DrawStyle {
        if (classifyFace(name)) return this.faceStyle;
        const hand = classifyHand(name);
        if (hand === 'left_hand') return this.leftHandStyle;
        if (hand === 'right_hand') return this.rightHandStyle;
        const side = classifySide(name);
        if (side === 'left') return this.bodyStyleLeft;
        if (side === 'right') return this.bodyStyleRight;
        return this.bodyStyleCenter;
    }
}
