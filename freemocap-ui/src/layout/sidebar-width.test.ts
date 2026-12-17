// The px limits of the left panel become percents of its group, and they stay below the cap in a narrow window.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {SIDEBAR_CAP_PCT, SIDEBAR_DEFAULT_PX, SIDEBAR_MAX_PX, SIDEBAR_MIN_PX, sidebarPct} from './sidebar-width';

test('the px widths are the same on each window width', () => {
    for (const groupPx of [1280, 1920, 3840]) {
        for (const px of [SIDEBAR_MIN_PX, SIDEBAR_DEFAULT_PX, SIDEBAR_MAX_PX]) {
            assert.ok(Math.abs(sidebarPct(px, groupPx) / 100 * groupPx - px) < 1e-9, `${px} px in ${groupPx} px`);
        }
    }
});

test('a narrow or unmeasured group caps the percents, and the minimum stays at or below the maximum', () => {
    assert.equal(sidebarPct(SIDEBAR_MAX_PX, 800), SIDEBAR_CAP_PCT);
    assert.equal(sidebarPct(SIDEBAR_MIN_PX, 0), SIDEBAR_CAP_PCT);
    for (const groupPx of [0, 300, 500, 800, 1280]) {
        assert.ok(sidebarPct(SIDEBAR_MIN_PX, groupPx) <= sidebarPct(SIDEBAR_MAX_PX, groupPx));
    }
});
