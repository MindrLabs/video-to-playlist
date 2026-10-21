import { effective, revert, setCover, setSource } from "./state.js";
import { renderField } from "./fields.js";
import { closeColorPicker } from "./color-picker.js";
import { withStatus } from "./status.js";
import { DEFAULT_TRACK_COLORS } from "./track-colors.js";
import { STYLE_COLOR_ROLES } from "./color-roles.js";
import { STYLE_USES_COVER } from "./cover-usage.js";

const LINK_DEBOUNCE_MILLISECONDS = 500;

const BASE_FIELD_SPECIFICATIONS = [
  { key: "source", label: "Source", type: "source", placeholder: "Paste a link or choose a file" },
  { key: "title", label: "Title", type: "text" },
  { key: "artist", label: "Artist", type: "text" },
];

const COVER_FIELD_SPECIFICATION = { key: "cover", label: "Cover", type: "image" };

const COLOR_FIELD_SPECIFICATIONS = {
  primary: { key: "primary_color", label: "Primary", type: "color", fallback: DEFAULT_TRACK_COLORS.primary },
  secondary: { key: "secondary_color", label: "Secondary", type: "color", fallback: DEFAULT_TRACK_COLORS.secondary },
  accent: { key: "accent_color", label: "Accent", type: "color", fallback: DEFAULT_TRACK_COLORS.accent },
  text: { key: "text_color", label: "Text", type: "color", fallback: DEFAULT_TRACK_COLORS.text },
};

function fieldSpecificationsFor(style) {
  const roles = STYLE_COLOR_ROLES[style] || [];
  const cover = STYLE_USES_COVER[style] === false ? [] : [COVER_FIELD_SPECIFICATION];

  return BASE_FIELD_SPECIFICATIONS.concat(cover, roles.map((role) => COLOR_FIELD_SPECIFICATIONS[role]));
}

export function createEditor(options) {
  const getApi = options.getApi;
  const getStyle = options.getStyle;
  const onEdited = options.onEdited;
  const onResolved = options.onResolved;

  const linkTimers = new Map();
  const pendingResolves = new Set();
  const resolveTokens = new Map();

  function markOverridden(key) {
    const row = document.querySelector(".field[data-field=\"" + key + "\"]");

    const control = row ? row.querySelector(".field-control") : null;
    if (control) control.classList.remove("is-default");

    const revertButton = row ? row.querySelector(".revert-field") : null;
    if (revertButton) revertButton.disabled = false;
  }

  function coverSwatches(track) {
    const cover = effective(track.cover);

    return cover && cover.colors && Array.isArray(cover.colors.swatches) ? cover.colors.swatches : [];
  }

  function beginResolve(trackId) {
    clearTimeout(linkTimers.get(trackId));
    linkTimers.delete(trackId);

    const token = (resolveTokens.get(trackId) || 0) + 1;
    resolveTokens.set(trackId, token);

    return token;
  }

  function isCurrentResolve(trackId, token) {
    return resolveTokens.get(trackId) === token;
  }

  function scheduleLinkResolve(track, link, token) {
    linkTimers.set(
      track.id,
      setTimeout(async () => {
        linkTimers.delete(track.id);

        try {
          await withStatus(
            "Resolving " + link + "…",
            async () => {
              const resolved = await getApi().linkDefaults(link);

              if (isCurrentResolve(track.id, token)) {
                await setSource(track, Object.assign({}, resolved, { kind: "link", url: link }), getApi());
              }
            },
            "That link could not be read. It can still render if the site needs you to sign in."
          );
        } catch (linkFailure) {
        }

        if (!isCurrentResolve(track.id, token)) return;

        pendingResolves.delete(track.id);
        onResolved();
      }, LINK_DEBOUNCE_MILLISECONDS)
    );
  }

  async function acceptLink(track, value) {
    const link = value.trim();
    const token = beginResolve(track.id);

    if (link) {
      pendingResolves.add(track.id);
    } else {
      pendingResolves.delete(track.id);
    }

    markOverridden("source");
    await setSource(track, link ? { kind: "link", url: link } : null, getApi());

    if (!isCurrentResolve(track.id, token)) return;

    if (link) {
      scheduleLinkResolve(track, link, token);
    } else {
      onEdited();
    }
  }

  async function acceptFile(track, file) {
    const token = beginResolve(track.id);
    pendingResolves.add(track.id);

    try {
      await withStatus(
        "Reading " + file.name + "…",
        async () => {
          const resolved = await getApi().fileDefaults(file);

          if (isCurrentResolve(track.id, token)) {
            await setSource(track, Object.assign({}, resolved, { kind: "file", name: file.name }), getApi());
          }
        },
        "That file could not be read."
      );
    } catch (fileFailure) {
    }

    if (!isCurrentResolve(track.id, token)) return;

    pendingResolves.delete(track.id);
    onResolved();
  }

  async function acceptCover(track, file) {
    try {
      await withStatus(
        "Reading " + file.name + "…",
        async () => {
          const ingested = await getApi().coverDefaults(file);

          await setCover(track, ingested, getApi());
        },
        "That image could not be read."
      );
    } catch (coverFailure) {
    }

    onResolved();
  }

  function handlers(track, specification) {
    return {
      suggestions: () => coverSwatches(track),

      onInput: (value) => {
        if (specification.key === "source") {
          acceptLink(track, value);
          return;
        }

        track[specification.key].value = value;
        markOverridden(specification.key);

        onEdited();
      },

      onRevert: specification.key === "source" ? null : async () => {
        try {
          await withStatus("Reverting…", () => revert(track, specification.key, getApi()), "That field could not be reverted.");
        } catch (revertFailure) {
        }

        onResolved();
      },

      onFile: (file) => (specification.key === "source" ? acceptFile(track, file) : acceptCover(track, file)),
    };
  }

  function render(track) {
    closeColorPicker();

    const editor = document.getElementById("editor");
    const hint = document.getElementById("hint");

    hint.hidden = !!track;

    editor.replaceChildren(
      ...(track ? fieldSpecificationsFor(getStyle()).map((specification) => renderField(specification, track[specification.key], handlers(track, specification))) : [])
    );
  }

  function cancelPending(trackId) {
    beginResolve(trackId);
    pendingResolves.delete(trackId);
  }

  function hasPendingResolves() {
    return pendingResolves.size > 0;
  }

  return { render: render, handlers: handlers, cancelPending: cancelPending, hasPendingResolves: hasPendingResolves };
}
