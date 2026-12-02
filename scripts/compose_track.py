import argparse
import asyncio
import base64
import contextlib
import io
import json
import math
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from time import perf_counter
from time import time as epoch_seconds

import numpy
from PIL import Image
from playwright.async_api import async_playwright

BATCH_SIZE = 15
TILE_SIZE = 32
ORIGIN_PASSES = [
    (("x", "y"), 0.25, 4),
    (("x", "y"), 1 / 16, 2),
    (("x", "y"), 1 / 64, 2),
]
SIZE_PASSES = [
    (("width", "height"), 0.125, 4),
    (("width", "height"), 1 / 32, 2),
    (("width", "height"), 1 / 64, 1),
]
FINAL_PASSES = [
    (("x", "y"), 1 / 64, 1),
]
CALIBRATION_FRAMES = 3
EDGE_THRESHOLD = 4
EDGE_REACH = 3
CANVAS_PAD = 4
PLACEMENT_KEYS = ("x", "y", "width", "height", "pad")
PATCH_LOOKAHEAD = 64

READ_LAYOUT_SCRIPT = """
() => {
  const box = (element) => {
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  };
  const elapsed = document.getElementById("elapsed");
  return {
    canvas: box(document.querySelector("#screen canvas")),
    progress: box(document.getElementById("progress")),
    track: box(elapsed && elapsed.parentElement),
    rem: parseFloat(getComputedStyle(document.documentElement).fontSize),
  };
}
"""

CLEAR_CANVAS_SCRIPT = """
() => {
  const canvas = document.querySelector("#screen canvas");
  const context = canvas.getContext("2d");
  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.restore();
}
"""

READ_PROGRESS_TEXTS_SCRIPT = """
(times) => {
  const progress = document.getElementById("progress");
  return times.map((time) => {
    window.render(time);
    return progress.textContent;
  });
}
"""

PREPARE_CANVAS_SCRIPT = """
async ({ region, background, pad }) => {
  const source = document.querySelector("#screen canvas");
  const target = document.createElement("canvas");
  const padded = document.createElement("canvas");
  target.width = region.width;
  target.height = region.height;
  padded.width = source.width + 2 * pad;
  padded.height = source.height + 2 * pad;

  const context = target.getContext("2d", { willReadFrequently: true });
  const paddedContext = padded.getContext("2d");
  const backdrop = await createImageBitmap(await (await fetch(background)).blob());

  window.__composer = {
    context: context,
    draw: (placement, image = source) => {
      const scaleX = placement.width / source.width;
      const scaleY = placement.height / source.height;

      context.drawImage(backdrop, 0, 0);

      if (!placement.pad) {
        context.drawImage(image, placement.x - region.x, placement.y - region.y, placement.width, placement.height);
        return;
      }

      paddedContext.clearRect(0, 0, padded.width, padded.height);
      paddedContext.drawImage(image, pad, pad);
      context.drawImage(
        padded,
        placement.x - region.x - pad * scaleX,
        placement.y - region.y - pad * scaleY,
        placement.width + 2 * pad * scaleX,
        placement.height + 2 * pad * scaleY,
      );
    },
  };
}
"""

PREPARE_CALIBRATION_SCRIPT = """
async ({ region, samples, threshold, reach }) => {
  const source = document.querySelector("#screen canvas");
  const { context } = window.__composer;
  const entries = [];

  for (const sample of samples) {
    window.render(sample.time);

    const snapshot = document.createElement("canvas");
    snapshot.width = source.width;
    snapshot.height = source.height;
    snapshot.getContext("2d").drawImage(source, 0, 0);

    const bitmap = await createImageBitmap(await (await fetch(sample.truth)).blob());
    context.clearRect(0, 0, region.width, region.height);
    context.drawImage(bitmap, 0, 0);

    const expected = context.getImageData(0, 0, region.width, region.height).data;
    entries.push({ snapshot: snapshot, expected: expected, offsets: edgeOffsets(expected, region.width, region.height) });
  }

  window.__composer.calibration = entries;

  function edgeOffsets(pixels, width, height) {
    const edges = new Uint8Array(width * height);
    const differs = (first, second) => Math.abs(pixels[first] - pixels[second]) > threshold
      || Math.abs(pixels[first + 1] - pixels[second + 1]) > threshold
      || Math.abs(pixels[first + 2] - pixels[second + 2]) > threshold;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const index = y * width + x;

        if (x + 1 < width && differs(index * 4, (index + 1) * 4)) edges[index] = edges[index + 1] = 1;
        if (y + 1 < height && differs(index * 4, (index + width) * 4)) edges[index] = edges[index + width] = 1;
      }
    }

    const across = new Uint8Array(width * height);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (!edges[y * width + x]) continue;

        for (let near = Math.max(0, x - reach); near <= Math.min(width - 1, x + reach); near++) across[y * width + near] = 1;
      }
    }

    const offsets = [];

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let marked = false;

        for (let near = Math.max(0, y - reach); near <= Math.min(height - 1, y + reach) && !marked; near++) marked = across[near * width + x] === 1;

        if (marked) offsets.push((y * width + x) * 4);
      }
    }

    if (offsets.length === 0) {
      for (let index = 0; index < width * height; index++) offsets.push(index * 4);
    }

    return Int32Array.from(offsets);
  }
}
"""

CALIBRATE_CANVAS_SCRIPT = """
({ region, candidates }) => {
  const { context, draw, calibration } = window.__composer;
  let best = null;

  for (const candidate of candidates) {
    let error = 0;

    for (const { snapshot, expected, offsets } of calibration) {
      draw(candidate, snapshot);

      const actual = context.getImageData(0, 0, region.width, region.height).data;

      for (const index of offsets) {
        error += Math.abs(actual[index] - expected[index])
          + Math.abs(actual[index + 1] - expected[index + 1])
          + Math.abs(actual[index + 2] - expected[index + 2]);

        if (best && error >= best.error) break;
      }

      if (best && error >= best.error) break;
    }

    if (!best || error < best.error) best = { ...candidate, error: error };
  }

  return best;
}
"""

READ_CANVAS_BATCH_SCRIPT = """
async ({ times, region, url, tile, placement }) => {
  const { context, draw } = window.__composer;
  const width = region.width;
  const height = region.height;
  const columns = Math.ceil(width / tile);
  const rows = Math.ceil(height / tile);
  const parts = [];
  let previous = null;

  function tileChanged(pixels, x0, x1, y0, y1) {
    for (let y = y0; y < y1; y++) {
      for (let offset = y * width + x0, end = y * width + x1; offset < end; offset++) {
        if (pixels[offset] !== previous[offset]) return true;
      }
    }

    return false;
  }

  times.forEach((time) => {
    window.render(time);
    draw(placement);

    const pixels = new Uint32Array(context.getImageData(0, 0, width, height).data.buffer);
    const changed = [];
    const payload = [];

    for (let row = 0; row < rows; row++) {
      const y0 = row * tile;
      const y1 = Math.min(height, y0 + tile);

      for (let column = 0; column < columns; column++) {
        const x0 = column * tile;
        const x1 = Math.min(width, x0 + tile);

        if (previous && !tileChanged(pixels, x0, x1, y0, y1)) continue;

        changed.push(row * columns + column);

        for (let y = y0; y < y1; y++) payload.push(pixels.subarray(y * width + x0, y * width + x1));
      }
    }

    parts.push(Uint32Array.of(changed.length, ...changed), ...payload);
    previous = pixels;
  });

  await fetch(url, { method: "POST", mode: "no-cors", body: new Blob(parts) });
}
"""

SET_PROGRESS_SCRIPT = """
({ time, fraction }) => {
  window.render(time);
  document.getElementById("elapsed").style.width = (fraction * 100).toFixed(6) + "%";
}
"""


class BatchReceiver(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"]))

        with self.server.condition:
            self.server.bodies[self.path] = body
            self.server.condition.notify_all()

        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def log_message(self, format, *args):
        pass


def parse_arguments():
    parser = argparse.ArgumentParser()
    parser.add_argument("--html", required=True)
    parser.add_argument("--fps", type=float, required=True)
    parser.add_argument("--duration", type=float, required=True)
    parser.add_argument("--width", type=int, required=True)
    parser.add_argument("--height", type=int, required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--quality", type=int, default=17)
    parser.add_argument("--canvas-workers", type=int, default=2)
    parser.add_argument("--patch-workers", type=int, default=4)
    parser.add_argument("--ffmpeg", default="ffmpeg")
    parser.add_argument("--stale-after", type=float)
    return parser.parse_args()


def build_bootstrap(props, duration):
    return "".join([
        "window.__renderer = window.__renderer || {};",
        f"window.__renderer.duration = {json.dumps(duration)};",
        "window.__renderer.rendered = () => {};",
        f"window.__renderer.props = {json.dumps(props)};",
    ])


def start_receiver():
    receiver = ThreadingHTTPServer(("127.0.0.1", 0), BatchReceiver)
    receiver.bodies = {}
    receiver.condition = threading.Condition()
    threading.Thread(target=receiver.serve_forever, daemon=True).start()
    return receiver


def take_body(receiver, path):
    with receiver.condition:
        if not receiver.condition.wait_for(lambda: path in receiver.bodies, timeout=60):
            raise TimeoutError(f"No batch received for {path}")

        return receiver.bodies.pop(path)


def pixel_region(box, width, height, margin=0.0):
    left = max(0, math.floor(box["x"] - margin))
    top = max(0, math.floor(box["y"] - margin))
    right = min(width, math.ceil(box["x"] + box["width"] + margin))
    bottom = min(height, math.ceil(box["y"] + box["height"] + margin))
    return {"x": left, "y": top, "width": right - left, "height": bottom - top}


def regions_overlap(first, second):
    return (
        first["x"] < second["x"] + second["width"]
        and second["x"] < first["x"] + first["width"]
        and first["y"] < second["y"] + second["height"]
        and second["y"] < first["y"] + first["height"]
    )


def calibration_times(spectrum, last_time, count=CALIBRATION_FRAMES):
    frames = (spectrum or {}).get("frames") or []
    rate = (spectrum or {}).get("frame_rate") or 0

    if not frames or not rate:
        return [last_time / 2]

    energies = [sum(frame) for frame in frames]
    chosen = []

    for segment in range(count):
        start = segment * len(frames) // count
        end = (segment + 1) * len(frames) // count

        if end <= start:
            continue

        index = max(range(start, end), key=lambda position: energies[position])

        if energies[index] > 0:
            chosen.append(index)

    if not chosen:
        return [last_time / 2]

    return [min(index / rate, last_time) for index in chosen]


def choose_fit(fits):
    return min(fits, key=lambda fit: (fit[1], fit[0]["pad"]))


def calibration_grid(center, axes, step, span, pads):
    offsets = sorted(
        ((column, row) for row in range(-span, span + 1) for column in range(-span, span + 1)),
        key=lambda offset: (abs(offset[0]) + abs(offset[1]), offset[1], offset[0]),
    )
    candidates = []

    for pad in pads:
        for column, row in offsets:
            candidate = {key: center[key] for key in PLACEMENT_KEYS}
            candidate[axes[0]] += column * step
            candidate[axes[1]] += row * step
            candidate["pad"] = pad
            candidates.append(candidate)

    return candidates


def region_slice(region):
    return (slice(region["y"], region["y"] + region["height"]), slice(region["x"], region["x"] + region["width"]))


def decode_tile_updates(body, frame_count, region):
    words = numpy.frombuffer(body, dtype=numpy.uint32)
    width, height = region["width"], region["height"]
    columns = math.ceil(width / TILE_SIZE)
    offset = 0
    frames = []

    for _ in range(frame_count):
        count = int(words[offset])
        indices = words[offset + 1:offset + 1 + count]
        offset += 1 + count
        updates = []

        for index in indices:
            row, column = divmod(int(index), columns)
            y0, x0 = row * TILE_SIZE, column * TILE_SIZE
            y1, x1 = min(height, y0 + TILE_SIZE), min(width, x0 + TILE_SIZE)
            size = (y1 - y0) * (x1 - x0)
            updates.append((slice(y0, y1), slice(x0, x1), words[offset:offset + size].reshape(y1 - y0, x1 - x0)))
            offset += size

        frames.append(updates)

    return frames


def decode_png(data):
    return numpy.asarray(Image.open(io.BytesIO(data)).convert("RGBA"))


def png_data_url(data):
    return "data:image/png;base64," + base64.b64encode(data).decode("ascii")


def encode_png_data_url(pixels):
    stream = io.BytesIO()
    Image.fromarray(pixels).save(stream, format="PNG")
    return png_data_url(stream.getvalue())


def color_matrix_for(height):
    return "bt709" if height >= 720 else "smpte170m"


def open_encoder(arguments):
    matrix = color_matrix_for(arguments.height)
    filters = ",".join([
        "pad=ceil(iw/2)*2:ceil(ih/2)*2:color=black",
        f"scale=out_color_matrix={matrix}:out_range=tv",
        "format=yuv420p",
        f"setparams=color_primaries={matrix}:color_trc={matrix}:colorspace={matrix}:range=tv",
    ])
    command = [
        arguments.ffmpeg, "-hide_banner", "-loglevel", "error", "-y",
        "-f", "rawvideo", "-pix_fmt", "rgba",
        "-s", f"{arguments.width}x{arguments.height}",
        "-framerate", str(arguments.fps), "-i", "pipe:0",
        "-c:v", "libx264", "-crf", str(arguments.quality), "-pix_fmt", "yuv420p",
        "-vf", filters,
        "-color_primaries", matrix, "-color_trc", matrix, "-colorspace", matrix, "-color_range", "tv",
        arguments.output,
    ]
    return subprocess.Popen(command, stdin=subprocess.PIPE, stderr=subprocess.PIPE)


def finish_encoder(encoder, timeout=30):
    with contextlib.suppress(OSError):
        encoder.stdin.close()

    try:
        _, message = encoder.communicate(timeout=timeout)
    except subprocess.TimeoutExpired:
        encoder.kill()
        _, message = encoder.communicate()

    return encoder.returncode, message.decode("utf-8", errors="replace")


def encoder_failure(code, message):
    tail = "\n".join(message.strip().splitlines()[-10:])
    return RuntimeError(f"ffmpeg exited with code {code}: {tail}")


async def open_page(browser, arguments, props):
    context = await browser.new_context(viewport={"width": arguments.width, "height": arguments.height})
    page = await context.new_page()
    await page.add_init_script(build_bootstrap(props, arguments.duration))
    await page.goto(Path(arguments.html).resolve().as_uri())
    await page.wait_for_function("window.__renderer && window.__renderer.ready === true", timeout=60000)
    return page


class PagePool:
    def __init__(self, pages):
        self.queue = asyncio.Queue()

        for page in pages:
            self.queue.put_nowait(page)

    async def run(self, action, value):
        page = await self.queue.get()

        try:
            return await action(page, value)
        finally:
            self.queue.put_nowait(page)


class Lookahead:
    def __init__(self, order, produce, depth):
        self.order = order
        self.produce = produce
        self.depth = depth
        self.tasks = {}
        self.position = 0
        self.scheduled = 0

    async def take(self, item):
        while self.position < len(self.order) and self.order[self.position] != item:
            self.tasks.pop(self.order[self.position], None)
            self.position += 1

        if self.position >= len(self.order):
            raise ValueError(f"Lookahead item {item!r} is out of order")

        limit = min(len(self.order), self.position + self.depth)

        while self.scheduled < limit:
            scheduled_item = self.order[self.scheduled]
            self.tasks[scheduled_item] = asyncio.create_task(self.produce(scheduled_item))
            self.scheduled += 1

        return await self.tasks[item]

    def cancel(self):
        for task in self.tasks.values():
            task.cancel()


async def compose(arguments, props):
    frame_count = int(arguments.duration * arguments.fps + 0.5)

    if frame_count < 1:
        raise RuntimeError(f"Duration {arguments.duration}s at {arguments.fps} fps yields no frames")

    times = [index / arguments.fps for index in range(frame_count)]
    receiver = start_receiver()
    receiver_url = f"http://127.0.0.1:{receiver.server_address[1]}"

    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(headless=True)
        encoder = None
        lookaheads = []
        encoder_finished = False
        code, message = 0, ""

        try:
            page = await open_page(browser, arguments, props)
            layout = await page.evaluate(READ_LAYOUT_SCRIPT)

            if layout["canvas"] is None:
                raise RuntimeError("Template has no canvas inside #screen")

            canvas_region = pixel_region(layout["canvas"], arguments.width, arguments.height)
            progress_region = None

            if layout["progress"] is not None and layout["track"] is not None:
                progress_region = pixel_region(layout["progress"], arguments.width, arguments.height, layout["rem"])

                if regions_overlap(canvas_region, progress_region):
                    raise RuntimeError("Canvas and progress regions overlap")

            await page.evaluate(CLEAR_CANVAS_SCRIPT)
            frame = decode_png(await page.screenshot(type="png")).copy()
            canvas_slice = region_slice(canvas_region)
            canvas_pixels = frame[canvas_slice].view(numpy.uint32)[..., 0]
            canvas_setup = {"region": canvas_region, "background": encode_png_data_url(frame[canvas_slice]), "pad": CANVAS_PAD}
            canvas_pages = [page] + list(await asyncio.gather(*[
                open_page(browser, arguments, props) for _ in range(max(0, arguments.canvas_workers - 1))
            ]))
            await asyncio.gather(*[canvas_page.evaluate(PREPARE_CANVAS_SCRIPT, canvas_setup) for canvas_page in canvas_pages])
            canvas_pool = PagePool(canvas_pages)
            calibration_started = perf_counter()
            sample_times = calibration_times(props.get("spectrum"), times[-1])
            samples = []

            for time in sample_times:
                await page.evaluate("(time) => window.render(time)", time)
                truth = await page.screenshot(type="png", clip=canvas_region)
                samples.append({"time": time, "truth": png_data_url(truth)})

            await page.evaluate(
                PREPARE_CALIBRATION_SCRIPT,
                {"region": canvas_region, "samples": samples, "threshold": EDGE_THRESHOLD, "reach": EDGE_REACH},
            )

            async def refine(start, passes):
                best = None

                for axes, step, span in passes:
                    best = await page.evaluate(
                        CALIBRATE_CANVAS_SCRIPT,
                        {"region": canvas_region, "candidates": calibration_grid(start, axes, step, span, (start["pad"],))},
                    )
                    start = {key: best[key] for key in PLACEMENT_KEYS}

                return start, best["error"]

            fits = [await refine({**layout["canvas"], "pad": pad}, ORIGIN_PASSES) for pad in (0, CANVAS_PAD)]
            placement, calibration_error = choose_fit(fits)
            placement, calibration_error = await refine(placement, SIZE_PASSES)
            placement, calibration_error = await refine(placement, FINAL_PASSES)
            calibration_seconds = perf_counter() - calibration_started

            async def read_canvas_batch(canvas_page, start):
                batch_times = times[start:start + BATCH_SIZE]
                path = f"/batch/{start}"
                await canvas_page.evaluate(
                    READ_CANVAS_BATCH_SCRIPT,
                    {"times": batch_times, "region": canvas_region, "url": receiver_url + path, "tile": TILE_SIZE, "placement": placement},
                )
                body = await asyncio.to_thread(take_body, receiver, path)
                return decode_tile_updates(body, len(batch_times), canvas_region)

            batch_starts = list(range(0, frame_count, BATCH_SIZE))
            batches = Lookahead(batch_starts, lambda start: canvas_pool.run(read_canvas_batch, start), len(canvas_pages) + 1)
            lookaheads.append(batches)
            patches = None
            keys = []
            progress_slice = None

            if progress_region is not None:
                track_width = layout["track"]["width"]
                texts = await page.evaluate(READ_PROGRESS_TEXTS_SCRIPT, times)
                keys = [
                    (round(min(1.0, time / arguments.duration) * track_width), text)
                    for time, text in zip(times, texts)
                ]
                first_times = {}

                for key, time in zip(keys, times):
                    first_times.setdefault(key, time)

                async def capture_patch(patch_page, key):
                    await patch_page.evaluate(SET_PROGRESS_SCRIPT, {"time": first_times[key], "fraction": key[0] / track_width})
                    return decode_png(await patch_page.screenshot(type="png", clip=progress_region))

                patch_pool = PagePool(await asyncio.gather(*[
                    open_page(browser, arguments, props) for _ in range(max(1, arguments.patch_workers))
                ]))
                patches = Lookahead(list(first_times), lambda key: patch_pool.run(capture_patch, key), PATCH_LOOKAHEAD)
                lookaheads.append(patches)
                progress_slice = region_slice(progress_region)

            encoder = open_encoder(arguments)

            for start in batch_starts:
                updates = await batches.take(start)

                for index in range(len(updates)):
                    for rows, columns, pixels in updates[index]:
                        canvas_pixels[rows, columns] = pixels

                    if patches is not None:
                        frame[progress_slice] = await patches.take(keys[start + index])

                    try:
                        await asyncio.to_thread(encoder.stdin.write, memoryview(frame))
                    except OSError:
                        code, message = await asyncio.to_thread(finish_encoder, encoder)
                        encoder_finished = True
                        raise encoder_failure(code, message)
        finally:
            for lookahead in lookaheads:
                lookahead.cancel()

            if encoder is not None and not encoder_finished:
                code, message = await asyncio.to_thread(finish_encoder, encoder)

            await browser.close()
            receiver.shutdown()
            receiver.server_close()

        if code != 0:
            raise encoder_failure(code, message)

        print(
            f"progress patches: {len(set(keys))}, canvas placement: {placement}, calibration error: {calibration_error}, "
            f"calibration times: {[round(time, 3) for time in sample_times]}, calibration seconds: {calibration_seconds:.2f}",
            file=sys.stderr,
        )


def sweep_stale_clips(folder, max_age, now):
    for path in folder.glob("*.mp4"):
        with contextlib.suppress(OSError):
            if now - path.stat().st_mtime > max_age:
                path.unlink()


def main():
    arguments = parse_arguments()
    props = json.loads(sys.stdin.buffer.read().decode("utf-8"))
    output = Path(arguments.output)
    output.parent.mkdir(parents=True, exist_ok=True)

    if arguments.stale_after is not None:
        sweep_stale_clips(output.parent, arguments.stale_after, epoch_seconds())

    try:
        asyncio.run(compose(arguments, props))
    except BaseException:
        output.unlink(missing_ok=True)
        raise

    sys.stdout.buffer.write(f"{output.resolve()}\n".encode())
    sys.stdout.buffer.flush()


if __name__ == "__main__":
    main()
