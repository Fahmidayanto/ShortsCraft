import assert from 'node:assert/strict';

import {
  captionToggleSettings,
  layoutForCaptionPreset,
} from '../src/lib/clip-generator-settings.js';

assert.equal(layoutForCaptionPreset('speaker', 'kinetic'), 'side_punch');
assert.equal(layoutForCaptionPreset('dynamic', 'kinetic'), 'side_punch');
assert.equal(layoutForCaptionPreset('speaker', 'multi_style'), 'side_punch');
assert.equal(layoutForCaptionPreset('split', 'minimalist'), 'split');
assert.equal(layoutForCaptionPreset('side_punch', 'minimalist'), 'speaker');

assert.deepEqual(captionToggleSettings(true), {
  captionPreset: 'kinetic',
  layout: 'side_punch',
});
assert.deepEqual(captionToggleSettings(false), {
  captionPreset: 'minimalist',
  layout: 'speaker',
});
