if (!window.STYLE_USES_COVER) {
  throw new Error("templates/cover-usage.js must be loaded before any module that imports src/cover-usage.js");
}

export const STYLE_USES_COVER = window.STYLE_USES_COVER;
