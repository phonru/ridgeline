"""Cross-check Ridgeline's exported bytes with Python 3.10+ and synthetic tracks."""

import csv
import io
import json
import math
from pathlib import Path
import subprocess
import unittest
import xml.etree.ElementTree as ET
import zipfile


PROJECT = Path(__file__).resolve().parents[1]
RADIUS = 6_371_008.8
GPX = "{http://www.topografix.com/GPX/1/1}"
FIELDS = ("index filename start_m end_m distance_m segments points estimated_points "
          "min_ele_m max_ele_m").split()
EXPORT = """
const {split} = require('./geo.js');
const {zip} = require('./export.js');
const {segments, step} = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
const result = split(segments, step);
process.stdout.write(zip(result.parts));
"""


def point(lat, lon, ele=None):
    return dict(lat=lat, lon=lon, ele=ele)


def degrees(metres):
    return math.degrees(metres / RADIUS)


def distance(a, b):
    """Haversine distance, independent of geo.js's tangent-plane projection."""
    lat1, lat2 = math.radians(a["lat"]), math.radians(b["lat"])
    delta = math.radians(b["lon"] - a["lon"])
    h = (math.sin((lat2 - lat1) / 2) ** 2
         + math.cos(lat1) * math.cos(lat2) * math.sin(delta / 2) ** 2)
    return 2 * RADIUS * math.asin(math.sqrt(min(h, 1)))


class ExportChecks(unittest.TestCase):
    def read_gpx(self, data, filename):
        root = ET.fromstring(data)
        self.assertEqual(root.tag, GPX + "gpx")
        self.assertEqual(root.get("version"), "1.1")
        self.assertEqual([child.tag for child in root], [GPX + "trk"])
        track = root[0]
        self.assertEqual(track.findtext(GPX + "name"), filename[:-4])
        self.assertEqual([child.tag for child in track],
                         [GPX + "name"] + [GPX + "trkseg"] * (len(track) - 1))
        output = []
        for segment in track.findall(GPX + "trkseg"):
            line = []
            for item in segment:
                self.assertEqual(item.tag, GPX + "trkpt")
                self.assertEqual(set(item.attrib), {"lat", "lon"})
                lat, lon = float(item.attrib["lat"]), float(item.attrib["lon"])
                self.assertTrue(-90 <= lat <= 90 and -180 <= lon < 180)
                self.assertIn([child.tag for child in item], [[], [GPX + "ele"]])
                ele = item.findtext(GPX + "ele")
                line.append(point(lat, lon, None if ele is None else float(ele)))
            self.assertGreaterEqual(len(line), 2)
            output.append(line)
        return output

    def verify(self, segments, step, expected):
        # Only synthetic data goes to stdin. stdout contains the actual ZIP bytes.
        result = subprocess.run(
            ["node", "--max-old-space-size=96", "-e", EXPORT], cwd=PROJECT,
            input=json.dumps(dict(segments=segments, step=step), allow_nan=False).encode(),
            stdout=subprocess.PIPE, timeout=10, check=True,
        )
        names = [f"part-{n:03}.gpx" for n in range(1, len(expected) + 1)]
        with zipfile.ZipFile(io.BytesIO(result.stdout)) as archive:
            self.assertEqual(archive.namelist(), names + ["index.csv"])
            self.assertLess(sum(i.file_size for i in archive.infolist()), 2_000_000)
            self.assertIsNone(archive.testzip(), "ZIP CRC or header mismatch")
            rows = csv.DictReader(io.StringIO(archive.read("index.csv").decode("utf-8")))
            self.assertEqual(rows.fieldnames, FIELDS)
            start = 0
            for i, (name, row, spec) in enumerate(zip(names, rows, expected, strict=True), 1):
                lines, estimated = spec
                self.assertNotIn(None, row)
                self.assertEqual((row["index"], row["filename"]), (str(i), name))
                actual = self.read_gpx(archive.read(name), name)
                self.assertEqual(int(row["segments"]), len(lines))
                self.assertEqual(int(row["points"]), sum(map(len, lines)))
                self.assertEqual(int(row["estimated_points"]), estimated)
                heights = []
                for line, reference in zip(actual, lines, strict=True):
                    for p, q in zip(line, reference, strict=True):
                        self.assertLess(distance(p, q), 0.0002, (name, p, q))
                        if q["ele"] is None:
                            self.assertIsNone(p["ele"])
                        else:
                            self.assertAlmostEqual(p["ele"], q["ele"], delta=1e-7)
                            heights.append(q["ele"])
                for key, stat in [("min_ele_m", min), ("max_ele_m", max)]:
                    if heights:
                        self.assertAlmostEqual(float(row[key]), stat(heights), delta=1e-7)
                    else:
                        self.assertEqual(row[key], "")
                # Sum within each trkseg only, never across a break.
                length = math.fsum(distance(a, b) for line in actual
                                   for a, b in zip(line, line[1:]))
                end = start + length
                if i < len(names):
                    self.assertAlmostEqual(end, step * i, delta=0.0002)
                for key, value in [("start_m", start), ("end_m", end), ("distance_m", length)]:
                    self.assertAlmostEqual(float(row[key]), value, delta=0.000501, msg=name)
                start = end
            original = math.fsum(distance(a, b) for line in segments
                                 for a, b in zip(line, line[1:]))
            self.assertAlmostEqual(start, original, delta=0.0002)

    def test_23_km_single_edge(self):
        a, b, c, d = [point(0, degrees(k * 1000), 10 * k - 100) for k in (0, 10, 20, 23)]
        self.verify([[a, d]], 10_000, [([[a, b]], 1), ([[b, c]], 2), ([[c, d]], 1)])

    def test_break_inside_part_and_missing_height(self):
        a, b = point(0, 0, -2), point(0, degrees(4000), 0)
        c, cut, d = point(0, 90, 10), point(degrees(6000), 90), point(degrees(9000), 90)
        self.verify([[a, b], [c, d]], 10_000, [([[a, b], [c, cut]], 1), ([[cut, d]], 1)])

    def test_break_at_cut(self):
        first = [point(0, 0), point(0, degrees(10_000), 42)]
        second = [point(-30, -90, 0), point(-30 + degrees(3000), -90, -3)]
        self.verify([first, second], 10_000, [([first], 0), ([second], 0)])

    def test_date_line(self):
        a, b = point(0, 180 - degrees(2000)), point(0, -180)
        c, d = point(0, -180 + degrees(2000)), point(0, -180 + degrees(3000))
        self.verify([[a, d]], 2000, [([[a, b]], 1), ([[b, c]], 2), ([[c, d]], 1)])

    def test_high_latitude_mile_cuts(self):
        # Rotate an equatorial circle by 77 degrees. Arc lengths are unchanged.
        def sample(metres):
            tilt = math.radians(77)
            t = (metres - 2500) / RADIUS
            lat = math.asin(math.sin(tilt) * math.cos(t))
            lon = math.atan2(math.sin(t), math.cos(tilt) * math.cos(t))
            return point(math.degrees(lat), math.degrees(lon), metres / 100)

        mile = 1609.344
        a, b, c, d = map(sample, (0, mile, 2 * mile, 4321.9876))
        self.verify([[a, d]], mile, [([[a, b]], 1), ([[b, c]], 2), ([[c, d]], 1)])

    def test_420_km_fifty_files(self):
        line = [point(degrees(i * 100), 0, i % 37 - 10 if i % 7 else None)
                for i in range(4201)]
        expected = [([line[i:i + 85]], 0) for i in range(0, 4200, 84)]
        self.verify([line], 8400, expected)


if __name__ == "__main__":
    unittest.main(verbosity=2)
