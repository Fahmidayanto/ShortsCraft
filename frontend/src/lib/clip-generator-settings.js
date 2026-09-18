export function layoutForCaptionPreset(currentLayout, captionPreset) {
  if (['kinetic', 'multi_style'].includes(captionPreset)) return 'side_punch';
  return currentLayout === 'side_punch' ? 'speaker' : currentLayout;
}

export function captionToggleSettings(enabled) {
  return enabled
    ? { captionPreset: 'kinetic', layout: 'side_punch' }
    : { captionPreset: 'minimalist', layout: 'speaker' };
}
