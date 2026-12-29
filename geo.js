/* 水平里程按平均半径球面上的最短大圆弧计算，高程只参与剖面。 */
(function (root) {
  "use strict";

  const R = 6371008.8;
  const RAD = Math.PI / 180;

  function checkPosition(p) {
    if (!p || !Number.isFinite(p.lat) || Math.abs(p.lat) > 90 ||
        !Number.isFinite(p.lon) || Math.abs(p.lon) > 180) {
      throw new Error("轨迹点的经纬度无效或超出范围。");
    }
  }

  function wrap(lon) {
    return lon > 180 ? lon - 360 : lon < -180 ? lon + 360 : lon;
  }

  // 把终点投影到起点的东、北、天顶三个方向。atan2 在短边上也保留精度。
  function arc(a, b) {
    const lat = a.lat * RAD;
    const dl = wrap(b.lon - a.lon);
    // 靠近对跖点时，先投影终点的反向向量再取反，避免相消使方位漂移。
    const sign = Math.abs(dl) > 90 ? -1 : 1;
    const delta = (sign * b.lat - a.lat) * RAD;
    const lng = (sign === 1 ? dl : dl - Math.sign(dl) * 180) * RAD;
    const sin = Math.sin(lat);
    const cos = Math.abs(a.lat) === 90 ? 0 : Math.cos(lat);
    const cosB = Math.abs(b.lat) === 90 ? 0 : Math.cos(b.lat * RAD);
    const offset = 2 * cosB * Math.sin(lng / 2) ** 2;
    const east = sign * cosB * Math.sin(lng);
    const north = sign * (Math.sin(delta) + sin * offset);
    const norm = a.lat===b.lat&&Math.abs(a.lat)===90?0:Math.hypot(east, north);
    const angle = Math.atan2(norm, sign * (Math.cos(delta) - cos * offset));
    if (Math.PI - angle <= 1e-14) {
      throw new Error("相邻轨迹点互为对跖点，无法确定唯一的路径，请补充中间点。");
    }
    return { angle, east, north, norm, sin, cos };
  }

  function distance(a, b) {
    checkPosition(a);
    checkPosition(b);
    return R * arc(a, b).angle;
  }

  function interpolate(a, b, d) {
    const f = (d - a.d) / (b.d - a.d);
    const { angle, east, north, norm, sin, cos } = arc(a, b);
    const along = Math.cos(f * angle);
    const scale = Math.sin(f * angle) / norm;
    const x = cos * along - sin * north * scale;
    const y = east * scale;
    const z = sin * along + cos * north * scale;
    return {
      lat: Math.atan2(z, Math.hypot(x, y)) / RAD,
      lon: wrap(a.lon + Math.atan2(y, x) / RAD),
      ele: a.ele === null || b.ele === null ? null : a.ele * (1 - f) + b.ele * f,
      d, estimated: true
    };
  }

  function split(segments, step) {
    if (!Number.isFinite(step) || step <= 0) throw new Error("分段间隔必须是正数。");
    if (!Array.isArray(segments) || !segments.length) throw new Error("没有可用的轨迹段。");
    let count = 0;
    let total = 0;
    let correction = 0;
    const measured = [];
    for (const segment of segments) {
      if (!Array.isArray(segment) || segment.length < 2) {
        throw new Error("每个连续轨迹段至少需要两个点。");
      }
      count += segment.length;
      if (count > 100000) throw new Error("轨迹点超过 100000 个，请先简化轨迹。");
      const points = [];
      let prev = null;
      for (const p of segment) {
        checkPosition(p);
        if (p.ele != null && !Number.isFinite(p.ele)) throw new Error("轨迹点高程无效。");
        const length = prev ? R * arc(prev, p).angle : 0;
        if (length > 0) {
          // 补偿长轨迹中大量短边累加的舍入误差。
          const add = length - correction;
          const sum = total + add;
          correction = (sum - total) - add;
          total = sum;
        }
        points.push({ lat: p.lat, lon: p.lon, ele: p.ele ?? null, d: total, estimated: false });
        prev = p;
      }
      measured.push(points);
    }
    if (total === 0) throw new Error("轨迹总长度为零，请选择包含有效移动的轨迹。");

    // 仅在 0.1 毫米以内吸附到原始采样点，防止整除时产生浮点空尾。
    const tolerance = Math.min(0.0001, step * 1e-6);
    const pages = Math.max(1, Math.ceil((total - tolerance) / step));
    if (pages > 500) throw new Error("分段数量超过 500 段，请增大分段间隔。");
    const parts = [];
    let start = 0;
    let lines = [];
    let target = pages > 1 ? step : Infinity;
    function finish(end) {
      parts.push({ start, end, segments: lines });
      start = end;
      lines = [];
      target = parts.length + 1 < pages ? (parts.length + 1) * step : Infinity;
    }
    for (const points of measured) {
      // 恰好在断口换页时，下一页只使用断口右侧的起点。
      if (points[0].d >= target - tolerance) finish(points[0].d);
      let line = [points[0]];
      lines.push(line);
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1];
        const b = points[i];
        // 到下一条有长度的边再换页，保留同位置的重复记录。
        if (b.d > target + tolerance && a.d >= target - tolerance) {
          finish(a.d);
          line = [a];
          lines.push(line);
        }
        while (b.d > target + tolerance) {
          const cut = interpolate(a, b, target);
          line.push(cut);
          finish(cut.d);
          line = [cut];
          lines.push(line);
        }
        line.push(b);
      }
    }
    finish(total);
    return { total, parts };
  }

  const api = { distance, split };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RidgeGeo = api;
})(globalThis);
