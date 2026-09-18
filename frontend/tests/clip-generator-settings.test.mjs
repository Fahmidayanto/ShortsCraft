import assert from 'node:assert/strict';

import {
  BASE_LAYOUTS,
  normalizeBaseLayout,
  isSidePunchSupported,
  isSidePunchEnabled,
  layoutForCaptionPreset,
  captionToggleSettings,
  resolveEffectiveLayout,
} from '../src/lib/clip-generator-settings.js';

assert.deepEqual(BASE_LAYOUTS, ['speaker', 'split']);

// Base layout normalization:
assert.equal(normalizeBaseLayout('split'), 'split');
assert.equal(normalizeBaseLayout('speaker'), 'speaker');
assert.equal(normalizeBaseLayout('side_punch'), 'speaker');
assert.equal(normalizeBaseLayout('dynamic'), 'speaker');

// layoutForCaptionPreset preserves base layout and does not force 'side_punch'
assert.equal(layoutForCaptionPreset('speaker', 'kinetic'), 'speaker');
assert.equal(layoutForCaptionPreset('dynamic', 'kinetic'), 'speaker');
assert.equal(layoutForCaptionPreset('speaker', 'multi_style'), 'speaker');
assert.equal(layoutForCaptionPreset('split', 'kinetic'), 'split');
assert.equal(layoutForCaptionPreset('split', 'minimalist'), 'split');
assert.equal(layoutForCaptionPreset('side_punch', 'minimalist'), 'speaker');

// Side punch support and modifier checking
assert.equal(isSidePunchSupported('kinetic'), true);
assert.equal(isSidePunchSupported('multi_style'), true);
assert.equal(isSidePunchSupported('minimalist'), false);
assert.equal(isSidePunchSupported('impact'), false);

assert.equal(isSidePunchEnabled('kinetic', true), true);
assert.equal(isSidePunchEnabled('multi_style', true), true);
assert.equal(isSidePunchEnabled('kinetic', false), false);
assert.equal(isSidePunchEnabled('minimalist', true), false);
assert.equal(isSidePunchEnabled('minimalist', false), false);

// Caption toggle preserves base layout and modifies sidePunch flag
assert.deepEqual(captionToggleSettings(true, 'speaker'), {
  captionPreset: 'kinetic',
  layout: 'speaker',
  sidePunch: true,
});
assert.deepEqual(captionToggleSettings(true, 'split'), {
  captionPreset: 'kinetic',
  layout: 'split',
  sidePunch: true,
});
assert.deepEqual(captionToggleSettings(false, 'speaker'), {
  captionPreset: 'minimalist',
  layout: 'speaker',
  sidePunch: false,
});
assert.deepEqual(captionToggleSettings(false, 'split'), {
  captionPreset: 'minimalist',
  layout: 'split',
  sidePunch: false,
});

// Effective layout resolver for backward compatibility
assert.equal(resolveEffectiveLayout('speaker', true), 'side_punch');
assert.equal(resolveEffectiveLayout('speaker', false), 'speaker');
assert.equal(resolveEffectiveLayout('split', true), 'split');
assert.equal(resolveEffectiveLayout('split', false), 'split');
