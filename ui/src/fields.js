import { effective, isOverridden } from "./state.js";
import { openColorPicker } from "./color-picker.js";
import { icon } from "./icons.js";

let fieldIdSequence = 0;

export function renderField(specification, trackField, handlers) {
  const row = document.createElement("div");
  row.className = "field";
  row.dataset.field = specification.key;

  const controlId = "field-" + specification.key + "-" + fieldIdSequence++;

  const body = document.createElement("div");
  body.className = "field-body";

  row.appendChild(body);

  const label = document.createElement("label");
  label.className = "field-label";
  label.textContent = specification.label;
  label.htmlFor = controlId;

  body.appendChild(label);

  const control = document.createElement("div");
  control.className = "field-control";

  body.appendChild(control);

  const overridden = isOverridden(trackField);
  const value = effective(trackField);

  if (specification.type === "source") {
    const isFile = value != null && value.kind === "file";

    const line = document.createElement("div");
    line.className = "field-line";

    const input = document.createElement("input");
    input.type = "url";
    input.id = controlId;
    input.dataset.role = "input";
    input.value = value != null && value.kind === "link" ? value.url : "";
    input.placeholder = isFile ? value.name : specification.placeholder;

    input.addEventListener("input", () => handlers.onInput(input.value));

    line.appendChild(input);

    const picker = document.createElement("input");
    picker.type = "file";
    picker.id = controlId + "-file";
    picker.accept = "audio/*,video/*";
    picker.className = "field-file-input";

    picker.addEventListener("change", () => {
      const file = picker.files && picker.files[0];
      if (file) handlers.onFile(file);
    });

    line.appendChild(picker);

    const pickerLabel = document.createElement("label");
    pickerLabel.className = "field-file-choice";
    pickerLabel.htmlFor = picker.id;
    pickerLabel.textContent = "Choose file";

    line.appendChild(pickerLabel);

    control.appendChild(line);
  } else if (specification.type === "image") {
    const picker = document.createElement("input");
    picker.type = "file";
    picker.id = controlId;
    picker.accept = "image/*";
    picker.className = "field-file-input";
    picker.dataset.role = "input";

    picker.addEventListener("change", () => {
      const file = picker.files && picker.files[0];
      if (file) handlers.onFile(file);
    });

    control.appendChild(picker);

    const pickerLabel = document.createElement("label");
    pickerLabel.className = "thumbnail-frame";
    pickerLabel.htmlFor = controlId;
    pickerLabel.title = "Choose a cover image";

    const preview = document.createElement(value && value.url ? "img" : "div");
    preview.className = "thumbnail";

    if (value && value.url) {
      preview.alt = "";
      preview.src = value.url;
    }

    pickerLabel.appendChild(preview);

    control.appendChild(pickerLabel);
  } else if (specification.type === "color") {
    const current = value || specification.fallback || "#000000";

    const swatch = document.createElement("button");
    swatch.type = "button";
    swatch.id = controlId;
    swatch.className = "thumbnail";
    swatch.dataset.role = "input";
    swatch.title = "Pick a color";
    swatch.style.setProperty("--swatch", current);

    const swatchFrame = document.createElement("span");
    swatchFrame.className = "thumbnail-frame";

    swatchFrame.appendChild(swatch);

    control.appendChild(swatchFrame);

    swatch.addEventListener("click", () => {
      openColorPicker({
        anchor: swatch,
        value: swatch.style.getPropertyValue("--swatch"),
        suggestions: handlers.suggestions ? handlers.suggestions() : [],
        onInput: (picked) => {
          swatch.style.setProperty("--swatch", picked);
          handlers.onInput(picked);
        },
      });
    });
  } else {
    const line = document.createElement("div");
    line.className = "field-line";

    const input = document.createElement("input");
    input.type = specification.type === "url" ? "url" : "text";
    input.id = controlId;
    input.dataset.role = "input";
    input.value = value != null ? value : "";
    input.placeholder = specification.placeholder || "";

    input.addEventListener("input", () => handlers.onInput(input.value));

    line.appendChild(input);

    control.appendChild(line);
  }

  if (!overridden) control.classList.add("is-default");

  if (handlers.onRevert) {
    const revert = document.createElement("button");
    revert.type = "button";
    revert.className = "revert-field";
    revert.title = "Revert to the derived default";
    revert.appendChild(icon("revert"));
    revert.disabled = !overridden;

    revert.addEventListener("click", () => handlers.onRevert());

    row.appendChild(revert);
  }

  return row;
}
