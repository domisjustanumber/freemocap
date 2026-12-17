import type {KeypointsFrame} from '../KeypointsSourceContext';
import {keypointPosition} from '../keypoint-storage';

type Point = [number, number, number];

// Segment origins first (upper arm = shoulder, upper leg = hip), then landmark names.
const SIDE_PAIRS = [['left_upper_arm', 'right_upper_arm'], ['left_shoulder', 'right_shoulder'],
    ['left_upper_leg', 'right_upper_leg'], ['left_hip', 'right_hip'], ['left_ear', 'right_ear']] as const;
// A front more than 60 degrees from the horizontal: the body lies down.
const MIN_HORIZONTAL = 0.5;

function find(frame: KeypointsFrame, name: string): Point | null {
    const point = keypointPosition(frame, frame.pointNames.indexOf(name));
    return point && point.every(Number.isFinite) ? point : null;
}

function firstPair(frame: KeypointsFrame, pairs: readonly (readonly [string, string])[]): [Point, Point] | null {
    for (const [left, right] of pairs) {
        const l = find(frame, left), r = find(frame, right);
        if (l && r && Math.hypot(r[0] - l[0], r[1] - l[1], r[2] - l[2]) > 1e-6) return [l, r];
    }
    return null;
}

/** Unit horizontal direction from the body to its front, or null when the body gives no front. */
export function fitHeading(frame: KeypointsFrame): {x: number; y: number} | null {
    const sides = firstPair(frame, SIDE_PAIRS);
    if (!sides) return null;
    const [left, right] = sides;
    const shoulders = firstPair(frame, SIDE_PAIRS.slice(0, 2));
    const base = find(frame, 'pelvis') ?? find(frame, 'pelvis_origin')
        ?? (shoulders && shoulders[0].map((value, axis) => (value + shoulders[1][axis]) / 2) as Point);
    const head = find(frame, 'skull') ?? find(frame, 'head_center');
    const up: Point = head && base ? [head[0] - base[0], head[1] - base[1], head[2] - base[2]] : [0, 0, 1];
    const side: Point = [right[0] - left[0], right[1] - left[1], right[2] - left[2]];
    // Z up, X to the right of the body, Y to its front: front = up x right.
    const front: Point = [up[1] * side[2] - up[2] * side[1], up[2] * side[0] - up[0] * side[2], up[0] * side[1] - up[1] * side[0]];
    const length = Math.hypot(...front), horizontal = Math.hypot(front[0], front[1]);
    if (!(length > 1e-9) || horizontal / length < MIN_HORIZONTAL) return null;
    return {x: front[0] / horizontal, y: front[1] / horizontal};
}
