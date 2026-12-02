import argparse
import asyncio
import io
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import compose_track
import numpy
import pytest

ROOT = Path(__file__).resolve().parent.parent
TEMPLATE = ROOT / "ui" / "dist" / "templates" / "minimal.html"
SCRIPT = ROOT / "scripts" / "compose_track.py"


def browsers_directory():
    configured = os.environ.get("PLAYWRIGHT_BROWSERS_PATH")

    if configured and configured != "0":
        return Path(configured)

    if sys.platform == "win32":
        return Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData" / "Local")) / "ms-playwright"

    if sys.platform == "darwin":
        return Path.home() / "Library" / "Caches" / "ms-playwright"

    return Path.home() / ".cache" / "ms-playwright"


def chromium_available():
    directory = browsers_directory()

    if not directory.is_dir():
        return False

    return any(directory.glob("chromium-*")) or any(directory.glob("chromium_headless_shell-*"))


def test_pixel_region_rounds_outward():
    box = {"x": 10.4, "y": 20.6, "width": 100.2, "height": 50.1}

    assert compose_track.pixel_region(box, 1280, 720) == {"x": 10, "y": 20, "width": 101, "height": 51}


def test_pixel_region_clamps_to_screen():
    box = {"x": -30.0, "y": -5.5, "width": 2000.0, "height": 900.0}

    assert compose_track.pixel_region(box, 1280, 720) == {"x": 0, "y": 0, "width": 1280, "height": 720}


def test_pixel_region_applies_margin_before_clamping():
    box = {"x": 100.0, "y": 100.0, "width": 50.0, "height": 20.0}

    assert compose_track.pixel_region(box, 1280, 720, margin=16.0) == {"x": 84, "y": 84, "width": 82, "height": 52}

    edge = {"x": 4.0, "y": 700.0, "width": 50.0, "height": 20.0}

    assert compose_track.pixel_region(edge, 1280, 720, margin=16.0) == {"x": 0, "y": 684, "width": 70, "height": 36}


def test_regions_overlap():
    base = {"x": 0, "y": 0, "width": 100, "height": 100}

    assert compose_track.regions_overlap(base, {"x": 50, "y": 50, "width": 100, "height": 100})
    assert compose_track.regions_overlap({"x": 50, "y": 50, "width": 10, "height": 10}, base)
    assert not compose_track.regions_overlap(base, {"x": 100, "y": 0, "width": 10, "height": 10})
    assert not compose_track.regions_overlap(base, {"x": 0, "y": 100, "width": 10, "height": 10})
    assert not compose_track.regions_overlap(base, {"x": 200, "y": 200, "width": 10, "height": 10})


def test_decode_tile_updates_round_trip():
    tile = compose_track.TILE_SIZE
    region = {"x": 0, "y": 0, "width": tile + 8, "height": tile + 4}
    columns, rows = 2, 2
    generator = numpy.random.default_rng(7)
    first = generator.integers(0, 2**32, size=(region["height"], region["width"]), dtype=numpy.uint32)
    second = first.copy()
    second[tile:, 0:tile] = generator.integers(0, 2**32, size=(4, tile), dtype=numpy.uint32)

    def tile_slices(index):
        row, column = divmod(index, columns)
        y0, x0 = row * tile, column * tile
        return slice(y0, min(region["height"], y0 + tile)), slice(x0, min(region["width"], x0 + tile))

    parts = [numpy.array([columns * rows, *range(columns * rows)], dtype=numpy.uint32)]

    for index in range(columns * rows):
        parts.append(first[tile_slices(index)].ravel())

    parts.append(numpy.array([1, 2], dtype=numpy.uint32))
    parts.append(second[tile_slices(2)].ravel())
    body = numpy.concatenate(parts).tobytes()

    frames = compose_track.decode_tile_updates(body, 2, region)

    assert len(frames) == 2
    assert len(frames[0]) == 4
    assert len(frames[1]) == 1

    canvas = numpy.zeros_like(first)

    for rows_slice, columns_slice, pixels in frames[0]:
        canvas[rows_slice, columns_slice] = pixels

    assert numpy.array_equal(canvas, first)

    for rows_slice, columns_slice, pixels in frames[1]:
        canvas[rows_slice, columns_slice] = pixels

    assert numpy.array_equal(canvas, second)


def test_calibration_grid_moves_only_the_given_axes_nearest_first():
    center = {"x": 10.0, "y": 20.0, "width": 100.0, "height": 50.0, "pad": 0, "error": 7}
    candidates = compose_track.calibration_grid(center, ("width", "height"), 0.5, 1, (0,))

    assert len(candidates) == 9
    assert candidates[0] == {"x": 10.0, "y": 20.0, "width": 100.0, "height": 50.0, "pad": 0}
    assert {(candidate["width"], candidate["height"]) for candidate in candidates} == {
        (width, height) for width in (99.5, 100.0, 100.5) for height in (49.5, 50.0, 50.5)
    }
    assert all(candidate["x"] == 10.0 and candidate["y"] == 20.0 for candidate in candidates)
    assert [abs(candidate["width"] - 100) + abs(candidate["height"] - 50) for candidate in candidates] == sorted(
        abs(candidate["width"] - 100) + abs(candidate["height"] - 50) for candidate in candidates
    )


def test_calibration_grid_repeats_the_grid_for_each_pad_in_order():
    center = {"x": 0.0, "y": 0.0, "width": 10.0, "height": 10.0, "pad": 0}
    candidates = compose_track.calibration_grid(center, ("x", "y"), 0.25, 1, (0, 4))

    assert len(candidates) == 18
    assert [candidate["pad"] for candidate in candidates] == [0] * 9 + [4] * 9
    assert candidates[9] == {"x": 0.0, "y": 0.0, "width": 10.0, "height": 10.0, "pad": 4}


def test_calibration_times_pick_the_loudest_frame_of_each_third():
    frames = [[0.1, 0.1]] * 30
    frames[4] = [0.9, 0.9]
    frames[17] = [0.5, 0.6]
    frames[29] = [1.0, 1.0]
    spectrum = {"frames": frames, "frame_rate": 10}

    assert compose_track.calibration_times(spectrum, 2.9) == [0.4, 1.7, 2.9]


def test_calibration_times_skip_a_silent_middle():
    frames = [[0.2, 0.3]] * 10 + [[0.0, 0.0]] * 10 + [[0.1, 0.4]] * 10
    frames[3] = [0.8, 0.7]
    frames[26] = [0.6, 0.9]
    spectrum = {"frames": frames, "frame_rate": 10}

    assert compose_track.calibration_times(spectrum, 2.9) == [0.3, 2.6]


def test_calibration_times_fall_back_to_the_middle():
    silent = {"frames": [[0.0, 0.0]] * 30, "frame_rate": 10}

    assert compose_track.calibration_times(silent, 3.0) == [1.5]
    assert compose_track.calibration_times(None, 3.0) == [1.5]
    assert compose_track.calibration_times({"frames": [], "frame_rate": 30}, 4.0) == [2.0]


def test_calibration_times_stay_inside_the_clip():
    spectrum = {"frames": [[0.0]] * 9 + [[1.0]], "frame_rate": 10}

    assert compose_track.calibration_times(spectrum, 0.8, count=1) == [0.8]


def test_choose_fit_takes_the_lowest_error_and_prefers_no_pad_on_ties():
    plain = {"x": 0.0, "y": 0.0, "width": 10.0, "height": 10.0, "pad": 0}
    padded = {**plain, "pad": 4}

    assert compose_track.choose_fit([(plain, 9), (padded, 3)]) == (padded, 3)
    assert compose_track.choose_fit([(padded, 5), (plain, 5)]) == (plain, 5)


def test_color_matrix_for():
    assert compose_track.color_matrix_for(720) == "bt709"
    assert compose_track.color_matrix_for(1080) == "bt709"
    assert compose_track.color_matrix_for(480) == "smpte170m"


def test_build_bootstrap():
    props = {"title": "Song", "track_index": 0}
    script = compose_track.build_bootstrap(props, 12.5)

    assert json.dumps(props) in script
    assert "window.__renderer.duration = 12.5;" in script
    assert "window.__renderer.rendered = () => {};" in script


def compose_arguments(html, output, duration):
    return [
        "--html", str(html), "--fps", "30", "--duration", str(duration),
        "--width", "1280", "--height", "720", "--output", str(output),
    ]


def test_main_reads_utf8_props_and_creates_output_folder(tmp_path, monkeypatch):
    received = {}

    async def fake_compose(arguments, props):
        received["props"] = props
        Path(arguments.output).write_bytes(b"")

    output = tmp_path / "missing" / "노래.mp4"
    props = {"title": "노래", "artist": "가수"}
    stdin = io.TextIOWrapper(io.BytesIO(json.dumps(props, ensure_ascii=False).encode("utf-8")), encoding="cp1252")
    stdout = io.TextIOWrapper(io.BytesIO(), encoding="cp1252")
    monkeypatch.setattr(compose_track, "compose", fake_compose)
    monkeypatch.setattr(sys, "stdin", stdin)
    monkeypatch.setattr(sys, "stdout", stdout)
    monkeypatch.setattr(sys, "argv", ["compose_track.py", *compose_arguments("page.html", output, 1)])

    compose_track.main()

    assert received["props"] == props
    assert output.parent.is_dir()
    assert stdout.buffer.getvalue().decode("utf-8") == f"{output.resolve()}\n"


def test_main_removes_partial_output_on_failure(tmp_path, monkeypatch):
    async def failing_compose(arguments, props):
        Path(arguments.output).write_bytes(b"partial")
        raise RuntimeError("ffmpeg exited with code 1")

    output = tmp_path / "clip.mp4"
    monkeypatch.setattr(compose_track, "compose", failing_compose)
    monkeypatch.setattr(sys, "stdin", io.TextIOWrapper(io.BytesIO(b"{}")))
    monkeypatch.setattr(sys, "argv", ["compose_track.py", *compose_arguments("page.html", output, 1)])

    with pytest.raises(RuntimeError, match="ffmpeg exited"):
        compose_track.main()

    assert not output.exists()


def test_sweep_stale_clips_removes_only_old_mp4(tmp_path):
    now = 1_000_000.0
    old_clip = tmp_path / "old.mp4"
    fresh_clip = tmp_path / "fresh.mp4"
    old_other = tmp_path / "old.flac"

    for path, age in [(old_clip, 90_000), (fresh_clip, 10), (old_other, 90_000)]:
        path.write_bytes(b"")
        os.utime(path, (now - age, now - age))

    compose_track.sweep_stale_clips(tmp_path, 86_400, now)

    assert not old_clip.exists()
    assert fresh_clip.exists()
    assert old_other.exists()


def test_main_sweeps_stale_clips_only_when_asked(tmp_path, monkeypatch):
    async def fake_compose(arguments, props):
        Path(arguments.output).write_bytes(b"")

    stale = tmp_path / "stale.mp4"
    stale.write_bytes(b"")
    os.utime(stale, (0, 0))
    monkeypatch.setattr(compose_track, "compose", fake_compose)
    arguments = ["compose_track.py", *compose_arguments("page.html", tmp_path / "clip.mp4", 1)]

    for extra, expected in [([], True), (["--stale-after", "86400"], False)]:
        monkeypatch.setattr(sys, "stdin", io.TextIOWrapper(io.BytesIO(b"{}")))
        monkeypatch.setattr(sys, "stdout", io.TextIOWrapper(io.BytesIO()))
        monkeypatch.setattr(sys, "argv", arguments + extra)
        compose_track.main()
        assert stale.exists() is expected


def fixture_props():
    return {
        "title": "Fixture Title",
        "artist": "Fixture Artist",
        "track_index": 0,
        "cover": None,
        "colors": {"primary": "#1a1a2e", "secondary": "#16213e", "accent": "#e94560", "text": "#ffffff"},
        "spectrum": {
            "frames": [[((frame + band) % 10) / 10 for band in range(10)] for frame in range(60)],
            "frame_rate": 30,
            "band_count": 10,
            "duration": 2,
        },
        "width": 1280,
        "height": 720,
    }


def run_compose_track(tmp_path, style, output="out.mp4", duration=1):
    return subprocess.run(
        [
            sys.executable, "-B", str(SCRIPT),
            *compose_arguments(ROOT / "ui" / "dist" / "templates" / f"{style}.html", tmp_path / output, duration),
        ],
        input=json.dumps(fixture_props()),
        capture_output=True,
        text=True,
        timeout=300,
        check=False,
    )


@pytest.mark.skipif(not TEMPLATE.exists(), reason="ui/dist/templates/minimal.html is not built")
@pytest.mark.skipif(shutil.which("ffmpeg") is None or shutil.which("ffprobe") is None, reason="ffmpeg is missing")
@pytest.mark.skipif(not chromium_available(), reason="Chromium is not installed")
def test_compose_track_renders_video_only_mp4(tmp_path):
    output = tmp_path / "out.mp4"
    result = run_compose_track(tmp_path, "minimal", duration=2)

    assert result.returncode == 0, result.stderr
    assert result.stdout.strip().endswith(str(output.resolve()))

    probe = subprocess.run(
        [
            "ffprobe", "-v", "error", "-count_frames",
            "-show_entries", "stream=codec_type,nb_read_frames",
            "-of", "json", str(output),
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    streams = json.loads(probe.stdout)["streams"]

    assert [stream["codec_type"] for stream in streams] == ["video"]
    assert int(streams[0]["nb_read_frames"]) == 60


def test_lookahead_rejects_out_of_order_items():
    async def scenario():
        async def produce(item):
            return item

        lookahead = compose_track.Lookahead([0, 15, 30], produce, 2)
        assert await lookahead.take(15) == 15

        with pytest.raises(ValueError, match="out of order"):
            await lookahead.take(0)

        lookahead.cancel()

    asyncio.run(scenario())


def test_compose_rejects_a_clip_without_frames():
    arguments = argparse.Namespace(duration=0.01, fps=30.0)

    with pytest.raises(RuntimeError, match="no frames"):
        asyncio.run(compose_track.compose(arguments, {}))


def test_encoder_failure_keeps_the_last_ten_lines_of_ffmpeg_stderr():
    message = "\n".join(f"line {number}" for number in range(30))
    error = compose_track.encoder_failure(1, message)

    assert "code 1" in str(error)
    assert "line 29" in str(error)
    assert "line 19" not in str(error)


@pytest.mark.skipif(not TEMPLATE.exists(), reason="ui/dist/templates/minimal.html is not built")
@pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg is missing")
@pytest.mark.skipif(not chromium_available(), reason="Chromium is not installed")
def test_compose_track_reports_the_reason_ffmpeg_failed(tmp_path):
    result = run_compose_track(tmp_path, "minimal", output="out.unknownext")

    assert result.returncode != 0
    assert "ffmpeg exited with code" in result.stderr
    assert "Unable to choose an output format" in result.stderr
    assert not (tmp_path / "out.unknownext").exists()


@pytest.mark.skipif(not (ROOT / "ui" / "dist" / "templates" / "orbit.html").exists(), reason="orbit template is not built")
@pytest.mark.skipif(shutil.which("ffmpeg") is None or shutil.which("ffprobe") is None, reason="ffmpeg is missing")
@pytest.mark.skipif(not chromium_available(), reason="Chromium is not installed")
def test_compose_track_renders_an_orbit_clip_with_progress(tmp_path):
    result = run_compose_track(tmp_path, "orbit")

    assert result.returncode == 0, result.stderr
    assert "progress patches:" in result.stderr

    probe = subprocess.run(
        ["ffprobe", "-v", "error", "-count_frames", "-select_streams", "v:0", "-show_entries", "stream=nb_read_frames", "-of", "json", str(tmp_path / "out.mp4")],
        capture_output=True,
        text=True,
        check=True,
    )

    assert int(json.loads(probe.stdout)["streams"][0]["nb_read_frames"]) == 30
