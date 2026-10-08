import { useState } from "react";

// Small form for editing one or more pieces of Markdown text.
// fields: [{ name, label, value, rows, help }]; onSave receives { name: newValue, ... }
function EditTextForm({ fields, onSave, onCancel }) {
  const [values, setValues] = useState(() =>
    Object.fromEntries(fields.map((field) => [field.name, field.value || ""])),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      await onSave(values);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      {fields.map((field) => (
        <div key={field.name} className="mb-3">
          <label htmlFor={`edit-${field.name}`} className="form-label">
            {field.label}
          </label>
          <textarea
            id={`edit-${field.name}`}
            className="form-control font-monospace small"
            rows={field.rows || 6}
            value={values[field.name]}
            onChange={(e) => setValues((prev) => ({ ...prev, [field.name]: e.target.value }))}
          />
          {field.help && <div className="form-text">{field.help}</div>}
        </div>
      ))}
      {error && <div className="alert alert-danger">{error}</div>}
      <div className="d-flex gap-2">
        <button className="btn btn-primary btn-sm" disabled={saving}>
          {saving ? "Saving..." : "Save"}
        </button>
        <button type="button" className="btn btn-outline-secondary btn-sm" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export default EditTextForm;
