"use client";

import { useState, useMemo, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  X,
  MapPin,
  Search,
  ChevronDown,
  Calendar as CalIcon,
  AlertCircle,
} from "lucide-react";
import { CallCategory, Session, CallLocation } from "@/types/index";
import {
  CALL_CATEGORIES,
  CATEGORY_FIELDS,
  CallFormField,
  EXPIRY_OPTIONS,
  MAX_EXPIRY_HOURS,
  PRESET_LOCATIONS,
  searchPresetLocations,
  validateRoomNumber,
} from "@/lib/connect";
import { createCall, updateCall, loadCallById, validateCallInput } from "@/lib/connect-storage";
import { Button } from "@/components/UI/Button";

interface CreateCallFormProps {
  session: Session;
  onClose: () => void;
  editingCallId?: string;
}

export function CreateCallForm({ session, onClose, editingCallId }: CreateCallFormProps) {
  const router = useRouter();
  const [category, setCategory] = useState<CallCategory | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [location, setLocation] = useState<CallLocation>({});
  const [locationQuery, setLocationQuery] = useState("");
  const [showLocationPicker, setShowLocationPicker] = useState(false);
  const [customLocationMode, setCustomLocationMode] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [isSaving, setIsSaving] = useState(false);

  // Load existing call for editing
  useEffect(() => {
    if (!editingCallId) return;
    const existing = loadCallById(editingCallId);
    if (!existing) return;
    setCategory(existing.category);
    setValues({
      title: existing.title,
      description: existing.description || "",
      destination: existing.destination || "",
      purpose: existing.purpose || "",
      eventName: existing.eventName || "",
      helpNeeded: existing.helpNeeded || "",
      taskDescription: existing.taskDescription || "",
      skillsRequired: existing.skillsRequired || "",
      compensation: existing.compensation || "",
      resourceRequired: existing.resourceRequired || "",
      subjectCourse: existing.subjectCourse || "",
      visibilityScope: existing.visibilityScope || "",
      dateTime: existing.dateTime ? existing.dateTime.slice(0, 16) : "",
      duration: existing.duration || "",
      capacity: String(existing.capacity),
      additionalDetails: existing.additionalDetails || "",
      expiryHours: String(existing.durationHours),
    });
    if (existing.location) setLocation(existing.location);
  }, [editingCallId]);

  const fields = useMemo(
    () => (category ? CATEGORY_FIELDS[category] : []),
    [category]
  );

  const isEditing = Boolean(editingCallId);
  const isCreator = isEditing && (() => {
    const c = loadCallById(editingCallId!);
    return c?.authorEntryNumber === session.entryNumber;
  })();

  const handleCategorySelect = (cat: CallCategory) => {
    setCategory(cat);
    // Apply suggested default expiry
    const meta = CALL_CATEGORIES.find((c) => c.id === cat);
    if (meta && !isEditing) {
      setValues((prev) => ({ ...prev, expiryHours: String(meta.defaultExpiryHours) }));
    }
  };

  const setValue = (id: string, value: string) => {
    setValues((prev) => ({ ...prev, [id]: value }));
  };

  // Location picker filtered results
  const filteredLocations = useMemo(() => {
    return searchPresetLocations(locationQuery);
  }, [locationQuery]);

  const handlePresetSelect = (presetId: string, presetName: string) => {
    setLocation({ presetId, presetName });
    setLocationQuery("");
    setShowLocationPicker(false);
    setCustomLocationMode(false);
  };

  const handleCustomLocation = () => {
    setCustomLocationMode(true);
    setShowLocationPicker(false);
  };

  const handleClearLocation = () => {
    setLocation({});
    setCustomLocationMode(false);
  };

  const handleSave = async () => {
    if (!category || isSaving) return;
    setIsSaving(true);
    setErrors([]);

    const expiryHours = parseInt(values.expiryHours || "0", 10);
    if (!expiryHours || expiryHours < 1 || expiryHours > MAX_EXPIRY_HOURS) {
      setErrors([`Expiry duration must be between 1 and ${MAX_EXPIRY_HOURS} hours`]);
      setIsSaving(false);
      return;
    }

    const expiresAt = new Date(Date.now() + expiryHours * 60 * 60 * 1000).toISOString();
    const userCapacity = parseInt(values.capacity || "0", 10);
    // Study-notes category has unlimited capacity (no join requests needed)
    const capacity = category === "study-notes" ? 0 : userCapacity;

    // Editing: capacity conflict check
    if (isEditing && editingCallId) {
      const existing = loadCallById(editingCallId);
      if (existing && capacity < existing.acceptedCount) {
        setErrors([
          `Capacity cannot be lower than accepted participants (${existing.acceptedCount}). Please resolve the conflict first.`,
        ]);
        setIsSaving(false);
        return;
      }
    }

    const callInput = {
      authorEntryNumber: session.entryNumber,
      authorName: session.name,
      authorAvatarUrl: session.avatarUrl,
      category,
      title: values.title?.trim() || "",
      description: values.description?.trim() || undefined,
      destination: values.destination?.trim() || undefined,
      purpose: values.purpose?.trim() || undefined,
      eventName: values.eventName?.trim() || undefined,
      helpNeeded: values.helpNeeded?.trim() || undefined,
      taskDescription: values.taskDescription?.trim() || undefined,
      skillsRequired: values.skillsRequired?.trim() || undefined,
      compensation: values.compensation?.trim() || undefined,
      resourceRequired: values.resourceRequired?.trim() || undefined,
      subjectCourse: values.subjectCourse?.trim() || undefined,
      visibilityScope: (values.visibilityScope as CallLocation | undefined) as never,
      location: Object.keys(location).length > 0 ? location : undefined,
      dateTime: values.dateTime ? new Date(values.dateTime).toISOString() : undefined,
      duration: values.duration?.trim() || undefined,
      capacity,
      additionalDetails: values.additionalDetails?.trim() || undefined,
      expiresAt,
      durationHours: expiryHours,
    };

    const validation = validateCallInput(callInput as never, category);
    if (!validation.valid) {
      setErrors(validation.errors);
      setIsSaving(false);
      return;
    }

    try {
      if (isEditing && editingCallId) {
        const { authorEntryNumber, authorName, authorAvatarUrl, ...updates } = callInput as Record<string, any>;
        updateCall(editingCallId, updates, session.entryNumber);
      } else {
        createCall(callInput as Parameters<typeof createCall>[0]);
      }
      onClose();
      router.refresh();
    } catch (err) {
      // Permission errors are thrown by updateCall/createCall
      setErrors([err instanceof Error ? err.message : "An unexpected error occurred"]);
    } finally {
      setIsSaving(false);
    }
  };

  const hasLocationField = fields.some((f) => f.type === "location");

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-elevated)]/90 backdrop-blur-lg animate-popIn p-4"
      onClick={onClose}
    >
      <div
        className="relative z-10 w-full max-w-2xl max-h-[90vh] rounded-[var(--radius-lg)] bg-[var(--bg-elevated)] border border-[var(--border)] shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between">
          <h2 className="font-[family-name:var(--font-space-grotesk)] text-lg font-semibold text-[var(--fg)]">
            {isEditing ? "Edit Call" : "Create a Call"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Category picker */}
          {!category ? (
            <div className="space-y-2">
              <p className="text-sm text-[var(--fg-secondary)] mb-3">
                What kind of Call do you want to post?
              </p>
              {CALL_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => handleCategorySelect(cat.id)}
                  className="w-full p-3 rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--border-hover)] text-left transition-all cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div
                      className="w-3 h-3 rounded-full flex-shrink-0"
                      style={{ backgroundColor: cat.color }}
                    />
                    <div>
                      <p className="text-sm font-medium text-[var(--fg)]">{cat.name}</p>
                      <p className="text-xs text-[var(--fg-muted)]">{cat.description}</p>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <>
              {/* Selected category chip (switchable) */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCategory(null)}
                  disabled={isEditing}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border cursor-pointer hover:opacity-80 disabled:opacity-60 disabled:cursor-not-allowed"
                  style={{
                    borderColor: `${CALL_CATEGORIES.find((c) => c.id === category)?.color}45`,
                    backgroundColor: `${CALL_CATEGORIES.find((c) => c.id === category)?.color}18`,
                    color: CALL_CATEGORIES.find((c) => c.id === category)?.color,
                  }}
                >
                  {CALL_CATEGORIES.find((c) => c.id === category)?.name}
                  {!isEditing && <ChevronDown className="w-3 h-3" />}
                </button>
                <span className="text-[10px] text-[var(--fg-muted)]">
                  {isEditing ? "Category cannot be changed" : "Tap to change category"}
                </span>
              </div>

              {/* Dynamic fields */}
              {fields.map((field) => (
                <div key={field.id}>
                  {renderField({
                    field,
                    values,
                    setValue,
                    location,
                    setLocation,
                    locationQuery,
                    setLocationQuery,
                    filteredLocations,
                    showLocationPicker,
                    setShowLocationPicker,
                    customLocationMode,
                    handlePresetSelect,
                    handleCustomLocation,
                    handleClearLocation,
                  })}
                </div>
              ))}

              {/* Errors */}
              {errors.length > 0 && (
                <div className="rounded-[var(--radius-sm)] bg-[var(--error)]/10 border border-[var(--error)]/30 px-3 py-2.5 space-y-1">
                  {errors.map((err, i) => (
                    <p key={i} className="text-xs text-[var(--error)] flex items-start gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      {err}
                    </p>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        {category && (
          <div className="px-5 py-3.5 border-t border-[var(--border)] flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)] text-sm text-[var(--fg-muted)] hover:text-[var(--fg)] transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving}
              className="flex-1 py-2.5 rounded-[var(--radius-sm)] bg-[#FCD34D] hover:bg-[#FDE047] text-[#991B1B] text-sm font-semibold transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isSaving ? "Saving..." : isEditing ? "Save Changes" : "Post Call"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------------
 * Field renderer
 * ------------------------------------------------------------------------- */

interface FieldRendererProps {
  field: CallFormField;
  values: Record<string, string>;
  setValue: (id: string, value: string) => void;
  location: CallLocation;
  setLocation: (loc: CallLocation) => void;
  locationQuery: string;
  setLocationQuery: (q: string) => void;
  filteredLocations: { id: string; name: string }[];
  showLocationPicker: boolean;
  setShowLocationPicker: (v: boolean) => void;
  customLocationMode: boolean;
  handlePresetSelect: (id: string, name: string) => void;
  handleCustomLocation: () => void;
  handleClearLocation: () => void;
}

function renderField(props: FieldRendererProps) {
  const { field, values, setValue } = props;

  const labelEl = (
    <label className="block text-xs font-medium text-[var(--fg-secondary)] mb-1.5">
      {field.label}
      {field.required && <span className="text-[var(--accent)] ml-0.5">*</span>}
    </label>
  );

  const inputClass =
    "w-full px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)] text-sm text-[var(--fg)] placeholder-[var(--fg-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-secondary)]";

  switch (field.type) {
    case "text":
      return (
        <>
          {labelEl}
          <input
            type="text"
            value={values[field.id] || ""}
            onChange={(e) => setValue(field.id, e.target.value)}
            placeholder={field.placeholder}
            maxLength={field.validation?.maxLength || 200}
            className={inputClass}
          />
        </>
      );

    case "textarea":
      return (
        <>
          {labelEl}
          <textarea
            value={values[field.id] || ""}
            onChange={(e) => setValue(field.id, e.target.value)}
            placeholder={field.placeholder}
            rows={3}
            className={`${inputClass} resize-none`}
          />
        </>
      );

    case "datetime":
      return (
        <>
          {labelEl}
          <input
            type="datetime-local"
            value={values[field.id] || ""}
            onChange={(e) => setValue(field.id, e.target.value)}
            className={inputClass}
          />
        </>
      );

    case "number":
      return (
        <>
          {labelEl}
          <input
            type="number"
            value={values[field.id] || ""}
            onChange={(e) => setValue(field.id, e.target.value)}
            placeholder={field.placeholder}
            min={field.validation?.min ?? 1}
            max={field.validation?.max ?? 100}
            className={inputClass}
          />
        </>
      );

    case "select":
      return (
        <>
          {labelEl}
          <select
            value={values[field.id] || ""}
            onChange={(e) => setValue(field.id, e.target.value)}
            className={inputClass}
          >
            <option value="">Select duration...</option>
            {field.options?.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          {field.id === "expiryHours" && values[field.id] && (
            <p className="text-[10px] text-[var(--fg-muted)] mt-1">
              Expires {new Date(Date.now() + parseInt(values[field.id]) * 3600000).toLocaleString()}
            </p>
          )}
        </>
      );

    case "visibility":
      return (
        <>
          {labelEl}
          <div className="space-y-1.5">
            {field.options?.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setValue(field.id, opt.value)}
                className={`w-full text-left px-3 py-2.5 rounded-[var(--radius-sm)] border text-sm transition-all cursor-pointer ${
                  values[field.id] === opt.value
                    ? "border-[var(--accent-secondary)] bg-[var(--accent-secondary)]/10 text-[var(--fg)]"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--fg-secondary)] hover:border-[var(--border-hover)]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </>
      );

    case "location":
      return <LocationField {...props} />;

    default:
      return null;
  }
}

function LocationField(props: FieldRendererProps) {
  const {
    field,
    location,
    setLocation,
    locationQuery,
    setLocationQuery,
    filteredLocations,
    showLocationPicker,
    setShowLocationPicker,
    customLocationMode,
    handlePresetSelect,
    handleCustomLocation,
    handleClearLocation,
  } = props;

  const preset = location.presetId
    ? PRESET_LOCATIONS.find((p) => p.id === location.presetId)
    : undefined;

  const inputClass =
    "w-full px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)] text-sm text-[var(--fg)] placeholder-[var(--fg-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-secondary)]";

  return (
    <div className="space-y-2">
      <label className="block text-xs font-medium text-[var(--fg-secondary)]">
        {field.label}
        {field.required && <span className="text-[var(--accent)] ml-0.5">*</span>}
      </label>

      {/* Selected location display */}
      {(location.presetName || location.customName) && (
        <div className="flex items-center justify-between gap-2 rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border-hover)] px-3 py-2">
          <span className="inline-flex items-center gap-1.5 text-sm text-[var(--fg)] min-w-0">
            <MapPin className="w-3.5 h-3.5 text-[var(--spark-gold)] shrink-0" />
            <span className="truncate">
              {location.customName || location.presetName}
            </span>
          </span>
          <button
            type="button"
            onClick={handleClearLocation}
            className="text-[10px] text-[var(--fg-muted)] hover:text-[var(--error)] transition-colors cursor-pointer shrink-0"
          >
            Change
          </button>
        </div>
      )}

      {/* Custom location input */}
      {customLocationMode ? (
        <input
          type="text"
          value={location.customName || ""}
          onChange={(e) => setLocation({ ...location, customName: e.target.value })}
          placeholder="Enter custom location..."
          className={inputClass}
          autoFocus
        />
      ) : !location.presetName && !location.customName ? (
        /* Location picker trigger */
        <button
          type="button"
          onClick={() => setShowLocationPicker(!showLocationPicker)}
          className="w-full flex items-center justify-between px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)] text-sm text-[var(--fg-muted)] hover:border-[var(--border-hover)] transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5">
            <Search className="w-3.5 h-3.5" />
            Search preset locations...
          </span>
          <ChevronDown className={`w-4 h-4 transition-transform ${showLocationPicker ? "rotate-180" : ""}`} />
        </button>
      ) : null}

      {/* Location picker dropdown */}
      {showLocationPicker && (
        <div className="rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)] overflow-hidden">
          <div className="p-2 border-b border-[var(--border)]">
            <input
              type="text"
              value={locationQuery}
              onChange={(e) => setLocationQuery(e.target.value)}
              placeholder="Type to search locations..."
              className="w-full px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg)] border border-[var(--border)] text-xs text-[var(--fg)] placeholder-[var(--fg-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent-secondary)]"
              autoFocus
            />
          </div>
          <div className="max-h-48 overflow-y-auto">
            {filteredLocations.length === 0 ? (
              <div className="px-3 py-2.5 text-xs text-[var(--fg-muted)]">
                No preset locations match. Use custom location below.
              </div>
            ) : (
              filteredLocations.map((loc) => (
                <button
                  key={loc.id}
                  type="button"
                  onClick={() => handlePresetSelect(loc.id, loc.name)}
                  className="w-full text-left px-3 py-2 text-xs text-[var(--fg)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer flex items-center gap-2"
                >
                  <MapPin className="w-3 h-3 text-[var(--fg-muted)]" />
                  {loc.name}
                </button>
              ))
            )}
          </div>
          <div className="p-2 border-t border-[var(--border)]">
            <button
              type="button"
              onClick={handleCustomLocation}
              className="w-full py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg)] border border-[var(--border)] text-xs text-[var(--fg-secondary)] hover:text-[var(--fg)] transition-colors cursor-pointer"
            >
              + Use a custom location
            </button>
          </div>
        </div>
      )}

      {/* Preset location extra fields */}
      {preset?.extraFields && preset.extraFields.length > 0 && (
        <div className="space-y-2 pl-3 border-l-2 border-[var(--border)]">
          {preset.extraFields.map((extra) => (
            <div key={extra.id}>
              <label className="block text-[10px] font-medium text-[var(--fg-muted)] mb-1">
                {extra.label}
                {extra.required && <span className="text-[var(--accent)] ml-0.5">*</span>}
              </label>
              {extra.type === "select" ? (
                <select
                  value={location.extraFields?.[extra.id] || ""}
                  onChange={(e) =>
                    setLocation({
                      ...location,
                      extraFields: {
                        ...location.extraFields,
                        [extra.id]: e.target.value,
                      },
                    })
                  }
                  className="w-full px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)] text-xs text-[var(--fg)] focus:outline-none focus:ring-1 focus:ring-[var(--accent-secondary)]"
                >
                  <option value="">Select...</option>
                  {extra.options?.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={location.extraFields?.[extra.id] || ""}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (extra.id === "roomNumber" && !validateRoomNumber(val, preset.roomMaxLength || 10)) {
                      return; // reject invalid characters/length
                    }
                    setLocation({
                      ...location,
                      extraFields: {
                        ...location.extraFields,
                        [extra.id]: val,
                      },
                    });
                  }}
                  placeholder={extra.placeholder}
                  maxLength={extra.id === "roomNumber" ? preset.roomMaxLength || 10 : 20}
                  className="w-full px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)] text-xs text-[var(--fg)] placeholder-[var(--fg-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent-secondary)]"
                />
              )}
            </div>
          ))}
          {preset.hasRoomNumber && (
            <p className="text-[9px] text-[var(--fg-muted)]">
              Room details are private — only visible to accepted participants.
            </p>
          )}
        </div>
      )}
    </div>
  );
}