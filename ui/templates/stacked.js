(async function () {
  const BAND_COUNT = window.STYLE_BAND_COUNTS.stacked;

  const BLOCK_ROW_COUNT = 14;
  const BLOCK_HEIGHT_EM = 0.75;
  const BLOCK_GAP_EM = 0.18;
  const SMOOTHING_WINDOW_SECONDS = 0.18;
  const PEAK_LOOKBACK_SECONDS = 1.2;
  const PEAK_FALL_PER_SECOND = 0.9;
  const SUPERSAMPLE = 2;

  function smoothstep(value) {
    return value * value * (3 - 2 * value);
  }

  function litRowCount(value) {
    return Math.round(smoothstep(Math.min(1, value)) * BLOCK_ROW_COUNT);
  }

  const context = await Renderer.createHostedContext({
    bandCount: BAND_COUNT,
    colors: Object.fromEntries(
      window.STYLE_COLOR_ROLES.stacked.map((role) => [role, window.DEFAULT_TRACK_COLORS[role]])
    ),
  });

  const screenElement = document.getElementById("screen");
  const canvas = document.getElementById("eq");
  const canvasContext = canvas.getContext("2d");

  Renderer.createScreen(context);
  Renderer.applyColors(screenElement, context.colors);

  document.getElementById("title").textContent = context.properties.title || "Untitled";
  document.getElementById("artist").textContent = context.properties.artist || "Unknown Artist";

  if (document.fonts) await document.fonts.ready;

  const content = document.getElementById("content");
  const contentStyle = getComputedStyle(content);
  const anchor = parseFloat(getComputedStyle(canvas).fontSize);

  const columnSpan =
    content.clientWidth - parseFloat(contentStyle.paddingLeft) - parseFloat(contentStyle.paddingRight);

  const gap = BLOCK_GAP_EM * anchor;
  const blockWidth = (columnSpan - (context.bandCount - 1) * gap) / context.bandCount;
  const blockHeight = BLOCK_HEIGHT_EM * anchor;
  const columnSlot = blockWidth + gap;
  const rowSlot = blockHeight + gap;

  canvas.width = Math.round(columnSpan);
  canvas.height = Math.round(BLOCK_ROW_COUNT * blockHeight + (BLOCK_ROW_COUNT - 1) * gap);

  const canvasView = Renderer.superSample(canvas, SUPERSAMPLE * context.screen.scale);

  const peakStep = 1 / context.fps;

  function peakRowCountsAt(time) {
    const peaks = new Array(context.bandCount).fill(0);

    for (let offset = 0; offset <= PEAK_LOOKBACK_SECONDS; offset += peakStep) {
      const frame = context.smoothedFrameAt(time - offset, SMOOTHING_WINDOW_SECONDS);
      if (!frame) continue;

      const fallen = offset * PEAK_FALL_PER_SECOND;

      for (let band = 0; band < context.bandCount; band++) {
        peaks[band] = Math.max(peaks[band], (frame[band] || 0) - fallen);
      }
    }

    return peaks.map(litRowCount);
  }

  function drawBlock(column, row) {
    canvasContext.fillRect(
      column * columnSlot,
      canvasView.height - (row + 1) * rowSlot + gap,
      blockWidth,
      blockHeight
    );
  }

  Renderer.start(context, (time) => {
    canvasView.apply(canvasContext);
    canvasContext.clearRect(0, 0, canvasView.width, canvasView.height);

    const frame = context.smoothedFrameAt(time, SMOOTHING_WINDOW_SECONDS);
    const peaks = frame ? peakRowCountsAt(time) : null;

    canvasContext.fillStyle = context.colors.accent;

    for (let band = 0; band < context.bandCount; band++) {
      const column = context.bandCount - 1 - band;
      const lit = frame ? litRowCount(frame[band] || 0) : 0;
      const peak = peaks ? peaks[band] : 0;

      for (let row = 0; row < BLOCK_ROW_COUNT; row++) {
        if (row < lit || (peak > lit && row === peak - 1)) drawBlock(column, row);
      }
    }
  });
})();
