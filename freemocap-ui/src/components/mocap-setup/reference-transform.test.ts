// The rigid transform of the reference frame: each representation gives back the same matrix, and a transform that is
// not rigid is refused. Pure functions, so node --test runs them (`npm test`), not Playwright.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Euler, Matrix4, Quaternion, Vector3} from 'three';
import {transformFields, transformFromFields, TransformRepresentation, validateRigidTransform} from './reference-transform';

test('representations preserve rigid transforms including half turns and Euler singularities', () => {
    for (const rotation of [new Euler(.3, -.4, .7), new Euler(0, Math.PI / 2, .8), new Euler(Math.PI, 0, 0)]) {
        const original = new Matrix4().compose(new Vector3(200, -400, 300), new Quaternion().setFromEuler(rotation), new Vector3(1, 1, 1));
        for (const representation of Object.values(TransformRepresentation)) {
            const restored = transformFromFields(transformFields(original, representation), representation);
            // The same limit as toBeCloseTo(value, 6) of Playwright: a difference below 0.5e-6.
            original.elements.forEach((value, index) => assert.ok(Math.abs(restored.elements[index] - value) < 0.5e-6,
                `${representation} element ${index}: ${restored.elements[index]} is not ${value}`));
        }
    }
});

test('rejects scaling, reflection, invalid homogeneous row and non-unit quaternions', () => {
    assert.throws(() => validateRigidTransform(new Matrix4().makeScale(2, 1, 1)));
    assert.throws(() => validateRigidTransform(new Matrix4().makeScale(-1, 1, 1)));
    const invalid = new Matrix4(); invalid.elements[3] = .2;
    assert.throws(() => validateRigidTransform(invalid));
    assert.throws(() => transformFromFields([0, 0, 0, 2, 0, 0, 0], TransformRepresentation.Quaternion));
});
