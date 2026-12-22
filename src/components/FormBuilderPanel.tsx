import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookmarkPlus,
  Eye,
  EyeOff,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  CustomFieldDef,
  CustomFieldType,
  FormTemplate,
  MapLayer,
} from '../types/atlas';
import { slugifyFieldKey } from '../utils/dynamicSchema';
import { ConfirmDialog } from './ConfirmDialog';

const FIELD_TYPES: { value: CustomFieldType; label: string }[] = [
  { value: 'short_text', label: 'Short text' },
  { value: 'long_text', label: 'Long text' },
  { value: 'number', label: 'Number' },
  { value: 'currency', label: 'Currency' },
  { value: 'date', label: 'Date' },
  { value: 'time', label: 'Time' },
  { value: 'dropdown', label: 'Dropdown' },
  { value: 'multi_select', label: 'Multi-select' },
  { value: 'checkbox', label: 'Checkbox' },
  { value: 'yes_no', label: 'Yes / No' },
  { value: 'coordinates', label: 'Coordinates' },
  { value: 'url', label: 'URL' },
  { value: 'image', label: 'Image note / link' },
  { value: 'document', label: 'Document note / link' },
];

interface FormBuilderPanelProps {
  layers: MapLayer[];
  selectedLayerId: string | null;
  onSelectLayerId: (layerId: string | null) => void;
  fields: CustomFieldDef[];
  templates: FormTemplate[];
  onSaveFields: (layerId: string | null, fields: CustomFieldDef[]) => void;
  onSaveTemplate: (name: string, fields: CustomFieldDef[]) => void;
  onApplyTemplate: (template: FormTemplate) => void;
  onDeleteTemplate: (templateId: string) => void;
}

export function FormBuilderPanel({
  layers,
  selectedLayerId,
  onSelectLayerId,
  fields,
  templates,
  onSaveFields,
  onSaveTemplate,
  onApplyTemplate,
  onDeleteTemplate,
}: FormBuilderPanelProps) {
  const [label, setLabel] = useState('');
  const [type, setType] = useState<CustomFieldType>('short_text');
  const [required, setRequired] = useState(false);
  const [optionsText, setOptionsText] = useState('');
  const [defaultValue, setDefaultValue] = useState('');
  const [templateName, setTemplateName] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<
    | { kind: 'template'; id: string; name: string }
    | { kind: 'field'; id: string; name: string }
    | null
  >(null);

  const nonGroupLayers = layers.filter((l) => !l.isGroup);
  const sortedFields = [...fields].sort((a, b) => a.order - b.order);

  const handleAddField = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = label.trim();
    if (!cleaned) return;
    let baseKey = slugifyFieldKey(cleaned);
    let key = baseKey;
    let idx = 2;
    while (fields.some((f) => f.key === key)) {
      key = `${baseKey}_${idx}`;
      idx += 1;
    }
    const newField: CustomFieldDef = {
      id: `fld_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      key,
      label: cleaned,
      type,
      required,
      hidden: false,
      order: fields.length,
      defaultValue: defaultValue.trim() || undefined,
      options:
        type === 'dropdown' || type === 'multi_select'
          ? optionsText
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : undefined,
      currencyCode: type === 'currency' ? 'USD' : undefined,
      condition: null,
    };
    onSaveFields(selectedLayerId, [...sortedFields, newField]);
    setLabel('');
    setOptionsText('');
    setDefaultValue('');
    setRequired(false);
  };

  const updateField = (id: string, patch: Partial<CustomFieldDef>) => {
    onSaveFields(
      selectedLayerId,
      sortedFields.map((f) => (f.id === id ? { ...f, ...patch } : f)),
    );
  };

  const moveField = (id: string, dir: -1 | 1) => {
    const idx = sortedFields.findIndex((f) => f.id === id);
    const swap = idx + dir;
    if (idx < 0 || swap < 0 || swap >= sortedFields.length) return;
    const copy = [...sortedFields];
    [copy[idx], copy[swap]] = [copy[swap], copy[idx]];
    onSaveFields(
      selectedLayerId,
      copy.map((f, i) => ({ ...f, order: i })),
    );
  };

  const removeField = (id: string) => {
    onSaveFields(
      selectedLayerId,
      sortedFields.filter((f) => f.id !== id).map((f, i) => ({ ...f, order: i })),
    );
  };

  return (
    <div className="flex flex-col h-full">
      <div className="p-3 border-b border-slate-900/10 dark:border-white/10 space-y-2">
        <div className="flex items-center gap-2">
          <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400 shrink-0">
            Applies to
          </label>
          <select
            value={selectedLayerId || ''}
            onChange={(e) => onSelectLayerId(e.target.value || null)}
            className="flex-1 min-w-0 h-8 rounded-lg border border-slate-300/80 dark:border-slate-600 bg-white/70 dark:bg-slate-900/60 px-2 text-xs"
          >
            <option value="">Map default schema</option>
            {nonGroupLayers.map((l) => (
              <option key={l.id} value={l.id}>
                Layer: {l.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={templateName}
            onChange={(e) => setTemplateName(e.target.value)}
            placeholder="Save current fields as template…"
            className="flex-1 min-w-0 h-7 rounded-lg border border-slate-300/80 dark:border-slate-600 bg-white/60 dark:bg-slate-900/50 px-2 text-[11px]"
          />
          <button
            type="button"
            disabled={!templateName.trim() || sortedFields.length === 0}
            onClick={() => {
              onSaveTemplate(templateName.trim(), sortedFields);
              setTemplateName('');
            }}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-slate-300/80 dark:border-slate-600 text-[11px] font-medium hover:bg-slate-900/5 dark:hover:bg-white/10 disabled:opacity-40 cursor-pointer shrink-0"
          >
            <BookmarkPlus className="w-3 h-3" />
            Save
          </button>
        </div>

        {templates.length > 0 && (
          <div className="flex flex-wrap gap-1 pt-0.5">
            {templates.map((tpl) => (
              <div
                key={tpl.id}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300/70 dark:border-slate-600/80 px-2 py-0.5 text-[11px]"
              >
                <button
                  type="button"
                  onClick={() => onApplyTemplate(tpl)}
                  className="hover:text-teal-700 dark:hover:text-teal-400 cursor-pointer"
                >
                  {tpl.name} ({tpl.fields.length})
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPendingDelete({ kind: 'template', id: tpl.id, name: tpl.name })
                  }
                  aria-label={`Delete template ${tpl.name}`}
                  className="text-slate-400 hover:text-rose-500 cursor-pointer"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto min-h-0 divide-y divide-slate-900/5 dark:divide-white/5">
        {sortedFields.length === 0 ? (
          <p className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            No custom fields configured yet. Define any text, number, dropdown, checkbox, date, or media fields you need.
          </p>
        ) : (
          sortedFields.map((field) => {
            const expanded = expandedId === field.id;
            const otherFields = sortedFields.filter((f) => f.id !== field.id);
            return (
              <div key={field.id} className="px-3 py-2 space-y-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setExpandedId(expanded ? null : field.id)}
                    className="flex-1 min-w-0 text-left cursor-pointer"
                  >
                    <p className="text-[13px] font-medium truncate">
                      {field.label}
                      {field.required && <span className="text-rose-500 ml-0.5">*</span>}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {FIELD_TYPES.find((t) => t.value === field.type)?.label || field.type}
                      {field.hidden ? ' · Hidden' : ''}
                      {field.condition ? ` · If ${field.condition.dependsOnKey}` : ''}
                    </p>
                  </button>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => updateField(field.id, { hidden: !field.hidden })}
                      title={field.hidden ? 'Show field' : 'Hide field'}
                      className="p-1 text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                    >
                      {field.hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => moveField(field.id, -1)}
                      title="Move up"
                      className="p-1 text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveField(field.id, 1)}
                      title="Move down"
                      className="p-1 text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingDelete({ kind: 'field', id: field.id, name: field.label })
                      }
                      title="Remove field"
                      className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {expanded && (
                  <div className="p-2.5 rounded-xl bg-slate-900/4 dark:bg-white/5 space-y-2 text-[11px]">
                    <div className="grid grid-cols-2 gap-2">
                      <label className="space-y-0.5">
                        <span className="text-slate-500 dark:text-slate-400">Label</span>
                        <input
                          type="text"
                          value={field.label}
                          onChange={(e) => updateField(field.id, { label: e.target.value })}
                          className="w-full h-7 rounded border border-slate-300/80 dark:border-slate-600 bg-white/80 dark:bg-slate-900/70 px-2"
                        />
                      </label>
                      <label className="space-y-0.5">
                        <span className="text-slate-500 dark:text-slate-400">Default value</span>
                        <input
                          type="text"
                          value={field.defaultValue || ''}
                          onChange={(e) =>
                            updateField(field.id, { defaultValue: e.target.value || undefined })
                          }
                          className="w-full h-7 rounded border border-slate-300/80 dark:border-slate-600 bg-white/80 dark:bg-slate-900/70 px-2"
                        />
                      </label>
                    </div>

                    {(field.type === 'dropdown' || field.type === 'multi_select') && (
                      <label className="block space-y-0.5">
                        <span className="text-slate-500 dark:text-slate-400">
                          Options (comma-separated)
                        </span>
                        <input
                          type="text"
                          value={(field.options || []).join(', ')}
                          onChange={(e) =>
                            updateField(field.id, {
                              options: e.target.value
                                .split(',')
                                .map((s) => s.trim())
                                .filter(Boolean),
                            })
                          }
                          className="w-full h-7 rounded border border-slate-300/80 dark:border-slate-600 bg-white/80 dark:bg-slate-900/70 px-2"
                        />
                      </label>
                    )}

                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={field.required}
                        onChange={(e) => updateField(field.id, { required: e.target.checked })}
                      />
                      <span>Required field</span>
                    </label>

                    {otherFields.length > 0 && (
                      <div className="pt-1 border-t border-slate-900/10 dark:border-white/10 space-y-1">
                        <span className="text-slate-500 dark:text-slate-400 block">
                          Conditional visibility
                        </span>
                        <div className="flex items-center gap-1">
                          <select
                            value={field.condition?.dependsOnKey || ''}
                            onChange={(e) => {
                              const key = e.target.value;
                              updateField(field.id, {
                                condition: key
                                  ? {
                                      dependsOnKey: key,
                                      operator: field.condition?.operator || 'equals',
                                      value: field.condition?.value || '',
                                    }
                                  : null,
                              });
                            }}
                            className="flex-1 min-w-0 h-7 rounded border border-slate-300/80 dark:border-slate-600 bg-white/80 dark:bg-slate-900/70 px-1.5"
                          >
                            <option value="">Always visible</option>
                            {otherFields.map((of) => (
                              <option key={of.key} value={of.key}>
                                {of.label}
                              </option>
                            ))}
                          </select>
                          {field.condition && (
                            <>
                              <select
                                value={field.condition.operator}
                                onChange={(e) =>
                                  updateField(field.id, {
                                    condition: {
                                      ...field.condition!,
                                      operator: e.target.value as NonNullable<
                                        CustomFieldDef['condition']
                                      >['operator'],
                                    },
                                  })
                                }
                                className="h-7 rounded border border-slate-300/80 dark:border-slate-600 bg-white/80 dark:bg-slate-900/70 px-1"
                              >
                                <option value="equals">=</option>
                                <option value="not_equals">≠</option>
                                <option value="contains">has</option>
                                <option value="is_true">is true</option>
                                <option value="is_set">is set</option>
                              </select>
                              {field.condition.operator !== 'is_true' &&
                                field.condition.operator !== 'is_set' && (
                                  <input
                                    type="text"
                                    value={field.condition.value}
                                    onChange={(e) =>
                                      updateField(field.id, {
                                        condition: { ...field.condition!, value: e.target.value },
                                      })
                                    }
                                    placeholder="Value"
                                    className="w-20 h-7 rounded border border-slate-300/80 dark:border-slate-600 bg-white/80 dark:bg-slate-900/70 px-1.5"
                                  />
                                )}
                            </>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      <form
        onSubmit={handleAddField}
        className="p-3 border-t border-slate-900/10 dark:border-white/10 space-y-2 shrink-0"
      >
        <div className="grid grid-cols-2 gap-1.5">
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Field label…"
            className="h-8 rounded-lg border border-slate-300/80 dark:border-slate-600 bg-white/70 dark:bg-slate-900/60 px-2.5 text-xs"
          />
          <select
            value={type}
            onChange={(e) => setType(e.target.value as CustomFieldType)}
            aria-label="Field type"
            className="h-8 rounded-lg border border-slate-300/80 dark:border-slate-600 bg-white/70 dark:bg-slate-900/60 px-2 text-xs"
          >
            {FIELD_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        {(type === 'dropdown' || type === 'multi_select') && (
          <input
            type="text"
            value={optionsText}
            onChange={(e) => setOptionsText(e.target.value)}
            placeholder="Options separated by commas…"
            className="w-full h-8 rounded-lg border border-slate-300/80 dark:border-slate-600 bg-white/70 dark:bg-slate-900/60 px-2.5 text-xs"
          />
        )}

        <div className="flex items-center justify-between gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={required}
              onChange={(e) => setRequired(e.target.checked)}
            />
            Required
          </label>
          <button
            type="submit"
            disabled={!label.trim()}
            className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium disabled:opacity-40 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add field
          </button>
        </div>
      </form>

      <ConfirmDialog
        open={pendingDelete !== null}
        title={
          pendingDelete?.kind === 'template'
            ? `Delete template "${pendingDelete.name}"?`
            : `Remove field "${pendingDelete?.name || ''}"?`
        }
        message={
          pendingDelete?.kind === 'template'
            ? 'This removes the saved template. Fields already added to layers will not be affected.'
            : 'This removes the field from this layer’s form. Existing saved values are kept until overwritten.'
        }
        confirmLabel={pendingDelete?.kind === 'template' ? 'Delete template' : 'Remove field'}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (!pendingDelete) return;
          if (pendingDelete.kind === 'template') {
            onDeleteTemplate(pendingDelete.id);
          } else {
            removeField(pendingDelete.id);
          }
          setPendingDelete(null);
        }}
      />
    </div>
  );
}
