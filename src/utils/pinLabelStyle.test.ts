import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_LABEL_BG_OPACITY,
  DEFAULT_LABEL_FONT_SIZE,
  MAX_LABEL_FONT_SIZE,
  MIN_LABEL_FONT_SIZE,
  clampLabelBgOpacity,
  clampLabelFontSize,
  isDarkBasemap,
  resolvePinLabelStyle,
} from './pinLabelStyle';

test('clampLabelFontSize enforces bounds and falls back on invalid inputs', () => {
  assert.equal(clampLabelFontSize(undefined), DEFAULT_LABEL_FONT_SIZE);
  assert.equal(clampLabelFontSize(Number.NaN), DEFAULT_LABEL_FONT_SIZE);
  assert.equal(clampLabelFontSize(4), MIN_LABEL_FONT_SIZE);
  assert.equal(clampLabelFontSize(40), MAX_LABEL_FONT_SIZE);
  assert.equal(clampLabelFontSize(14.6), 15);
});

test('clampLabelBgOpacity enforces 0..1 range and falls back on invalid inputs', () => {
  assert.equal(clampLabelBgOpacity(undefined), DEFAULT_LABEL_BG_OPACITY);
  assert.equal(clampLabelBgOpacity(Number.POSITIVE_INFINITY), DEFAULT_LABEL_BG_OPACITY);
  assert.equal(clampLabelBgOpacity(-0.3), 0);
  assert.equal(clampLabelBgOpacity(1.5), 1);
  assert.equal(clampLabelBgOpacity(0.456), 0.46);
});

test('isDarkBasemap flags satellite, hybrid, and dark basemaps', () => {
  assert.equal(isDarkBasemap('satellite'), true);
  assert.equal(isDarkBasemap('hybrid'), true);
  assert.equal(isDarkBasemap('dark'), true);
  assert.equal(isDarkBasemap('street'), false);
  assert.equal(isDarkBasemap('terrain'), false);
  assert.equal(isDarkBasemap('light'), false);
  assert.equal(isDarkBasemap(undefined), false);
});

test('resolvePinLabelStyle produces default solid label style', () => {
  const res = resolvePinLabelStyle();
  assert.equal(res.fontSize, 10);
  assert.equal(res.bgOpacity, 0.88);
  assert.equal(res.isTransparent, false);
  assert.equal(res.className, 'fieldatlas-marker-label');
  assert.match(res.styleAttr, /font-size:10px/);
  assert.match(res.styleAttr, /--fa-label-bg-alpha:0\.88/);
});

test('resolvePinLabelStyle produces transparent style with on-dark-map contrast class', () => {
  const light = resolvePinLabelStyle({ fontSize: 16, bgOpacity: 0, onDarkBasemap: false });
  assert.equal(light.isTransparent, true);
  assert.equal(light.className, 'fieldatlas-marker-label is-transparent');
  assert.match(light.styleAttr, /font-size:16px/);
  assert.match(light.styleAttr, /padding:0px 2px/);
  assert.match(light.styleAttr, /--fa-label-bg-alpha:0/);

  const dark = resolvePinLabelStyle({ fontSize: 18, bgOpacity: 0, onDarkBasemap: true });
  assert.equal(dark.isTransparent, true);
  assert.equal(dark.className, 'fieldatlas-marker-label is-transparent on-dark-map');
  assert.match(dark.styleAttr, /font-size:18px/);
});

test('resolvePinLabelStyle scales translucent border and shadow alpha with bgOpacity', () => {
  const semi = resolvePinLabelStyle({ fontSize: 14, bgOpacity: 0.44 });
  assert.equal(semi.isTransparent, false);
  assert.match(semi.styleAttr, /--fa-label-bg-alpha:0\.44/);
  assert.match(semi.styleAttr, /--fa-label-border-alpha:0\.08/);
  assert.match(semi.styleAttr, /--fa-label-shadow-alpha:0\.09/);
});
