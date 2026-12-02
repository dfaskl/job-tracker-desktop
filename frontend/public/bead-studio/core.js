'use strict';

((root) => {
  const MAX_SIDE = 200;
  const MAX_PALETTE = 400;
  const EMPTY = -1;
  const MAX_REPLACEMENT_BASE_DISTANCE_SQUARED = .16 ** 2;
  const MAX_REPLACEMENT_DISTANCE_SQUARED = .18 ** 2;

  function dimension(value, max = MAX_SIDE) {
    return Math.max(1, Math.min(max, Math.round(Number(value) || 1)));
  }

  function fitGridSize(width, height, longSide) {
    const side = dimension(longSide);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      return {width: side, height: side};
    }
    const scale = side / Math.max(width, height);
    return {width: dimension(width * scale), height: dimension(height * scale)};
  }

  function parseHex(hex) {
    return [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16));
  }

  // Oklab: perceptual distances are more useful than raw RGB for bead matching.
  function lab(r, g, b) {
    function linear(x) {
      x = Math.max(0, Math.min(255, x)) / 255;
      return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4;
    }
    r = linear(r);
    g = linear(g);
    b = linear(b);
    const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b);
    const m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b);
    const s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
    return [
      .2104542553 * l + .793617785 * m - .0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + .4505937099 * s,
      .0259040371 * l + .7827717662 * m - .808675766 * s
    ];
  }

  function distance(a, b) {
    return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  }

  function nearestPair(value, labs, candidates) {
    let result = candidates[0], cost = Infinity, alternate = -1, alternateCost = Infinity;
    for (const i of candidates) {
      const next = distance(value, labs[i]);
      if (next < cost) {
        alternate = result;
        alternateCost = cost;
        cost = next;
        result = i;
      } else if (next < alternateCost) {
        alternate = i;
        alternateCost = next;
      }
    }
    return [result, alternateCost === Infinity ? -1 : alternate];
  }

  function nearest(value, labs, candidates) {
    let result = candidates[0], cost = Infinity;
    for (const i of candidates) {
      const next = distance(value, labs[i]);
      if (next < cost) {
        cost = next;
        result = i;
      }
    }
    return result;
  }

  function paletteOf(entries) {
    if (!Array.isArray(entries) || entries.length < 1 || entries.length > MAX_PALETTE) {
      throw new Error('色板需包含 1–400 个颜色。');
    }
    const seen = new Set();
    return entries.map(entry => {
      if (!entry || typeof entry !== 'object') throw new Error('色板条目格式有误。');
      const code = String(entry.code ?? '').trim();
      const hex = String(entry.hex ?? '').trim().toUpperCase();
      const name = String(entry.name ?? '').trim().slice(0, 80);
      if (!/^[\p{L}\p{N}][\p{L}\p{N}_.-]{0,15}$/u.test(code) || !/^#[A-F0-9]{6}$/.test(hex)) {
        throw new Error('色号需为 1–16 位字母、数字、点、下划线或连字符，色值格式为 #RRGGBB。');
      }
      if (seen.has(code.toUpperCase())) throw new Error('色板中有重复色号。');
      seen.add(code.toUpperCase());
      return {code, hex, name, manualOnly: entry.manualOnly === true};
    });
  }

  function readPalette(raw) {
    raw = raw.replace(/^\uFEFF/, '').trim();
    if (raw.startsWith('[') || raw.startsWith('{')) {
      const data = JSON.parse(raw);
      return {label: typeof data.label === 'string' ? data.label.slice(0, 48) : '自定义色板',
        colors: paletteOf(Array.isArray(data) ? data : data.colors)};
    }
    const lines = raw.split(/\r?\n/).filter(line => line.trim());
    const colors = lines.map(line => (line.match(/(?:^|,)(?:"(?:[^"]|"")*"|[^,]*)/g) || [])
      .map(field => field.replace(/^,/, '').replace(/^"(.*)"$/, '$1').replace(/""/g, '"').trim()));
    const header = colors[0]?.map(field => field.toLowerCase()) ?? [];
    const codeIndex = header.indexOf('code');
    const hexIndex = header.indexOf('hex');
    const nameIndex = header.indexOf('name');
    if (codeIndex < 0 || hexIndex < 0) throw new Error('CSV 需要 code 和 hex 表头，可选 name。');
    return {label: '自定义色板', colors: paletteOf(colors.slice(1).map(row => ({
      code: row[codeIndex], hex: row[hexIndex], name: row[nameIndex]
    })))};
  }

  function projectOf(raw) {
    if (!raw || raw.version !== 1 || raw.format !== 'bead-pattern-studio') {
      throw new Error('请选择有效的豆格工坊项目文件。');
    }
    const {width, height, cells, pitch, board} = raw;
    if (!Number.isInteger(width) || !Number.isInteger(height) ||
        width < 1 || height < 1 || width > MAX_SIDE || height > MAX_SIDE ||
        !Array.isArray(cells) || cells.length !== width * height) {
      throw new Error('项目网格尺寸或格子数量无效。');
    }
    if (!raw.palette || typeof raw.palette.label !== 'string') throw new Error('项目缺少色板。');
    const colors = paletteOf(raw.palette.colors);
    if (cells.some(value => !Number.isInteger(value) || value < EMPTY || value >= colors.length)) {
      throw new Error('项目中有无效色号。');
    }
    const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 72) : '未命名图纸';
    if (raw.done != null && (!Array.isArray(raw.done) || raw.done.length !== cells.length ||
        raw.done.some(value => value !== 0 && value !== 1))) throw new Error('项目中的制作进度无效。');
    return {
      format: 'bead-pattern-studio', version: 1, name, width, height, cells: cells.slice(),
      palette: {id: String(raw.palette.id ?? 'custom').slice(0, 32), label: raw.palette.label.slice(0, 48), colors},
      pitch: [2.6, 5, 10].includes(pitch) ? pitch : 2.6,
      board: board === 104 ? 104 : 52,
      done: (raw.done ?? Array(cells.length).fill(0)).map((value, i) => cells[i] === EMPTY ? 0 : value)
    };
  }

  function makeProject({name, width, height, palette, cells, pitch = 2.6, board}) {
    const limit = board === 104 ? 104 : 52;
    width = dimension(width, limit);
    height = dimension(height, limit);
    return projectOf({format: 'bead-pattern-studio', version: 1, name, width, height, palette,
      cells: cells ?? Array(width * height).fill(EMPTY), pitch, board});
  }

  function adjacent(index, width, height, visit) {
    const x = index % width;
    if (x > 0) visit(index - 1);
    if (x + 1 < width) visit(index + 1);
    if (index >= width) visit(index - width);
    if (index < width * (height - 1)) visit(index + width);
  }

  function exterior(rgba, width, height, mode, tolerance, target, alpha) {
    const removed = new Uint8Array(width * height);
    if (mode === 'keep') return removed;
    const limit = (tolerance / 100) ** 2;
    const corners = [0, width - 1, width * (height - 1), width * height - 1]
      .map(i => rgba.subarray(i * 4, i * 4 + 4)).filter(pixel => pixel[3] >= alpha)
      .map(pixel => lab(pixel[0], pixel[1], pixel[2]));
    if (mode === 'edge') {
      // Pick the corner with the most other corners in the tolerance range.
      target = corners.reduce((best, color) => {
        const votes = corners.filter(other => distance(color, other) <= limit).length;
        return votes > best.votes ? {color, votes} : best;
      }, {color: null, votes: 0}).color;
    } else {
      target = lab(...parseHex(target));
    }
    const queued = new Uint8Array(removed.length);
    const queue = [];
    function visit(i) {
      if (queued[i]) return;
      queued[i] = 1;
      const [r, g, b, a] = rgba.subarray(i * 4, i * 4 + 4);
      if (a < alpha || (target && distance(target, lab(r, g, b)) <= limit)) {
        removed[i] = 1;
        queue.push(i);
      }
    }
    for (let x = 0; x < width; x++) {
      visit(x);
      visit(x + width * (height - 1));
    }
    for (let y = 0; y < height; y++) {
      visit(y * width);
      visit((y + 1) * width - 1);
    }
    for (let i = 0; i < queue.length; i++) adjacent(queue[i], width, height, visit);
    return removed;
  }

  function reducedColors(counts, labs, available, limit) {
    const used = available.filter(i => counts[i] > 0);
    if (used.length <= limit) return used;
    const costs = used.map(i => used.map(j => distance(labs[i], labs[j])));
    const best = used.map(() => Infinity);
    const selected = [];
    const picked = new Set();
    while (selected.length < limit) {
      let winner = -1, score = Infinity;
      for (let i = 0; i < used.length; i++) {
        if (picked.has(i)) continue;
        let cost = 0;
        for (let j = 0; j < used.length; j++) cost += Math.min(best[j], costs[i][j]) * counts[used[j]];
        if (cost < score) {
          score = cost;
          winner = i;
        }
      }
      selected.push(used[winner]);
      picked.add(winner);
      for (let j = 0; j < used.length; j++) best[j] = Math.min(best[j], costs[winner][j]);
    }
    return selected;
  }

  function quantize(rgba, width, height, colors, opts = {}) {
    const {maxColors = colors.length, dither = false, alpha = 96, background = 'keep',
      tolerance = 10, bgColor = '#FFFFFF', clean = false, allow = null} = opts;
    const all = colors.map((_, i) => i).filter(i => (!allow || allow.includes(i)) && !colors[i].manualOnly);
    if (!all.length) throw new Error('请至少选择一个可参与匹配的颜色。');
    const labs = colors.map(color => lab(...parseHex(color.hex)));
    const removed = exterior(rgba, width, height, background, tolerance, bgColor, alpha);
    const cells = Array(width * height).fill(EMPTY);
    const counts = new Uint32Array(colors.length);
    const temp = dither ? new Float32Array(cells.length * 3) : null;
    const alternates = dither ? new Uint32Array(colors.length) : null;
    const matchCache = new Map();
    for (let i = 0; i < cells.length; i++) {
      if (removed[i] || rgba[i * 4 + 3] < alpha) continue;
      const [r, g, b] = rgba.subarray(i * 4, i * 4 + 3);
      const key = r * 65536 + g * 256 + b;
      let matches = matchCache.get(key);
      if (matches === undefined) {
        const value = lab(r, g, b);
        matches = dither ? nearestPair(value, labs, all) : [nearest(value, labs, all), -1];
        matchCache.set(key, matches);
      }
      const [color, alternate] = matches;
      cells[i] = color;
      counts[color]++;
      if (alternate >= 0) alternates[alternate]++;
      if (dither) temp.set([r, g, b], i * 3);
    }
    const limit = Math.max(1, Number(maxColors) || all.length);
    const selected = reducedColors(counts, labs, all, limit);
    if (!selected.length) return cells;
    if (dither) {
      const suggested = all.filter(i => !counts[i] && alternates[i]).sort((a, b) => alternates[b] - alternates[a]);
      selected.push(...suggested.slice(0, limit - selected.length));
      const rgbs = colors.map(color => parseHex(color.hex));
      function spread(i, diff, fraction) {
        if (cells[i] === undefined || cells[i] === EMPTY) return;
        for (let c = 0; c < 3; c++) temp[i * 3 + c] += diff[c] * fraction / 16;
      }
      for (let i = 0; i < cells.length; i++) {
        if (cells[i] === EMPTY) continue;
        const rgb = Array.from(temp.subarray(i * 3, i * 3 + 3), n => Math.max(0, Math.min(255, n)));
        cells[i] = nearest(lab(...rgb), labs, selected);
        const diff = rgb.map((value, channel) => value - rgbs[cells[i]][channel]);
        const x = i % width;
        if (x + 1 < width) spread(i + 1, diff, 7);
        if (x > 0) spread(i + width - 1, diff, 3);
        spread(i + width, diff, 5);
        if (x + 1 < width) spread(i + width + 1, diff, 1);
      }
    } else if (selected.length < Array.from(counts).filter(Boolean).length) {
      matchCache.clear();
      for (let i = 0; i < cells.length; i++) {
        if (cells[i] === EMPTY) continue;
        const [r,g,b] = rgba.subarray(i * 4, i * 4 + 3);
        const key = r * 65536 + g * 256 + b;
        if (!matchCache.has(key)) matchCache.set(key, nearest(lab(r,g,b), labs, selected));
        cells[i] = matchCache.get(key);
      }
    }
    if (!clean) return cells;
    return cells.map((color, i) => {
      if (color === EMPTY) return color;
      const neighbors = [];
      adjacent(i, width, height, n => neighbors.push(cells[n]));
      if (neighbors.includes(color)) return color;
      const replacement = neighbors.find(candidate => candidate !== EMPTY &&
        neighbors.filter(value => value === candidate).length >= 3);
      return replacement ?? color;
    });
  }

  function bounds(cells, width, height) {
    let left = width, right = -1, top = height, bottom = -1;
    cells.forEach((value, index) => {
      if (value === EMPTY) return;
      const x = index % width, y = Math.floor(index / width);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    });
    return right < 0 ? null : {left, top, width: right - left + 1, height: bottom - top + 1};
  }

  function transform(project, mode, width, height) {
    let map;
    const {width: w, height: h} = project;
    if (mode === 'crop') {
      const area = bounds(project.cells, w, h);
      if (!area) return project;
      ({width, height} = area);
      map = (x, y) => [x + area.left, y + area.top];
    } else if (mode === 'mirror') {
      [width, height] = [w, h];
      map = (x, y) => [w - 1 - x, y];
    } else if (mode === 'flip') {
      [width, height] = [w, h];
      map = (x, y) => [x, h - 1 - y];
    } else if (mode === 'rotate') {
      [width, height] = [h, w];
      map = (x, y) => [y, h - 1 - x];
    } else if (mode === 'scale') {
      width = dimension(width, project.board);
      height = dimension(height, project.board);
      map = (x, y) => [Math.floor((x + .5) * w / width), Math.floor((y + .5) * h / height)];
    } else {
      width = dimension(width, project.board);
      height = dimension(height, project.board);
      map = (x, y) => [x - Math.floor((width - w) / 2), y - Math.floor((height - h) / 2)];
    }
    const cells = [], done = [];
    const keepProgress = mode !== 'scale';
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const [oldX, oldY] = map(x, y);
        const inside = oldX >= 0 && oldX < w && oldY >= 0 && oldY < h;
        cells.push(inside ? project.cells[oldY * w + oldX] : EMPTY);
        done.push(inside && keepProgress ? project.done[oldY * w + oldX] : 0);
      }
    }
    return {...project, width, height, cells, done};
  }

  function paint(project, index, color, mode) {
    if (index < 0 || index >= project.cells.length) return;
    const previous = project.cells[index];
    if (mode === 'done') {
      if (previous !== EMPTY) project.done[index] = color ? 1 : 0;
      return;
    }
    if (previous === color) return;
    function write(i) {
      project.cells[i] = color;
      project.done[i] = 0;
    }
    if (mode !== 'fill') {
      write(index);
      return;
    }
    const queue = [index];
    write(index);
    for (let i = 0; i < queue.length; i++) {
      adjacent(queue[i], project.width, project.height, next => {
        if (project.cells[next] !== previous) return;
        write(next);
        queue.push(next);
      });
    }
  }

  function line(from, to, width, visit) {
    let x = from % width, y = Math.floor(from / width);
    const tx = to % width, ty = Math.floor(to / width);
    const dx = Math.abs(tx - x), dy = -Math.abs(ty - y);
    const sx = x < tx ? 1 : -1, sy = y < ty ? 1 : -1;
    let error = dx + dy;
    while (true) {
      visit(y * width + x);
      if (x === tx && y === ty) break;
      const e = error * 2;
      if (e >= dy) { error += dy; x += sx; }
      if (e <= dx) { error += dx; y += sy; }
    }
  }

  function replace(project, from, to) {
    if (from === to) return project;
    return {...project, cells: project.cells.map(color => color === from ? to : color),
      done: project.done.map((value, i) => project.cells[i] === from ? 0 : value)};
  }

  function usesMardCodes(palette) {
    return palette.id === 'mard221' || palette.id === 'mard291';
  }

  function findColorIndex(palette, value) {
    const input = String(value).trim().toUpperCase();
    const exact = palette.colors.findIndex(color => color.code.toUpperCase() === input);
    if (exact >= 0) return exact;
    const normalized = input.normalize('NFKC');
    const code = usesMardCodes(palette) ? normalized.replace(/^([A-Z]+)0+(?=\d)/, '$1') : normalized;
    const index = palette.colors.findIndex(color => color.code.toUpperCase() === code);
    return index < 0 ? null : index;
  }

  function replacementScore(a, b) {
    const base = distance(a, b);
    if (base >= MAX_REPLACEMENT_BASE_DISTANCE_SQUARED) return Infinity;
    // ΔEOK2 doubles the two chromatic components before taking their Euclidean distance.
    return base + 3 * ((a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
  }

  function replacementChoices(palette, from) {
    const original = palette.colors[from];
    if (!original || original.manualOnly) return [];
    const originalLab = lab(...parseHex(original.hex));
    const closeColors = [];
    palette.colors.forEach((color, index) => {
      if (index === from || color.manualOnly) return;
      const cost = replacementScore(originalLab, lab(...parseHex(color.hex)));
      if (cost < MAX_REPLACEMENT_DISTANCE_SQUARED) closeColors.push({index, cost});
    });
    return closeColors.sort((a, b) => a.cost - b.cost || a.index - b.index).map(match => match.index);
  }

  function replacementHasLargeGap(original, target) {
    if (!target || original.manualOnly || target.manualOnly) return false;
    return replacementScore(lab(...parseHex(original.hex)), lab(...parseHex(target.hex))) >= MAX_REPLACEMENT_DISTANCE_SQUARED;
  }

  function changePalette(project, palette) {
    const labs = palette.colors.map(color => lab(...parseHex(color.hex)));
    const all = palette.colors.map((_, i) => i).filter(i => !palette.colors[i].manualOnly);
    if (!all.length && project.cells.some(i => i !== EMPTY)) throw new Error('新色板没有可用于匹配的颜色。');
    const mapping = project.palette.colors.map(color => {
      const exact = palette.colors.findIndex(entry => entry.hex === color.hex && entry.code === color.code);
      return exact < 0 ? nearest(lab(...parseHex(color.hex)), labs, all) : exact;
    });
    const cells = project.cells.map(i => i === EMPTY ? EMPTY : mapping[i]);
    const sameBrand = project.palette.id === palette.id;
    const done = project.done.map((value, i) => {
      const before = project.palette.colors[project.cells[i]], after = palette.colors[cells[i]];
      return sameBrand && before && after && before.code === after.code && before.hex === after.hex ? value : 0;
    });
    return {...project, cells, palette, done};
  }

  function count(project) {
    const tally = project.palette.colors.map((color, index) => ({...color, index, quantity: 0, completed: 0}));
    let total = 0, completed = 0;
    project.cells.forEach((color, i) => {
      if (color === EMPTY) return;
      tally[color].quantity++;
      tally[color].completed += project.done[i];
      total++;
      completed += project.done[i];
    });
    const rows = tally.filter(row => row.quantity > 0).sort((a, b) =>
      b.quantity - a.quantity || a.code.localeCompare(b.code, undefined, {numeric: true}));
    return {rows, total, completed};
  }

  function csv(project) {
    const {rows} = count(project);
    const quote = value => '"' + String(value).replace(/^[=+\-@\t\r\n]/, match => "'" + match).replace(/"/g, '""') + '"';
    return '\uFEFF色板,色号,名称,HEX,数量,已完成,剩余\r\n' + rows.map(row =>
      [project.palette.label, row.code, row.name, row.hex].map(quote).concat(row.quantity, row.completed,
        row.quantity - row.completed).join(',')).join('\r\n');
  }

  function tiles(width, height, maxWidth, maxHeight) {
    const result = [];
    for (let top = 0; top < height; top += maxHeight) {
      for (let left = 0; left < width; left += maxWidth) {
        result.push({left, top, width: Math.min(maxWidth, width - left), height: Math.min(maxHeight, height - top)});
      }
    }
    return result;
  }

  function history(limit = 45) {
    const undo = [], redo = [];
    const clone = project => ({...project, cells: project.cells.slice(), done: project.done.slice()});
    return {
      clone, canUndo: () => undo.length > 0, canRedo: () => redo.length > 0,
      push(project) { undo.push(project); if (undo.length > limit) undo.shift(); redo.length = 0; },
      undo(project) { if (!undo.length) return project; redo.push(clone(project)); return undo.pop(); },
      redo(project) { if (!redo.length) return project; undo.push(clone(project)); return redo.pop(); }
    };
  }

  const api = {MAX_SIDE, EMPTY, dimension, fitGridSize, parseHex, lab, paletteOf, readPalette, projectOf, makeProject,
    quantize, bounds, transform, paint, line, replace, findColorIndex, replacementChoices, replacementHasLargeGap,
    changePalette, count, csv, tiles, history};
  if (typeof module !== 'undefined') module.exports = api;
  root.BeadCore = api;
})(globalThis);

