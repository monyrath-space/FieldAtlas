import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDefaultFieldValues,
  formatCustomFieldValue,
  isFieldVisible,
  resolveFeatureStyle,
  slugifyFieldKey,
  validateCustomFields,
} from './dynamicSchema';
import { CustomFieldDef, DEFAULT_LAYER_STYLE } from '../types/atlas';

const schema: CustomFieldDef[] = [
  {
    id: 'f1',
    key: 'status_type',
    label: 'Type',
    type: 'dropdown',
    required: true,
    hidden: false,
    order: 0,
    options: ['Active', 'Planned'],
    defaultValue: 'Active',
  },
  {
    id: 'f2',
    key: 'budget',
    label: 'Budget',
    type: 'currency',
    required: true,
    hidden: false,
    order: 1,
    currencyCode: 'USD',
    min: 0,
    condition: { dependsOnKey: 'status_type', operator: 'equals', value: 'Planned' },
  },
  {
    id: 'f3',
    key: 'website',
    label: 'Website',
    type: 'url',
    required: false,
    hidden: false,
    order: 2,
  },
];

test('slugifyFieldKey normalizes arbitrary labels', () => {
  assert.equal(slugifyFieldKey('Site Budget (USD)'), 'site_budget_usd');
});

test('conditional visibility shows/hides fields based on rules', () => {
  assert.equal(isFieldVisible(schema[1], { status_type: 'Active' }), false);
  assert.equal(isFieldVisible(schema[1], { status_type: 'Planned' }), true);
});

test('validateCustomFields skips hidden conditional fields and validates visible ones', () => {
  const defaults = buildDefaultFieldValues(schema);
  assert.equal(Object.keys(validateCustomFields(schema, defaults)).length, 0);

  const plannedErrors = validateCustomFields(schema, { status_type: 'Planned', budget: null, website: 'not-a-url' });
  assert.ok(plannedErrors.budget);
  assert.ok(plannedErrors.website);
});

test('resolveFeatureStyle applies uniform and rule-based overrides cleanly', () => {
  const base = { color: '#000000', icon: 'map-pin' as const, size: 28, opacity: 1 };
  const styled = resolveFeatureStyle(
    base,
    {
      ...DEFAULT_LAYER_STYLE,
      mode: 'rule_based',
      color: '#475569',
      rules: [
        { id: 'r1', fieldKey: 'score', operator: 'gt', value: '80', color: '#16A34A', icon: 'star', size: 34 },
      ],
    },
    { score: 95 },
  );
  assert.equal(styled.color, '#16A34A');
  assert.equal(styled.icon, 'star');
  assert.equal(styled.size, 34);
});

test('resolveFeatureStyle uses the layer appearance for sequence mode', () => {
  const styled = resolveFeatureStyle(
    { color: '#000000', icon: 'map-pin', size: 28, opacity: 1 },
    { ...DEFAULT_LAYER_STYLE, mode: 'sequence', color: '#2563EB', icon: 'star', markerSize: 36 },
    {},
  );
  assert.equal(styled.color, '#2563EB');
  assert.equal(styled.icon, 'star');
  assert.equal(styled.size, 36);
});

test('formatCustomFieldValue formats currency and booleans neatly', () => {
  assert.equal(formatCustomFieldValue(schema[1], 1250.5), 'USD 1,250.50');
  assert.equal(
    formatCustomFieldValue({ ...schema[0], type: 'checkbox' }, true),
    'Yes',
  );
});
