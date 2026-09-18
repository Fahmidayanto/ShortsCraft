export const BASE_LAYOUTS = ['speaker', 'split'];

export function normalizeBaseLayout(layout) {
  return layout === 'split' ? 'split' : 'speaker';
}

export function isSidePunchSupported(captionPreset) {
  return ['kinetic', 'multi_style', 'minimalist', 'impact'].includes(captionPreset);
}

export function isSidePunchEnabled(captionPreset, sidePunchModifier = true) {
  if (sidePunchModifier === false) return false;
  return isSidePunchSupported(captionPreset);
}

export function layoutForCaptionPreset(currentLayout, _captionPreset) {
  return normalizeBaseLayout(currentLayout);
}

export function captionToggleSettings(enabled, currentLayout = 'speaker') {
  const baseLayout = normalizeBaseLayout(currentLayout);
  return enabled
    ? { captionPreset: 'kinetic', layout: baseLayout, sidePunch: true }
    : { captionPreset: 'minimalist', layout: baseLayout, sidePunch: false };
}

export function resolveEffectiveLayout(baseLayout, isSidePunchOn = false) {
  const normalized = normalizeBaseLayout(baseLayout);
  if (isSidePunchOn && normalized === 'speaker') {
    return 'side_punch';
  }
  return normalized;
}
