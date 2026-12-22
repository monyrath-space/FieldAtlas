import {
  CategoryIconKey,
  CustomFieldDef,
  CustomFieldValue,
  CustomFieldValues,
  LayerStyleConfig,
} from '../types/atlas';

/** Turn a human field label into a safe snake_case key */
export function slugifyFieldKey(label: string): string {
  const cleaned = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || `field_${Date.now().toString(36).slice(-4)}`;
}

/** Evaluate whether a custom field is visible based on its optional conditional rule */
export function isFieldVisible(
  field: CustomFieldDef,
  values: CustomFieldValues,
): boolean {
  if (field.hidden) return false;
  const rule = field.condition;
  if (!rule || !rule.dependsOnKey) return true;

  const targetVal = values[rule.dependsOnKey];
  const targetStr =
    targetVal === null || targetVal === undefined
      ? ''
      : Array.isArray(targetVal)
        ? targetVal.join(',')
        : String(targetVal);

  switch (rule.operator) {
    case 'is_true':
      return targetVal === true || targetStr.toLowerCase() === 'true' || targetStr.toLowerCase() === 'yes';
    case 'is_set':
      if (Array.isArray(targetVal)) return targetVal.length > 0;
      if (typeof targetVal === 'boolean') return true;
      return targetStr.trim().length > 0;
    case 'equals':
      return targetStr.trim().toLowerCase() === rule.value.trim().toLowerCase();
    case 'not_equals':
      return targetStr.trim().toLowerCase() !== rule.value.trim().toLowerCase();
    case 'contains':
      return targetStr.toLowerCase().includes(rule.value.trim().toLowerCase());
    default:
      return true;
  }
}

/** Synthesize default field values from a dynamic form schema */
export function buildDefaultFieldValues(
  fields: CustomFieldDef[],
  existing: CustomFieldValues = {},
): CustomFieldValues {
  const out: CustomFieldValues = { ...existing };
  for (const field of fields) {
    if (out[field.key] !== undefined) continue;
    if (field.type === 'checkbox') {
      out[field.key] = field.defaultValue === 'true';
    } else if (field.type === 'multi_select') {
      out[field.key] = field.defaultValue
        ? field.defaultValue.split(',').map((s) => s.trim()).filter(Boolean)
        : [];
    } else if (field.type === 'number' || field.type === 'currency') {
      const parsed = field.defaultValue !== undefined && field.defaultValue !== ''
        ? Number(field.defaultValue)
        : null;
      out[field.key] = parsed !== null && Number.isFinite(parsed) ? parsed : null;
    } else {
      out[field.key] = field.defaultValue ?? '';
    }
  }
  return out;
}

/** Validate dynamic field values against schema requirements & numeric/URL rules */
export function validateCustomFields(
  fields: CustomFieldDef[],
  values: CustomFieldValues,
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const field of fields) {
    if (!isFieldVisible(field, values)) continue;
    const raw = values[field.key];
    const isEmpty =
      raw === null ||
      raw === undefined ||
      (typeof raw === 'string' && raw.trim() === '') ||
      (Array.isArray(raw) && raw.length === 0);

    if (field.required && isEmpty) {
      errors[field.key] = `${field.label} is required.`;
      continue;
    }

    if (isEmpty) continue;

    if (field.type === 'number' || field.type === 'currency') {
      const num = typeof raw === 'number' ? raw : Number(raw);
      if (!Number.isFinite(num)) {
        errors[field.key] = `${field.label} must be a valid number.`;
      } else {
        if (field.min !== undefined && num < field.min) {
          errors[field.key] = `${field.label} must be at least ${field.min}.`;
        }
        if (field.max !== undefined && num > field.max) {
          errors[field.key] = `${field.label} must be at most ${field.max}.`;
        }
      }
    }

    if (field.type === 'url' && typeof raw === 'string') {
      try {
        const parsed = new URL(raw.trim());
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          errors[field.key] = `${field.label} must start with http:// or https://.`;
        }
      } catch {
        errors[field.key] = `${field.label} must be a valid URL.`;
      }
    }
  }
  return errors;
}

/** Resolve effective marker color, icon, size, and opacity for a feature using layer style rules */
export function resolveFeatureStyle(
  base: { color: string; icon: CategoryIconKey; size: number; opacity: number },
  style: LayerStyleConfig | undefined,
  values: CustomFieldValues,
): { color: string; icon: CategoryIconKey; size: number; opacity: number; customIconDataUrl?: string } {
  if (!style || style.mode === 'individual') {
    return {
      ...base,
      opacity: style?.opacity ?? base.opacity,
      customIconDataUrl: style?.customIconDataUrl,
    };
  }

  if (style.mode === 'uniform' || style.mode === 'sequence') {
    return {
      color: style.color,
      icon: style.icon,
      size: style.markerSize,
      opacity: style.opacity,
      customIconDataUrl: style.customIconDataUrl,
    };
  }

  // rule_based
  for (const rule of style.rules) {
    const raw = values[rule.fieldKey];
    const str = raw === null || raw === undefined ? '' : String(raw);
    let matched = false;
    if (rule.operator === 'equals') {
      matched = str.trim().toLowerCase() === rule.value.trim().toLowerCase();
    } else if (rule.operator === 'not_equals') {
      matched = str.trim().toLowerCase() !== rule.value.trim().toLowerCase();
    } else if (rule.operator === 'contains') {
      matched = str.toLowerCase().includes(rule.value.trim().toLowerCase());
    } else if (rule.operator === 'gt') {
      const a = Number(raw);
      const b = Number(rule.value);
      matched = Number.isFinite(a) && Number.isFinite(b) && a > b;
    } else if (rule.operator === 'lt') {
      const a = Number(raw);
      const b = Number(rule.value);
      matched = Number.isFinite(a) && Number.isFinite(b) && a < b;
    }
    if (matched) {
      return {
        color: rule.color,
        icon: rule.icon || style.icon,
        size: rule.size || style.markerSize,
        opacity: rule.opacity ?? style.opacity,
        customIconDataUrl: style.customIconDataUrl,
      };
    }
  }

  return {
    color: style.color,
    icon: style.icon,
    size: style.markerSize,
    opacity: style.opacity,
    customIconDataUrl: style.customIconDataUrl,
  };
}

/** Format a custom field value cleanly for display inside pop-ups and tables */
export function formatCustomFieldValue(
  field: CustomFieldDef,
  val: CustomFieldValue | undefined,
): string {
  if (val === null || val === undefined || val === '') return '—';
  if (Array.isArray(val)) return val.length > 0 ? val.join(', ') : '—';
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  if (field.type === 'currency') {
    const code = field.currencyCode || 'USD';
    const num = Number(val);
    if (!Number.isFinite(num)) return String(val);
    return `${code} ${num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return String(val);
}
