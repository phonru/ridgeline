/* 轨迹轮廓仅供定位分段，所有简化都在显示坐标上进行。 */
(function (root) {
  "use strict";

  function project(parts) {
    let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity;
    let previous, x = 0;
    const pages = parts.map(part => part.segments.map(line => line.map(p => {
      if (!Number.isFinite(p.lon) || !Number.isFinite(p.lat)) throw Error("轨迹坐标无效。");
      // 沿途展开经度。切点可重复，断口两侧保留各自的子路径。
      if (previous) {
        const delta = p.lon - previous.lon;
        x += delta > 180 ? delta - 360 : delta < -180 ? delta + 360 : delta;
      }
      previous = p;
      west = Math.min(west, x);
      east = Math.max(east, x);
      south = Math.min(south, p.lat);
      north = Math.max(north, p.lat);
      return [x, p.lat];
    })));
    const cos = Math.cos((south + north) * Math.PI / 360);
    const span = Math.max((east - west) * cos / 288, (north - south) / 148) || 1;
    for (const page of pages) for (const line of page) for (const p of line) {
      p[0] = Math.round((160 + (p[0] - (east + west) / 2) * cos / span) * 10) / 10;
      p[1] = Math.round((90 - (p[1] - (north + south) / 2) / span) * 10) / 10;
    }
    return pages;
  }

  // 异常密集时改用 2 像素网格，逐边标记后合并同行相邻格。
  // 这样反复折返也能限制 SVG 大小，无须跳过整段或跨断口抽样。
  function densePath(lines) {
    const grid = new Uint8Array(160 * 90);
    for (const line of lines) {
      let [x, y] = line[0];
      for (const [u, v] of line) {
        const n = Math.max(1, Math.ceil(Math.max(Math.abs(u - x), Math.abs(v - y)) / 2));
        for (let i = 0; i <= n; i++) {
          const col = Math.round((x + (u - x) * i / n) / 2);
          const row = Math.round((y + (v - y) * i / n) / 2);
          grid[row * 160 + col] = 1;
        }
        x = u;
        y = v;
      }
    }
    let d = "";
    for (let row = 0; row < 90; row++) {
      for (let col = 0; col < 160; col++) {
        if (!grid[row * 160 + col]) continue;
        const start = col;
        while (col < 159 && grid[row * 160 + col + 1]) col++;
        d += "M" + start * 2 + "," + row * 2 + "h" + (col - start) * 2;
      }
    }
    return d;
  }

  function path(lines, source = lines) {
    let d = "";
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      let last = line[0];
      // geo.split 仅在同一连续段内共享切点对象。同坐标的断口仍需另起一笔。
      if (index === 0 || source[index - 1].at(-1) !== source[index][0]) d += "M" + last;
      for (let i = 1; i < line.length; i++) {
        const p = line[i];
        if (i + 1 < line.length && Math.hypot(p[0] - last[0], p[1] - last[1]) < 0.7) continue;
        d += "L" + p;
        if (d.length > 50000) return densePath(lines);
        last = p;
      }
    }
    return d;
  }

  function draw(result, active) {
    const pages = project(result.parts);
    const selected = pages[active];
    const [sx, sy] = selected[0][0];
    const [ex, ey] = selected.at(-1).at(-1);
    const route = path(pages.flat(), result.parts.flatMap(part => part.segments));
    const focus = pages.length === 1 ? route : path(selected);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" viewBox="0 0 320 180" role="img" aria-label="轨迹轮廓，橙色为选中段">
      <g fill="none" stroke-linecap="round" stroke-linejoin="round">
        <path d="${route}" stroke="#8da7a5" stroke-width="3"/>
        <path d="${focus}" stroke="#eb612d" stroke-width="4.5"/>
      </g>
      <circle cx="${sx}" cy="${sy}" r="4.5" fill="white" stroke="#eb612d" stroke-width="2.5"/>
      <circle cx="${ex}" cy="${ey}" r="5" fill="#eb612d" stroke="white" stroke-width="2"/>
    </svg>`;
  }

  const api = Object.freeze({draw});
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RidgeOutline = api;
})(globalThis);
