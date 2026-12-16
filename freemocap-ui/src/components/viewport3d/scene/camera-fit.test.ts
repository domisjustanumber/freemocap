// The fit view (F key) looks at the front of the body, from the body's own left and right points.
// Rules:
// - The front comes from the left and right shoulders, else the hips, else the ears.
// - The body up goes from the pelvis (else the shoulder midpoint) to the head; with no head, world +Z.
// - With no left and right points, or a body that lies down, there is no front: the caller uses world +Y.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fitHeading} from './camera-fit';

const frame = (points: Record<string, [number, number, number]>) => ({
    pointNames: Object.keys(points), interleaved: new Float32Array(Object.values(points).flat()),
});
const near = (actual: {x: number; y: number} | null, x: number, y: number) => {
    assert.ok(actual, 'a heading');
    assert.ok(Math.abs(actual.x - x) < 1e-6 && Math.abs(actual.y - y) < 1e-6, `${actual.x},${actual.y} is not ${x},${y}`);
};
const NAN: [number, number, number] = [NaN, NaN, NaN];
// A person who faces world +X: the right side is at -Y.
const facingX = {
    pelvis: [0, 0, 1] as [number, number, number], skull: [0, 0, 1.7] as [number, number, number],
    left_upper_arm: [0, 0.2, 1.4] as [number, number, number], right_upper_arm: [0, -0.2, 1.4] as [number, number, number],
    left_upper_leg: [0, 0.1, 0.95] as [number, number, number], right_upper_leg: [0, -0.1, 0.95] as [number, number, number],
};

test('the fit view looks at the front of the body from its shoulders, else its hips, else its ears', () => {
    near(fitHeading(frame(facingX)), 1, 0);
    near(fitHeading(frame({...facingX, left_upper_arm: NAN})), 1, 0);
    near(fitHeading(frame({skull: [5, 5, 1.7], left_ear: [5, 5.08, 1.6], right_ear: [5, 4.92, 1.6]})), 1, 0);
    // The heading of today: a person who faces +Y.
    near(fitHeading(frame({left_upper_arm: [-0.2, 0, 1.4], right_upper_arm: [0.2, 0, 1.4]})), 0, 1);
    // A forward lean keeps the horizontal front.
    near(fitHeading(frame({...facingX, skull: [0.4, 0, 1.6]})), 1, 0);
});

test('with no left and right points or a body that lies down, the fit view has no front', () => {
    assert.equal(fitHeading(frame({pelvis: [0, 0, 1], skull: [0, 0, 1.7]})), null);
    assert.equal(fitHeading(frame({left_upper_arm: NAN, right_upper_arm: [0, -0.2, 1.4]})), null);
    assert.equal(fitHeading(frame({left_upper_arm: [0, 0, 1], right_upper_arm: [0, 0, 1]})), null);
    // On the back, head at +X: the front is world +Z.
    assert.equal(fitHeading(frame({pelvis: [0, 0, 0.2], skull: [0.7, 0, 0.2],
        left_upper_arm: [0.4, -0.2, 0.2], right_upper_arm: [0.4, 0.2, 0.2]})), null);
});
