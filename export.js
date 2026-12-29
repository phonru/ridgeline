(function (root) {
  'use strict';

  const MAX_PARTS = 500;
  const locationWarning = '导出文件仍含精确位置，分享前请检查路线和起终点。';

  function name(index) {
    if (!Number.isInteger(index) || index < 1 || index > MAX_PARTS) {
      throw new RangeError('分段编号应在 1 至 500 之间。');
    }
    return 'part-' + String(index).padStart(3, '0') + '.gpx';
  }

  // XML Schema decimals cannot use the exponent notation JS emits for tiny values.
  function decimal(value, minPlaces = 0) {
    if (!Number.isFinite(value)) throw new RangeError('导出数据包含无效数值。');
    const [mantissa, exponent = '0'] = String(Math.abs(value)).split('e');
    const [whole, fraction = ''] = mantissa.split('.');
    const digits = whole + fraction;
    const position = whole.length + Number(exponent);
    const integer = position <= 0 ? '0' : digits.slice(0, position).padEnd(position, '0');
    const tail = ('0'.repeat(Math.max(0, -position)) + digits.slice(Math.max(0, position)))
      .padEnd(minPlaces, '0');
    return (value < 0 ? '-' : '') + integer + (tail ? '.' + tail : '');
  }

  function gpx(part, index) {
    const title = name(index).slice(0, -4);
    if (!Array.isArray(part.segments) || !part.segments.length) {
      throw new RangeError('没有可导出的轨迹。');
    }
    const lines = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1" creator="Ridgeline">',
      '  <trk>',
      '    <name>' + title + '</name>'
    ];
    for (const segment of part.segments) {
      if (!Array.isArray(segment) || !segment.length) throw new RangeError('轨迹段为空。');
      lines.push('    <trkseg>');
      for (const {lat, lon, ele} of segment) {
        if (!Number.isFinite(lat) || !Number.isFinite(lon) ||
            Math.abs(lat) > 90 || Math.abs(lon) > 180) {
          throw new RangeError('导出坐标超出有效范围。');
        }
        // +180 and -180 denote the same meridian. GPX excludes +180.
        const point = '      <trkpt lat="' + decimal(lat, 9) +
          '" lon="' + decimal(lon === 180 ? -180 : lon, 9) + '"';
        lines.push(point + (ele == null ? '/>' : '><ele>' + decimal(ele) + '</ele></trkpt>'));
      }
      lines.push('    </trkseg>');
    }
    lines.push('  </trk>', '</gpx>', '');
    return lines.join('\n');
  }

  function indexRow(part, index) {
    const {start, end, segments} = part;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start) {
      throw new RangeError('分段里程无效。');
    }
    let points = 0, estimated = 0, low = Infinity, high = -Infinity;
    for (const segment of segments) {
      for (const point of segment) {
        points++;
        if (point.estimated) estimated++;
        if (point.ele != null) {
          low = Math.min(low, point.ele);
          high = Math.max(high, point.ele);
        }
      }
    }
    // Keep sub-millimetre remainders visible, without reporting unnecessary
    // decimal places for ordinary sections.
    const metres = value => decimal(end-start<0.001 ? value : Number(value.toFixed(3)));
    return [index, name(index), metres(start), metres(end), metres(end - start),
      segments.length, points, estimated, low === Infinity ? '' : decimal(low),
      high === -Infinity ? '' : decimal(high)].join(',');
  }

  const crcTable = Uint32Array.from({length: 256}, (_, n) => {
    for (let bit = 0; bit < 8; bit++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
    return n;
  });

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
    return (crc ^ 0xffffffff) >>> 0;
  }

  function zip(parts) {
    if (!Array.isArray(parts) || parts.length < 1 || parts.length > MAX_PARTS) {
      throw new RangeError('可导出 1 至 500 个分段。');
    }
    const encoder = new TextEncoder();
    const files = [];
    let localSize = 0, directorySize = 0;
    function add(filename, content) {
      const path = encoder.encode(filename);
      const data = encoder.encode(content);
      files.push({path, data, offset: localSize, crc: crc32(data)});
      localSize += 30 + path.length + data.length;
      directorySize += 46 + path.length;
    }
    const rows = ['index,filename,start_m,end_m,distance_m,segments,points,estimated_points,min_ele_m,max_ele_m'];
    for (let i = 0; i < parts.length; i++) {
      add(name(i + 1), gpx(parts[i], i + 1));
      rows.push(indexRow(parts[i], i + 1));
    }
    add('index.csv', rows.join('\r\n') + '\r\n');
    const size = localSize + directorySize + 22;
    if (size > 0xffffffff) throw new RangeError('导出文件超出 ZIP 容量。');
    const bytes = new Uint8Array(size);
    const view = new DataView(bytes.buffer);
    let pos = 0;
    function u16(n) { view.setUint16(pos, n, true); pos += 2; }
    function u32(n) { view.setUint32(pos, n, true); pos += 4; }
    function append(data) { bytes.set(data, pos); pos += data.length; }

    // ZIP32, STORE. Use a fixed DOS date to avoid embedding the export time.
    function header(file, central) {
      u32(central ? 0x02014b50 : 0x04034b50);
      if (central) u16(20);
      u16(20); u16(0x0800); u16(0);
      u16(0); u16(33); // 1980-01-01 00:00
      u32(file.crc); u32(file.data.length); u32(file.data.length);
      u16(file.path.length); u16(0);
      if (central) {
        u16(0); u16(0); u16(0); u32(0); u32(file.offset);
      }
      append(file.path);
    }
    for (const file of files) {
      header(file, false);
      append(file.data);
    }
    for (const file of files) header(file, true);
    u32(0x06054b50); u16(0); u16(0);
    u16(files.length); u16(files.length);
    u32(directorySize); u32(localSize); u16(0);
    return bytes;
  }

  const api = Object.freeze({gpx, name, zip, locationWarning});
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RidgeExport = api;
})(globalThis);
