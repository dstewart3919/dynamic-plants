// App state shared by the viewport, the panels and export.
// ============ asset model ============
// asset = { name, kind, lods: [[part]], makeLod?(i), info }
// part  = { name, geom:{position,normal?,uv?,index?,wind?,color?,groups?}, materials, role:'solid'|'bark'|'cards', uvMode:'planar'|'box'|'none', uvBounds?, crease?, uvScale?, triSource?, colorSource?, source? }
export const state = { tab: 'trees', asset: null, viewLod: 0, wire: false, checker: false, autoFrameKind: null };
