import math

import numpy
import pytest
import validate_compose


def test_mean_squared_error_and_psnr():
    first = numpy.zeros((2, 2, 3), dtype=numpy.uint8)
    second = numpy.full((2, 2, 3), 10, dtype=numpy.uint8)

    assert validate_compose.mean_squared_error(first, second) == 100.0
    assert validate_compose.psnr_from_error(100.0) == pytest.approx(10 * math.log10(255 ** 2 / 100))
    assert validate_compose.psnr_from_error(0.0) == math.inf


def test_mean_squared_error_does_not_wrap_uint8():
    first = numpy.array([[[0]]], dtype=numpy.uint8)
    second = numpy.array([[[255]]], dtype=numpy.uint8)

    assert validate_compose.mean_squared_error(first, second) == 255.0 ** 2


def test_pooled_psnr_averages_errors_before_the_log():
    assert validate_compose.pooled_psnr([100.0, 300.0]) == pytest.approx(validate_compose.psnr_from_error(200.0))


def test_sample_indices_spread_inside_the_clip():
    assert validate_compose.sample_indices(3598, 12) == [149, 449, 749, 1049, 1349, 1649, 1948, 2248, 2548, 2848, 3148, 3448]
    assert validate_compose.sample_indices(10, 2) == [2, 7]


def test_wait_for_memory_waits_then_gives_up():
    readings = iter([1, 1, 5])
    sleeps = []

    assert validate_compose.wait_for_memory(2, 600, lambda: next(readings), sleeps.append, 10)
    assert sleeps == [10, 10]

    sleeps.clear()
    assert not validate_compose.wait_for_memory(2, 30, lambda: 1, sleeps.append, 10)
    assert sleeps == [10, 10, 10]


def test_silence_middle_trims_and_zeroes_the_middle_third():
    spectrum = {"frames": [[1.0, 2.0]] * 40, "frame_rate": 10, "band_count": 2, "duration": 4.0}
    silenced = validate_compose.silence_middle(spectrum, 3.0)

    assert len(silenced["frames"]) == 30
    assert silenced["duration"] == 3.0
    assert silenced["frame_count"] == 30
    assert silenced["frames"][9] == [1.0, 2.0]
    assert all(frame == [0.0, 0.0] for frame in silenced["frames"][10:20])
    assert silenced["frames"][20] == [1.0, 2.0]
    assert spectrum["frames"][15] == [1.0, 2.0]


def test_drop_stored_verdicts():
    results = {"cells": {"minimal-1280x720": {"passes": False, "style": "minimal"}}}

    assert validate_compose.drop_stored_verdicts(results) == {"cells": {"minimal-1280x720": {"style": "minimal"}}}


def test_format_report_handles_concurrency_without_prepare():
    results = {
        "cells": {},
        "concurrency": {
            "resolution": "1280x720",
            "wall_seconds": 1.0,
            "peak_children_mb": 1,
            "peak_total_mb": 2,
            "tracks": [{"style": "orbit", "success": True, "compose_seconds": 1.0, "seconds": 1.5, "probe": {"video": {"frames": 3}}, "peak_tree_mb": 1}],
        },
    }

    assert "| orbit | 1280x720 | yes | 1.0 / 1.5 s | n/a | 3 | 1 MB |" in validate_compose.format_report(results)


def test_format_report_scores_compose_against_truth_only():
    score = {"full": 40.0, "canvas": 45.0, "full_min": 39.0, "canvas_min": 44.0}
    clip = {"video": {"frames": 300}, "audio": {"duration": 10.0}}
    cell = {
        "style": "minimal",
        "resolution": "1280x720",
        "duration": 10.0,
        "expected_frames": 300,
        "compose": {
            "fidelity": score, "probe": clip, "clip": clip,
            "seconds": 5.0, "compose_seconds": 4.0, "mux_seconds": 1.0, "peak_children_mb": 700,
        },
        "ceiling": {"crf17": score, "yuv420p": score},
    }
    report = validate_compose.format_report({"cells": {"minimal-1280x720": cell}})

    assert "| minimal | 1280x720 | 40.00 | 45.00 | 44.00 | 40.00 / 45.00 | 40.00 / 45.00 | 0.00 | 0.00 |" in report
    assert "| minimal | 1280x720 | 5.0 s (4.0 + 1.0) | 0.500 | 700 MB |" in report
    assert "Baseline" not in report


def test_parse_worker_grid():
    assert validate_compose.parse_worker_grid("3x8,2x4") == [(3, 8), (2, 4)]


def test_decibels_formats_infinities():
    assert validate_compose.decibels(math.inf) == "∞"
    assert validate_compose.decibels(-math.inf) == "−∞"
    assert validate_compose.decibels(41.234) == "41.23"


def test_parse_resolution():
    assert validate_compose.parse_resolution("1920x1080") == (1920, 1080)
