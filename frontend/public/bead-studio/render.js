'use strict';

(() => {
  const {EMPTY, tiles, count, parseHex} = BeadCore;
  const mono = 'Consolas, monospace';
  const sans = '"Microsoft YaHei UI", "Segoe UI", sans-serif';

  function canvas(width, height) {
    const node = document.createElement('canvas');
    node.width = width;
    node.height = height;
    return node;
  }

  function placement(sw, sh, width, height, mode) {
    if (mode === 'stretch') return {x: 0, y: 0, w: width, h: height};
    const scale = mode === 'cover' ? Math.max(width / sw, height / sh) : Math.min(width / sw, height / sh);
    const w = sw * scale, h = sh * scale;
    return {x: (width - w) / 2, y: (height - h) / 2, w, h};
  }

  function samplePixels(source, width, height, mode, smooth) {
    const node = canvas(width, height);
    const ctx = node.getContext('2d', {willReadFrequently: true});
    const {x, y, w, h} = placement(source.width, source.height, width, height, mode);
    ctx.imageSmoothingEnabled = smooth;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, x, y, w, h);
    return ctx.getImageData(0, 0, width, height).data;
  }

  function makeSample() {
    const node = canvas(32, 32), ctx = node.getContext('2d');
    function poly(color, points) {
      ctx.fillStyle = color;
      for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
        let inside = false;
        for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
          const [a, b] = points[i], [c, d] = points[j];
          if ((b > y + .5) !== (d > y + .5) &&
              x + .5 < (c - a) * (y + .5 - b) / (d - b) + a) inside = !inside;
        }
        if (inside) ctx.fillRect(x, y, 1, 1);
      }
    }
    function block(color, x, y, w, h = w) {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, h);
    }
    const forest = '#285947', moss = '#487C5C', sun = '#F7CD7A', shadow = '#653B32',
      orange = '#EB7A42', dark = '#AC4E30', bright = '#F59855', milk = '#FFE9BD', blush = '#EB8767';
    poly(forest, [[4,1],[28,1],[28,2],[30,2],[30,4],[31,4],[31,28],[30,28],[30,30],[28,30],[28,31],
      [4,31],[4,30],[2,30],[2,28],[1,28],[1,4],[2,4],[2,2],[4,2]]);
    for (let x = 3; x < 30; x += 2) { block(moss,x,3,1); block(moss,x,28,1); }
    for (let y = 5; y < 28; y += 2) { block(moss,3,y,1); block(moss,28,y,1); }
    block(sun,25,6,1,5); block(sun,23,8,5,1); block(sun,5,17,1,3); block(sun,4,18,3,1);
    block(moss,7,7,1); block(moss,26,13,1); block(sun,24,23,1); block(moss,7,25,1);
    poly(shadow, [[7,8],[12,11],[15,13],[18,13],[22,10],[25,8],[25,17],[26,19],[26,22],[22,24],
      [19,26],[13,26],[10,24],[6,22],[6,19],[7,17]]);
    poly(orange, [[8,10],[13,13],[15,15],[18,15],[21,12],[24,10],[24,18],[25,20],[23,22],[19,24],
      [16,25],[13,24],[9,22],[7,20],[8,17]]);
    poly(dark, [[9,12],[13,15],[10,17],[9,17]]);
    poly(dark, [[23,12],[23,17],[22,17],[19,15]]);
    poly(bright, [[11,17],[14,15],[19,15],[22,17],[21,20],[17,22],[14,22]]);
    poly(milk, [[7,20],[9,18],[13,19],[15,21],[16,22],[17,21],[19,19],[23,18],[25,20],[23,22],
      [19,24],[17,25],[15,25],[13,24],[9,22]]);
    block(shadow,11,19,2,2); block(shadow,19,19,2,2);
    block(shadow,15,22,2,1); block(shadow,16,23,1,1);
    block(blush,9,21,2,1); block(blush,21,21,2,1);
    return node;
  }

  function ink(hex) {
    const [r, g, b] = parseHex(hex).map(c => {
      const f = c / 255;
      return f <= .04045 ? f / 12.92 : ((f + .055) / 1.055) ** 2.4;
    });
    return .2126 * r + .7152 * g + .0722 * b > .179 ? '#000000' : '#ffffff';
  }

  function fittedText(ctx, value, x, y, maxWidth, size, family = sans) {
    ctx.font = '650 ' + size + 'px ' + family;
    ctx.fillText(value, x, y, Math.max(1, maxWidth));
  }

  function ray(ctx, color, thickness, x1, y1, x2, y2) {
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = thickness;
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  function boardLines(ctx, {left, top, width, height}, {x, y, size}, board) {
    const right = x + width * size, bottom = y + height * size;
    ctx.setLineDash([5, 3]);
    for (let col = board - left % board; col < width; col += board) {
      ray(ctx, '#be4c2c', 1.8, x + size * col, y, x + size * col, bottom);
    }
    for (let row = board - top % board; row < height; row += board) {
      ray(ctx, '#be4c2c', 1.8, x, y + size * row, right, y + size * row);
    }
    ctx.setLineDash([]);
  }

  function boardSurface(ctx, {width, height}, {x, y, size}) {
    const boardWidth = width * size, boardHeight = height * size;
    ctx.fillStyle = '#edf2e9';
    ctx.fillRect(x, y, boardWidth, boardHeight);
    if (size < 3) return;
    ctx.beginPath();
    for (let col = 1; col < width; col++) {
      const lineX = x + size * col;
      ctx.moveTo(lineX, y);
      ctx.lineTo(lineX, y + boardHeight);
    }
    for (let row = 1; row < height; row++) {
      const lineY = y + size * row;
      ctx.moveTo(x, lineY);
      ctx.lineTo(x + boardWidth, lineY);
    }
    ctx.strokeStyle = '#c4d0c2';
    ctx.lineWidth = .6;
    ctx.stroke();
  }

  function pattern(ctx, project, area, opt) {
    const {x, y, size, mode = 'chart', grid, codes, rulers, boards,
      highlight = null, progress, outline = true, transparent = false} = opt;
    const {left, top, width, height} = area;
    const right = x + width * size, bottom = y + height * size;
    if (!transparent) {
      ctx.fillStyle = mode === 'bead' ? '#dce9d7' : '#fafcf8';
      ctx.fillRect(x, y, width * size, height * size);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let row = 0; row < height; row++) {
      for (let col = 0; col < width; col++) {
        const i = (row + top) * project.width + left + col;
        const color = project.cells[i];
        const cx = x + col * size, cy = y + row * size;
        const midX = cx + size / 2, midY = cy + size / 2;
        if (color === EMPTY) {
          if (mode === 'bead' && size > 5) {
            ctx.fillStyle = '#aabfa4';
            ctx.beginPath();
            ctx.arc(midX, midY, size * .085, 0, Math.PI * 2);
            ctx.fill();
          }
          continue;
        }
        const {hex, code} = project.palette.colors[color];
        ctx.fillStyle = hex;
        if (highlight?.size && !highlight.has(code)) {
          ctx.globalAlpha = .15;
          if (mode === 'bead' && size >= 4) {
            ctx.beginPath();
            ctx.arc(midX, midY, size * .438, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.fillRect(cx, cy, size, size);
          }
          ctx.globalAlpha = 1;
          continue;
        }
        if (mode === 'bead' && size >= 4) {
          ctx.beginPath();
          ctx.arc(midX, midY + size * .042, size * .446, 0, Math.PI * 2);
          ctx.fillStyle = '#24352d47';
          ctx.fill();
          ctx.beginPath();
          ctx.arc(midX, midY, size * .438, 0, Math.PI * 2);
          ctx.fillStyle = hex;
          ctx.fill();
          ctx.beginPath();
          ctx.arc(midX, midY, size * .385, Math.PI * 1.03, Math.PI * 1.76);
          ctx.lineWidth = Math.max(.65, size * .045);
          ctx.strokeStyle = '#ffffff55';
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(midX, midY, size * .146, 0, Math.PI * 2);
          ctx.fillStyle = '#384f3d';
          ctx.fill();
        } else {
          ctx.fillRect(cx, cy, size + .3, size + .3);
        }
        if (progress && project.done[i] && size >= 5) {
          ctx.fillStyle = '#effcf0bc';
          ctx.fillRect(cx, cy, size, size);
          ray(ctx, '#265643', Math.max(1, size * .08), cx + .2 * size, cy + .53 * size, cx + .41 * size, cy + .72 * size);
          ray(ctx, '#265643', Math.max(1, size * .08), cx + .41 * size, cy + .72 * size, cx + .8 * size, cy + .3 * size);
        } else if (codes && size >= 9) {
          ctx.fillStyle = ink(hex);
          fittedText(ctx, code, midX, midY + size * .035, size * .96, Math.min(21, Math.max(5, size * .49)), mono);
        }
      }
    }
    if (grid && mode !== 'bead') {
      for (let col = 0; col <= width; col++) {
        const major = col > 0 && (col + left) % 5 === 0;
        ray(ctx, major ? '#597463bd' : '#7b918285', major ? 1.25 : .75, x + size * col, y, x + size * col, bottom);
      }
      for (let row = 0; row <= height; row++) {
        const major = row > 0 && (row + top) % 5 === 0;
        ray(ctx, major ? '#597463bd' : '#7b918285', major ? 1.25 : .75, x, y + size * row, right, y + size * row);
      }
    }
    if (boards) boardLines(ctx, area, opt, project.board);
    if (outline) {
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#637a65';
      ctx.strokeRect(x, y, width * size, height * size);
    }
    if (!rulers) return;
    const every = size >= 22 ? 1 : size >= 8 ? 5 : size >= 3 ? 10 : 20;
    ctx.fillStyle = opt.labelInk ?? '#496450';
    const labelSize = Math.min(18, Math.max(8, size * .57));
    for (let col = 0; col < width; col++) {
      const label = col + left + 1;
      if (col === 0 || label % every === 0) fittedText(ctx, label, x + (col + .5) * size, y - 10, 30, labelSize, mono);
    }
    for (let row = 0; row < height; row++) {
      const label = row + top + 1;
      if (row === 0 || label % every === 0) fittedText(ctx, label, x - 13, y + (row + .5) * size, 28, labelSize, mono);
    }
  }

  function heading(ctx, title, sub, x, y, width) {
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#24382b';
    fittedText(ctx, title, x, y, width, 36);
    ctx.fillStyle = '#536858';
    fittedText(ctx, sub, x, y + 53, width, 22);
  }

  function legend(ctx, rows, x, y, width, rowHeight, columns, withProgress = false) {
    const colWidth = width / columns;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    rows.forEach((row, i) => {
      const cx = x + i % columns * colWidth;
      const cy = y + Math.floor(i / columns) * rowHeight;
      ctx.fillStyle = row.hex;
      ctx.fillRect(cx + 2, cy + 3, rowHeight * .61, rowHeight * .61);
      ctx.strokeStyle = '#758271';
      ctx.lineWidth = 1;
      ctx.strokeRect(cx + 2, cy + 3, rowHeight * .61, rowHeight * .61);
      ctx.fillStyle = '#263729';
      const text = row.code + '  × ' + row.quantity + (withProgress ? '  / 剩 ' + (row.quantity - row.completed) : '');
      fittedText(ctx, text, cx + 11 + rowHeight * .61, cy + 3 + rowHeight * .31, colWidth - rowHeight * .61 - 20,
        Math.min(23, rowHeight * .55));
    });
  }

  function drawChart(project, opt) {
    const {width, height} = project;
    const size = Math.min(36, Math.floor(4000 / Math.max(width, height)));
    const pad = 40, top = 122;
    const imageWidth = Math.max(620, width * size + 2 * pad);
    const {rows, total} = count(project);
    const colCount = Math.max(1, Math.min(10, Math.floor((imageWidth - 2 * pad) / 185)));
    const legendHeight = opt.legend && rows.length ? 48 + Math.ceil(rows.length / colCount) * 32 : 0;
    const imageHeight = top + size * height + pad + legendHeight;
    const node = canvas(imageWidth, imageHeight);
    const ctx = node.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, imageWidth, imageHeight);
    heading(ctx, project.name, project.palette.label + '  /  ' + width + ' × ' + height + ' 格  /  ' + total + ' 颗',
      pad, 18, imageWidth - 2 * pad);
    pattern(ctx, project, {left: 0, top: 0, width, height}, {...opt, x: pad, y: top, size});
    if (legendHeight) {
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#24382b';
      fittedText(ctx, '材料清单', pad, top + size * height + 23, 220, 23);
      legend(ctx, rows, pad, top + size * height + 57, imageWidth - 2 * pad, 32, colCount);
    }
    return node;
  }

  function drawPixels(project) {
    const node = canvas(project.width, project.height);
    const ctx = node.getContext('2d');
    project.cells.forEach((color, i) => {
      if (color === EMPTY) return;
      ctx.fillStyle = project.palette.colors[color].hex;
      ctx.fillRect(i % project.width, Math.floor(i / project.width), 1, 1);
    });
    return node;
  }

  function toBlob(node, type = 'image/png', quality) {
    return new Promise((resolve, reject) => node.toBlob(blob =>
      blob ? resolve(blob) : reject(new Error('图纸太大，无法生成当前格式。')), type, quality));
  }

  function writePdf(images) {
    const parts = [];
    const offsets = [0];
    let byteLength = 0;
    const encoder = new TextEncoder();
    function append(content) {
      const bytes = typeof content === 'string' ? encoder.encode(content) : content;
      parts.push(bytes);
      byteLength += bytes.byteLength;
    }
    function object(header, bytes) {
      const id = offsets.length;
      offsets.push(byteLength);
      append(id + ' 0 obj\n' + header);
      if (bytes) {
        append('\nstream\n');
        append(bytes);
        append('\nendstream');
      }
      append('\nendobj\n');
    }
    append('%PDF-1.4\n');
    append(new Uint8Array([37, 226, 227, 207, 211, 10]));
    object('<< /Type /Catalog /Pages 2 0 R >>');
    const children = images.map((_, i) => (3 + i * 3) + ' 0 R').join(' ');
    object('<< /Type /Pages /Count ' + images.length + ' /Kids [' + children + '] >>');
    images.forEach((image, i) => {
      const pageId = 3 + i * 3;
      object('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /I ' +
        (pageId + 1) + ' 0 R >> >> /Contents ' + (pageId + 2) + ' 0 R >>');
      object('<< /Type /XObject /Subtype /Image /Width ' + image.width + ' /Height ' + image.height +
        ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + image.bytes.byteLength + ' >>', image.bytes);
      const content = encoder.encode('q\n595.28 0 0 841.89 0 0 cm\n/I Do\nQ\n');
      object('<< /Length ' + content.byteLength + ' >>', content);
    });
    const xref = byteLength;
    append('xref\n0 ' + offsets.length + '\n0000000000 65535 f \n');
    offsets.slice(1).forEach(offset => append(String(offset).padStart(10, '0') + ' 00000 n \n'));
    append('trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    return new Blob(parts, {type: 'application/pdf'});
  }

  async function buildPdf(project, opt) {
    const pageW = 1240, pageH = 1754;
    const cellSize = 31, gridTop = 181, legendRow = 33;
    const {rows, total} = count(project);
    const pages = tiles(project.width, project.height, 36, 48).map(area => ({area}));
    if (opt.legend && rows.length) {
      const legendTop = gridTop + project.height * cellSize + 68;
      if (pages.length === 1 && legendTop + Math.ceil(rows.length / 3) * legendRow <= pageH - 75) {
        pages[0].rows = rows;
        pages[0].legendTop = legendTop;
      } else {
        for (let i = 0; i < rows.length; i += 132) pages.push({rows: rows.slice(i, i + 132)});
      }
    }
    const page = canvas(pageW, pageH), ctx = page.getContext('2d', {alpha: false});
    const files = [];
    for (const [i, info] of pages.entries()) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, pageW, pageH);
      const {area, legendTop} = info;
      heading(ctx, area ? project.name : project.name + ' · 材料清单',
        project.palette.label + '  /  ' + project.width + ' × ' + project.height + ' 格  /  ' + total + ' 颗',
        56, 49, pageW - 112);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#374b3e';
      if (area) {
        fittedText(ctx, '列 ' + (area.left + 1) + '–' + (area.left + area.width) +
          '    行 ' + (area.top + 1) + '–' + (area.top + area.height), 56, 138, 1100, 24);
        pattern(ctx, project, area, {...opt, mode: 'chart', x: 65, y: gridTop,
          size: cellSize, grid: true, rulers: true});
        if (legendTop) {
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.fillStyle = '#374b3e';
          fittedText(ctx, '材料清单', 56, legendTop - 37, pageW - 112, 24);
        }
      }
      if (info.rows) legend(ctx, info.rows, 56, legendTop ?? 148, pageW - 112, legendRow, 3, opt.progress);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = '#374b3e';
      fittedText(ctx, (i + 1) + ' / ' + pages.length, pageW - 56, pageH - 45, 130, 22);
      const encoded = await toBlob(page, 'image/jpeg', .96);
      files.push({width: pageW, height: pageH, bytes: new Uint8Array(await encoded.arrayBuffer())});
    }
    return writePdf(files);
  }

  globalThis.BeadRender = {canvas, placement, samplePixels, makeSample, boardSurface, pattern, drawChart, drawPixels,
    toBlob, buildPdf};
})();

