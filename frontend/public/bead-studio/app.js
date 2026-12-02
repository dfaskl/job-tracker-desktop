'use strict';

(() => {
  const C = BeadCore, R = BeadRender;
  const android = globalThis.DougeAndroid ?? null;
  const nativeExports = new Map();
  const galleryAvailable = android?.hasGallery() === true;
  const $ = id => document.getElementById(id);
  const one = selector => document.querySelector(selector);
  const all = selector => Array.from(document.querySelectorAll(selector));
  const icons = {
    shield: '<path d="M12 22s7-3 7-11V5l-7-3-7 3v6c0 8 7 11 7 11Z"/><path d="m9 12 2 2 4-4"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.1 9a2.95 2.95 0 1 1 4.4 2.5c-1 .6-1.5 1.1-1.5 2.5m0 3h.01"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v2M3 7v11a2 2 0 0 0 2 2h13a2 2 0 0 0 1.9-1.5l1.7-6A1.2 1.2 0 0 0 20.4 11H7l-2 7"/>',
    download: '<path d="M12 3v12m-4-4 4 4 4-4M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
    spark: '<path d="m12 2 2.2 6.8L21 11l-6.8 2.2L12 20l-2.2-6.8L3 11l6.8-2.2L12 2ZM19 15l1 2.5 2.5 1L20 19.6 19 22l-1-2.4-2.5-1.1 2.5-1 1-2.5Z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>',
    sliders: '<path d="M4 7h5m4 0h7M4 17h9m4 0h3"/><circle cx="11" cy="7" r="2"/><circle cx="15" cy="17" r="2"/>',
    upload: '<path d="M12 16V4m-4 4 4-4 4 4M4 14v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5"/>',
    grid: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 12h16M12 4v16"/>',
    pencil: '<path d="m15.8 4.2 4 4L9 19l-5 1 1-5L15.8 4.2Zm-2.5 2.5 4 4"/>',
    bead: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.5"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="9" r="1.5"/><path d="m3 17 5-4 3 2 4-4 6 6"/>',
    undo: '<path d="M4 11h10a5 5 0 0 1 0 10m-5-5-5-5 5-5"/>',
    redo: '<path d="M20 11H10a5 5 0 0 0 0 10m5-5 5-5-5-5"/>',
    hand: '<path d="M8 13V6a1.5 1.5 0 0 1 3 0v5m0 0V4a1.5 1.5 0 0 1 3 0v7m0 0V6a1.5 1.5 0 0 1 3 0v6m0 0V9a1.5 1.5 0 0 1 3 0v6c0 4-2 7-6 7h-2c-3 0-5-2-7-5l-2-3a1.5 1.5 0 0 1 2.4-1.8L8 15"/>',
    eraser: '<path d="m4.7 12.6 7.9-8a2 2 0 0 1 2.8 0l4 4a2 2 0 0 1 0 2.8l-7.9 7.9H8l-3.3-3.9a2 2 0 0 1 0-2.8ZM8 9.3l7 7M12 19.3h8"/>',
    fill: '<path d="m4 13 8-8 7 7-8 8a1 1 0 0 1-1.5 0L4 14.5a1 1 0 0 1 0-1.5ZM3.5 14H17M10 3l4 4m7 9s-2 2.1-2 3.2a2 2 0 1 0 4 0C23 18.1 21 16 21 16Z"/>',
    pipette: '<path d="m10 7 7 7m-5-5 4-4a2 2 0 0 1 3 3l-4 4m-4-3-6 6-1 5 5-1 6-6"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    resize: '<path d="M13 4h7v7m0-7-7 7M4 13v7h7m-7 0 7-7"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5 9-5Zm9 9-9 5-9-5m18 4-9 5-9-5"/>',
    swap: '<path d="M3 8h17m-4-4 4 4-4 4M21 16H4m4-4-4 4 4 4"/>',
    close: '<path d="m5 5 14 14M19 5 5 19"/>',
    document: '<path d="M6 3h8l4 4v14H6V3Zm8 0v5h4M9 12h6m-6 4h6"/>',
    cloud: '<path d="M7 18h10a4 4 0 0 0 .8-7.92A5.5 5.5 0 0 0 7.1 8.8 3.6 3.6 0 0 0 7 18Z"/>',
    save: '<path d="M5 3h11l3 3v15H5V3Z"/><path d="M8 3v5h8V3"/><path d="M8 21v-7h8v7"/>'
  };
  function decorate(scope = document) {
    for (const node of scope.querySelectorAll('[data-icon]')) {
      node.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        icons[node.dataset.icon] + '</svg>';
    }
  }
  function element(tag, content, className) {
    const node = document.createElement(tag);
    if (content != null) node.textContent = content;
    if (className) node.className = className;
    return node;
  }

  const settingsKey = 'bead-pattern-studio.v1';
  const $canvas = $('canvas'), $stage = $('stage'), $dialog = $('dialog'), $gridSize = $('grid-size');
  const $generate = $('generate-chart');
  const pages = all('[data-page]');
  const navLinks = all('.bottom-nav a');
  const ctx = $canvas.getContext('2d');
  const basePalettes = BeadPalettes.map(entry => ({...entry, colors: C.paletteOf(entry.colors)}));
  const compareColorCodes = new Intl.Collator('zh-CN', {numeric: true}).compare;
  // Retain the edit guard in undo snapshots without adding it to exported project JSON.
  const manualEdits = Symbol('manualEdits');
  const highlighted = new Set();
  let project, source = null, sourceToken = 0, view = 'bead', tool = 'hand',
    activeColor = 0, keyboardCell = null, hoverCell = null, gesture = null;
  let history = C.history(), zoom = 1, panX = 0, panY = 0, frame = 0, geometry;
  let resizeBasis = null, originalProject = null;
  let generationRun = 0, generating = false, currentCount, toastTimer, serializedSource = null, dialogFocus = null;
  let currentPage;
  let activeCloudPatternId = null, activeCloudImageId = null, cloudTab = 'patterns', cloudBusy = false;
  let cloudPatterns = [], cloudImages = [];
  const viewInputs = ['show-grid', 'show-codes', 'show-rulers'];
  const conversionInputs = ['palette', 'sampling', 'placement'];
  let conversion;

  function showPage({focus = true} = {}) {
    const id = location.hash === '#materials' ? 'project' : location.hash.slice(1);
    const page = pages.find(panel => panel.id === id) ?? pages[0];
    if (currentPage === page) return;
    currentPage = page;
    for (const panel of pages) panel.hidden = panel !== page;
    for (const link of navLinks) {
      if (link.hash === '#' + page.id) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    if (focus) $(page.getAttribute('aria-labelledby')).focus({preventScroll: true});
    window.scrollTo(0, 0);
    if (page.id === 'workspace') scheduleDraw();
    if (page.id === 'cloud') refreshCloudLibrary({silent: false});
  }

  function navigateTo(id) {
    if (currentPage?.id === id) return;
    location.hash = id;
    showPage();
  }

  function readSourceImage(url) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('无法读取图片。请选择有效的 PNG、JPG、WebP、GIF、BMP 或 AVIF。'));
      image.src = url;
    });
  }

  function save() {
    const record = {project, serializedSource,
      cloudPatternId: activeCloudPatternId,
      cloudImageId: activeCloudImageId,
      options: Object.fromEntries(viewInputs.map(id => [id, $(id).checked])),
      conversion: {...conversion, size: Number($gridSize.value)},
      manualDirty: Boolean(project[manualEdits])};
    if (originalProject) record.originalProject = originalProject;
    try {
      localStorage.setItem(settingsKey, JSON.stringify(record));
      $('local-status').lastChild.textContent = '本地已保存';
      $('local-status').removeAttribute('title');
    } catch {
      try {
        localStorage.setItem(settingsKey, JSON.stringify({...record, serializedSource: null}));
        $('local-status').lastChild.textContent = '图纸已保存';
        $('local-status').title = '浏览器存储空间不足，原图未保存在本地。';
      } catch {
        $('local-status').lastChild.textContent = '本地保存不可用';
        $('local-status').title = '可通过导出项目 JSON 保存进度。';
      }
    }
  }

  function announce(message) {
    const toast = $('toast');
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.hidden = false;
    toastTimer = setTimeout(() => { toast.hidden = true; }, 4700);
  }

  function setSource(next, data) {
    source = next;
    serializedSource = data;
    const thumb = $('source-thumb');
    thumb.hidden = !source;
    thumb.classList.toggle('sample-preview', source?.sample === true);
    $('upload-icon').hidden = !!source;
    $('source-title').textContent = source ? source.name : '上传图片';
    $('source-hint').textContent = source ? source.originalWidth + ' × ' + source.originalHeight + ' px · 点击换图' :
      '点击或拖入 PNG、JPG、WebP';
    $('upload').title = source?.name ?? '上传图片';
    if (source) {
      thumb.src = data?.dataUrl ?? source.image.toDataURL();
    } else {
      thumb.removeAttribute('src');
    }
    if (!source && view === 'source') setView('bead');
    syncGenerateButton();
    syncControls();
    scheduleDraw();
  }

  function sampleSource() {
    return {image: R.makeSample(), name: '林间小狐 · 示例', originalWidth: 32, originalHeight: 32, sample: true};
  }

  function restoreConversion(saved) {
    $('palette').replaceChildren(...basePalettes.map(entry => {
      const item = element('option', entry.label);
      item.value = entry.id;
      return item;
    }));
    const wanted = saved?.conversion?.palette;
    const sampling = saved?.conversion?.sampling ?? saved?.options?.sampling;
    const placement = saved?.conversion?.placement ?? saved?.options?.placement;
    conversion = {
      palette: basePalettes.find(entry => entry.id === wanted)?.id ??
        basePalettes.find(entry => entry.id === project?.palette.id)?.id ?? basePalettes[0].id,
      sampling: sampling === 'sharp' ? 'sharp' : 'smooth',
      placement: ['cover', 'stretch'].includes(placement) ? placement : 'contain'
    };
    for (const id of conversionInputs) $(id).value = conversion[id];
  }

  function selectedPalette() {
    return basePalettes.find(entry => entry.id === conversion.palette);
  }

  function syncControls() {
    $('source-view').disabled = !source;
    $('color-filters').hidden = view === 'source';
    updateSizeReadout();
    $('undo').disabled = !history.canUndo();
    $('redo').disabled = !history.canRedo();
    $('export-csv').disabled = !currentCount?.total;
    $('replace').disabled = !currentCount?.total;
    $('canvas-progress').hidden = !currentCount?.completed && tool !== 'done';
    $('reset-progress').disabled = !currentCount?.completed;
    for (const button of all('[data-view]')) button.setAttribute('aria-pressed', String(button.dataset.view === view));
    for (const button of all('[data-tool]')) {
      button.setAttribute('aria-pressed', String(button.dataset.tool === tool));
      button.disabled = view === 'source' && button.dataset.tool !== 'hand';
    }
    for (const id of viewInputs) $(id).disabled = view === 'source';
    $('show-grid').disabled = view !== 'chart';
    const {code, hex} = project.palette.colors[activeColor];
    const colorReadout = $('active-color');
    if (colorReadout.value !== code) colorReadout.value = code;
    $('active-swatch').style.setProperty('--swatch', hex);
    const panHint = '拖动平移，用下方按钮缩放';
    const toolHints = {hand: panHint, pen: '单击或拖动画笔', erase: '单击或拖动擦除', fill: '点击填充相连的同色格',
      pick: '点击图纸色块吸取色号',
      done: highlighted.size ? '仅标记筛选色 · 点击或拖动' : '单击或拖动标记，重复点击取消'};
    $('canvas-help').textContent = view === 'source' ? panHint : toolHints[tool];
    $canvas.dataset.cursor = gesture?.pan ? 'grabbing' : view === 'source' || tool === 'hand' ? '' : 'crosshair';
    syncCloudButtons();
  }

  function syncProjectFields() {
    $('project-name').value = project.name;
    $gridSize.max = project.board;
    $gridSize.value = Math.max(project.width, project.height);
    $('board').value = project.board;
  }

  function renderMaterials() {
    const list = $('materials-list');
    if (!currentCount.rows.length) {
      list.replaceChildren(element('p', '画布上还没有拼豆。', 'empty-list'));
      return;
    }
    const groups = new Map();
    for (const row of currentCount.rows) {
      const prefix = row.code.match(/^\p{L}+(?=[_.-]?\p{N})|^\p{N}+(?=[_.-])/u)?.[0].toUpperCase() ?? '';
      if (!groups.has(prefix)) groups.set(prefix, []);
      groups.get(prefix).push(row);
    }
    const prefixes = [...groups.keys()].filter(Boolean).sort(compareColorCodes);
    if (groups.has('')) prefixes.push('');
    const fragment = document.createDocumentFragment();
    for (const prefix of prefixes) {
      const heading = prefix ? prefix + ' 系列' : '其他色号';
      const section = element('section', null, 'material-series');
      section.setAttribute('aria-label', heading);
      const colors = element('ul', null, 'material-series-colors');
      colors.setAttribute('role', 'list');
      const rows = groups.get(prefix).sort((a, b) => compareColorCodes(a.code, b.code));
      for (const row of rows) {
        const color = element('li', null, 'material-color');
        const swatch = element('span', null, 'swatch');
        swatch.setAttribute('aria-hidden', 'true');
        swatch.style.setProperty('--swatch', row.hex);
        const quantity = row.quantity.toLocaleString('zh-CN') + ' 颗';
        color.append(swatch, element('span', row.code, 'swatch-code'), element('span', quantity, 'material-quantity'));
        colors.append(color);
      }
      section.append(element('h3', heading), colors);
      fragment.append(section);
    }
    list.replaceChildren(fragment);
  }

  function syncColorFilters() {
    for (const checkbox of $('color-filter-list').querySelectorAll('input')) {
      checkbox.checked = highlighted.has(checkbox.value);
    }
    $('reset-color-filter').disabled = highlighted.size === 0;
  }

  function renderColorFilters(rows) {
    const list = $('color-filter-list');
    const scrollTop = list.scrollTop;
    const focusedCode = list.contains(document.activeElement) ? document.activeElement.value : null;
    const fragment = document.createDocumentFragment();
    let focusTarget;
    for (const row of rows) {
      const item = element('li');
      const label = element('label', null, 'color-filter-option');
      label.title = row.code + ' · ' + row.quantity + ' 颗';
      const checkbox = element('input');
      checkbox.type = 'checkbox';
      checkbox.value = row.code;
      const swatch = element('span', null, 'swatch');
      swatch.style.setProperty('--swatch', row.hex);
      label.append(checkbox, swatch, element('span', row.code, 'swatch-code'));
      item.append(label);
      fragment.append(item);
      if (row.code === focusedCode) focusTarget = checkbox;
    }
    if (!rows.length) fragment.append(element('li', '无色号', 'empty-list'));
    list.replaceChildren(fragment);
    syncColorFilters();
    list.scrollTop = scrollTop;
    focusTarget?.focus({preventScroll: true});
  }

  function updateHighlight() {
    syncColorFilters();
    syncControls();
    scheduleDraw();
  }

  function refreshMaterials() {
    currentCount = C.count(project);
    const {total, rows, completed} = currentCount;
    if (highlighted.size) {
      const used = new Set(rows.map(row => row.code));
      for (const code of highlighted) if (!used.has(code)) highlighted.delete(code);
    }
    $('total').textContent = total.toLocaleString('zh-CN');
    $('used').textContent = rows.length;
    $('material-size').textContent = project.width + ' × ' + project.height + ' 格';
    $('progress-text').value = completed + ' / ' + total;
    renderMaterials();
    renderColorFilters(rows);
  }

  function update({fields = false, resetView = false, persist = true} = {}) {
    if (fields) syncProjectFields();
    if (resetView) resetZoom();
    refreshMaterials();
    syncControls();
    updateCellInfo(hoverCell);
    scheduleDraw();
    if (persist) save();
  }

  function commit(next, config = {}) {
    if (next === project) return;
    if (!config.keepResizeBasis) resizeBasis = null;
    next[manualEdits] = config.manual ?? project[manualEdits];
    history.push(project);
    if (next.palette.id !== project.palette.id) highlighted.clear();
    project = next;
    if (activeColor >= project.palette.colors.length) activeColor = 0;
    if (config.fields) {
      keyboardCell = null;
      hoverCell = null;
    }
    update(config);
  }

  function startProject(next, nextSource = null, sourceData = null, {cloudPatternId = null, cloudImageId = null} = {}) {
    sourceToken++;
    activeCloudPatternId = cloudPatternId;
    activeCloudImageId = cloudImageId;
    $('project-tools').open = false;
    history = C.history();
    resizeBasis = null;
    highlighted.clear();
    keyboardCell = null;
    hoverCell = null;
    project = next;
    project[manualEdits] = false;
    activeColor = C.count(project).rows[0]?.index ?? 0;
    setSource(nextSource, sourceData);
    setView('bead');
    setTool('hand');
    update({fields: true, resetView: true});
  }

  function newSample() {
    const next = sampleSource(), palette = basePalettes[0];
    const cells = C.quantize(R.samplePixels(next.image, 32, 32, 'contain', false), 32, 32, palette.colors, {clean: true});
    return {next, design: C.makeProject({name: '林间小狐', width: 32, height: 32, palette, cells})};
  }

  function startSample() {
    const {next, design} = newSample();
    startProject(design, next, {sample: true});
  }

  function resetZoom() {
    zoom = 1;
    panX = 0;
    panY = 0;
    $('zoom-value').value = '100%';
  }

  function setView(value) {
    if (value === 'source' && !source) return;
    if (view !== value) {
      view = value;
      keyboardCell = null;
      hoverCell = null;
      resetZoom();
    }
    syncControls();
    updateCellInfo(null);
    scheduleDraw();
  }

  function setTool(value) {
    tool = value;
    if (view === 'source' && value !== 'hand') setView('chart');
    syncControls();
    scheduleDraw();
  }

  function activateTool(value) {
    if (gesture) return;
    if (value === 'pen' || value === 'fill') showColors(value);
    else setTool(value);
  }

  function scheduleDraw() {
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function draw() {
    frame = 0;
    const w = $canvas.clientWidth, h = $canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    if ($canvas.width !== Math.round(w * dpr) || $canvas.height !== Math.round(h * dpr)) {
      $canvas.width = Math.round(w * dpr);
      $canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const isSource = view === 'source' && source;
    const width = isSource ? source.image.width : project.width;
    const height = isSource ? source.image.height : project.height;
    const board = project.board;
    const frameWidth = isSource ? width : board;
    const frameHeight = isSource ? height : board;
    const horizontal = w < 500 ? 80 : 112;
    const vertical = h < 370 ? 75 : 69;
    const shift = w < 500 ? 24 : 12;
    const lift = h < 370 ? 10 : 0;
    const fit = Math.min(Math.max(1, w - horizontal) / frameWidth,
      Math.max(1, h - vertical) / frameHeight,
      isSource ? Infinity : 22);
    const size = fit * zoom;
    const x = (w - frameWidth * size) / 2 + panX + shift, y = (h - frameHeight * size) / 2 + panY - lift;
    geometry = {x, y, size, width, height};
    ctx.save();
    ctx.shadowColor = '#213a2928';
    ctx.shadowBlur = 20;
    ctx.shadowOffsetY = 7;
    ctx.fillStyle = isSource || view === 'bead' ? '#dce9d7' : '#fafcf8';
    ctx.fillRect(x, y, frameWidth * size, frameHeight * size);
    ctx.restore();
    if (isSource) {
      ctx.imageSmoothingEnabled = !source.sample;
      ctx.drawImage(source.image, x, y, width * size, height * size);
      return;
    }
    R.boardSurface(ctx, {width: board, height: board}, {x, y, size});
    const left = Math.min(width, Math.max(0, Math.floor(-x / size) - 1));
    const top = Math.min(height, Math.max(0, Math.floor(-y / size) - 1));
    const right = Math.min(width, Math.max(left, Math.ceil((w - x) / size) + 1));
    const bottom = Math.min(height, Math.max(top, Math.ceil((h - y) / size) + 1));
    if (right > left && bottom > top) {
      R.pattern(ctx, project, {left, top, width: right - left, height: bottom - top}, {
        x: x + left * size, y: y + top * size, size, mode: view, grid: $('show-grid').checked,
        codes: $('show-codes').checked, rulers: $('show-rulers').checked,
        highlight: highlighted, progress: true, outline: false
      });
      ctx.strokeStyle = '#76917a';
      ctx.lineWidth = 1;
      ctx.strokeRect(x, y, width * size, height * size);
    }
    ctx.strokeStyle = '#76917a';
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, board * size, board * size);
    // Keep a visible cell cursor for keyboard editing and precise placement.
    const focused = keyboardCell ?? (tool !== 'hand' ? hoverCell : null);
    if (focused !== null) {
      const fx = x + (focused % width) * size, fy = y + Math.floor(focused / width) * size;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.strokeRect(fx + .5, fy + .5, size - 1, size - 1);
      ctx.strokeStyle = '#1e523b';
      ctx.lineWidth = 1;
      ctx.strokeRect(fx + .5, fy + .5, size - 1, size - 1);
    }
  }

  function zoomTo(factor, atX, atY) {
    const next = Math.min(16, Math.max(.25, zoom * factor));
    if (next === zoom) return;
    const w = $canvas.clientWidth, h = $canvas.clientHeight;
    const shift = w < 500 ? 24 : 12;
    const lift = h < 370 ? 10 : 0;
    const x = (atX ?? w / 2 + shift) - w / 2 - shift;
    const y = (atY ?? h / 2 - lift) - h / 2 + lift;
    panX = x + (panX - x) * (next / zoom);
    panY = y + (panY - y) * (next / zoom);
    zoom = next;
    $('zoom-value').value = Math.round(zoom * 100) + '%';
    scheduleDraw();
  }

  function cellAt(event) {
    if (!geometry) return null;
    const rect = $canvas.getBoundingClientRect();
    const {x, y, size, width, height} = geometry;
    const col = Math.floor((event.clientX - rect.left - x) / size);
    const row = Math.floor((event.clientY - rect.top - y) / size);
    if (col < 0 || row < 0 || col >= width || row >= height) return null;
    return row * width + col;
  }

  function updateCellInfo(index) {
    if (index === null || view === 'source' || project.cells[index] === undefined) {
      $('cell-info').value = project.width + ' × ' + project.height + ' 格';
      return;
    }
    const code = project.palette.colors[project.cells[index]]?.code ?? '空格';
    $('cell-info').value = (index % project.width + 1) + ', ' + (Math.floor(index / project.width) + 1) + ' · ' + code;
  }

  function selectColor(index, nextTool = 'pen') {
    const color = project.palette.colors[index];
    if (!color) return;
    activeColor = index;
    setTool(nextTool);
    announce('已选色号 ' + color.code);
  }

  function applyTool(index, stroke) {
    if (index === null) return;
    if (tool === 'done') {
      const color = project.palette.colors[project.cells[index]];
      if (!color || (highlighted.size && !highlighted.has(color.code))) return;
      const completed = stroke ? (stroke.completed ??= !project.done[index]) : !project.done[index];
      C.paint(project, index, completed, tool);
      return;
    }
    if (tool === 'pick') {
      if (project.cells[index] !== C.EMPTY) selectColor(project.cells[index]);
      return;
    }
    if (tool === 'hand') return;
    const color = tool === 'erase' ? C.EMPTY : activeColor;
    C.paint(project, index, color, tool);
  }

  function finalizeEdit(before) {
    if (!before) return;
    const cellsChanged = project.cells.some((value, i) => value !== before.cells[i]);
    const progressChanged = tool === 'done' && project.done.some((value, i) => value !== before.done[i]);
    if (!cellsChanged && !progressChanged) return;
    resizeBasis = null;
    if (cellsChanged) project[manualEdits] = true;
    history.push(before);
    update();
  }

  $canvas.addEventListener('pointerdown', event => {
    if (gesture || (event.button !== 0 && event.button !== 1)) return;
    if (frame) {
      cancelAnimationFrame(frame);
      draw();
    }
    const cell = cellAt(event);
    keyboardCell = null;
    const pan = view === 'source' || tool === 'hand' || event.button === 1;
    if (!pan && cell === null) return;
    event.preventDefault();
    $canvas.focus({preventScroll: true});
    keyboardCell = null;
    const continuous = ['pen', 'erase', 'done'].includes(tool);
    if (!pan && !continuous) {
      const previous = tool === 'pick' ? null : history.clone(project);
      applyTool(cell);
      finalizeEdit(previous);
      updateCellInfo(cell);
      scheduleDraw();
      return;
    }
    gesture = {id: event.pointerId, pan, x: event.clientX, y: event.clientY,
      before: pan ? null : history.clone(project), cell};
    $canvas.setPointerCapture(event.pointerId);
    if (!pan) applyTool(cell, gesture);
    syncControls();
    scheduleDraw();
  });

  $canvas.addEventListener('pointermove', event => {
    const cell = view === 'source' ? null : cellAt(event);
    hoverCell = cell;
    if (gesture?.id === event.pointerId) {
      if (gesture.pan) {
        panX += event.clientX - gesture.x;
        panY += event.clientY - gesture.y;
        gesture.x = event.clientX;
        gesture.y = event.clientY;
      } else if (cell !== null) {
        C.line(gesture.cell ?? cell, cell, project.width, index => applyTool(index, gesture));
        gesture.cell = cell;
      } else {
        gesture.cell = null;
      }
    }
    updateCellInfo(cell);
    scheduleDraw();
  });

  function release(event) {
    if (gesture?.id !== event.pointerId) return;
    const previous = gesture.before;
    gesture = null;
    finalizeEdit(previous);
    syncControls();
  }
  $canvas.addEventListener('pointerup', release);
  $canvas.addEventListener('pointercancel', release);
  $canvas.addEventListener('lostpointercapture', release);
  $canvas.addEventListener('pointerleave', () => { hoverCell = null; updateCellInfo(keyboardCell); scheduleDraw(); });
  $canvas.addEventListener('wheel', event => {
    if (event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const rect = $canvas.getBoundingClientRect();
    zoomTo(event.deltaY < 0 ? 1.14 : 1 / 1.14, event.clientX - rect.left, event.clientY - rect.top);
  }, {passive: false});

  $canvas.addEventListener('keydown', event => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const delta = {ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0]}[event.key];
    if (delta && (view === 'source' || tool === 'hand')) {
      event.preventDefault();
      panX -= delta[0] * 28;
      panY -= delta[1] * 28;
      scheduleDraw();
    } else if (delta) {
      event.preventDefault();
      const i = keyboardCell ?? hoverCell ?? 0;
      const x = Math.max(0, Math.min(project.width - 1, i % project.width + delta[0]));
      const y = Math.max(0, Math.min(project.height - 1, Math.floor(i / project.width) + delta[1]));
      keyboardCell = y * project.width + x;
      if (geometry) {
        const px = geometry.x + (x + .5) * geometry.size;
        const py = geometry.y + (y + .5) * geometry.size;
        panX += Math.min($canvas.clientWidth - 22, Math.max(22, px)) - px;
        panY += Math.min($canvas.clientHeight - 22, Math.max(22, py)) - py;
      }
      updateCellInfo(keyboardCell);
      scheduleDraw();
    } else if (view !== 'source' && tool !== 'hand' && (event.key === ' ' || event.key === 'Enter')) {
      event.preventDefault();
      const i = keyboardCell ?? hoverCell ?? 0;
      keyboardCell = i;
      const before = tool === 'pick' ? null : history.clone(project);
      applyTool(i);
      finalizeEdit(before);
      scheduleDraw();
    }
  });

  function moveHistory(mode) {
    if (gesture) return;
    const next = history[mode](project);
    if (next === project) return;
    resizeBasis = null;
    const changedShape = next.width !== project.width || next.height !== project.height || next.palette !== project.palette;
    const nameChanged = next.name !== project.name;
    const boardChanged = next.board !== project.board;
    if (next.palette.id !== project.palette.id) highlighted.clear();
    project = next;
    if (changedShape) {
      keyboardCell = null;
      hoverCell = null;
      activeColor = C.count(project).rows[0]?.index ?? 0;
    }
    if (nameChanged) $('project-name').value = project.name;
    if (boardChanged) $('board').value = project.board;
    update({fields: changedShape, resetView: changedShape || boardChanged});
  }

  function hasProtectedEdits() {
    return Boolean(project[manualEdits] || currentCount?.completed || gesture?.before);
  }

  function confirmRegeneration() {
    return !gesture?.before && (!hasProtectedEdits() ||
      window.confirm('重新生成会替换当前编辑和已拼标记，可撤销。继续生成吗？'));
  }

  function syncGenerateButton() {
    $generate.disabled = !source || generating;
    $('generate-label').textContent = generating ? '正在生成…' : '生成图纸';
  }

  function conversionSize() {
    return C.fitGridSize(source.originalWidth || source.image.width,
      source.originalHeight || source.image.height, C.dimension($gridSize.value, project.board));
  }

  function resizeFromChart() {
    return !source || hasProtectedEdits() || project.palette.id !== conversion.palette;
  }

  function chartSize() {
    const basis = resizeBasis ?? project;
    return C.fitGridSize(basis.width, basis.height, C.dimension($gridSize.value, project.board));
  }

  function updateSizeReadout() {
    if (Number($gridSize.max) !== project.board) $gridSize.max = project.board;
    const fromChart = resizeFromChart();
    const {width, height} = fromChart ? chartSize() : conversionSize();
    $('workspace-size-limit').textContent = '长边上限 ' + project.board + ' 格';
    $gridSize.setAttribute('aria-valuetext', '宽 ' + width + ' 格，高 ' + height + ' 格');
    $('grid-size-value').value = width + ' × ' + height + ' 格';
    $('grid-size-hint').textContent = currentCount?.completed ? '松手后确认是否清除已拼标记' :
      fromChart ? '按当前图纸比例 · 松手后更新' : '按原图比例 · 松手后更新图纸';
  }

  function applySize() {
    if (!resizeFromChart()) {
      save();
      return generate({resize: true});
    }
    const {width, height} = chartSize();
    if (width === project.width && height === project.height) return;
    if (gesture?.before ||
        (currentCount.completed && !window.confirm('调整尺寸会清除已拼格标记，可撤销。继续调整吗？'))) {
      $gridSize.value = Math.max(project.width, project.height);
      updateSizeReadout();
      if (!gesture?.before) save();
      return;
    }
    resizeBasis ??= project;
    const scaled = C.transform({...resizeBasis, board: project.board}, 'scale', width, height);
    keyboardCell = null;
    hoverCell = null;
    commit({...project, width, height, cells: scaled.cells, done: scaled.done},
      {manual: hasProtectedEdits(), keepResizeBasis: true});
    if (view === 'source') setView('chart');
    announce('已调整为 ' + width + ' × ' + height + ' 格。');
  }

  function projectName(file) {
    return file.replace(/\.[^.]+$/, '').trim().slice(0, 72) || '未命名图纸';
  }

  async function loadImage(file) {
    if (file.size > 32 * 1024 * 1024) throw new Error('图片太大，请选择 32 MB 以内的文件。');
    if (!(file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(file.name)) ||
        file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)) throw new Error('请选择受支持的位图图片。');
    const token = ++sourceToken;
    const url = URL.createObjectURL(file);
    try {
      const bitmap = await readSourceImage(url);
      if (token !== sourceToken) return;
      const originalWidth = bitmap.naturalWidth, originalHeight = bitmap.naturalHeight;
      if (!originalWidth || !originalHeight) throw new Error('无法读取图片尺寸。');
      const scale = Math.min(1, 1600 / Math.max(originalWidth, originalHeight));
      const image = R.canvas(Math.max(1, Math.round(originalWidth * scale)), Math.max(1, Math.round(originalHeight * scale)));
      const imageCtx = image.getContext('2d', {willReadFrequently: true});
      imageCtx.imageSmoothingQuality = 'high';
      imageCtx.drawImage(bitmap, 0, 0, image.width, image.height);
      let dataUrl = image.toDataURL('image/png');
      if (dataUrl.length > 3_000_000) dataUrl = image.toDataURL('image/webp', .94);
      if (!allowReplaceDesign()) return;
      activeCloudPatternId = null;
      activeCloudImageId = null;
      const name = file.name || '粘贴图片';
      const next = {image, name, originalWidth, originalHeight, sample: false};
      setSource(next, {dataUrl, name, originalWidth, originalHeight});
      await generate({name: projectName(name), openChart: true});
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function generate({name = project.name, resize = false, openChart = false} = {}) {
    if (!source) return;
    const {image} = source;
    const token = sourceToken;
    const {sampling, placement} = conversion;
    const palette = resize ? project.palette : selectedPalette();
    const run = ++generationRun;
    generating = true;
    syncGenerateButton();
    try {
      await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
      if (sourceToken !== token || generationRun !== run || (resize && resizeFromChart())) return;
      const {width, height} = conversionSize();
      const pixels = R.samplePixels(image, width, height, placement, sampling === 'smooth');
      const cells = C.quantize(pixels, width, height, palette.colors, {clean: true});
      const next = C.makeProject({name, width, height, palette, cells,
        pitch: project.pitch, board: project.board});
      activeColor = C.count(next).rows[0]?.index ?? 0;
      if (!resize) highlighted.clear();
      commit(next, {manual: false, resetView: !resize, persist: false});
      keyboardCell = null;
      hoverCell = null;
      $('project-name').value = project.name;
      if (!resize || view === 'source') setView('chart');
      update();
      if (openChart) navigateTo('workspace');
      announce(C.bounds(cells, width, height) ? '已生成 ' + project.width + ' × ' + project.height + ' 格图纸。' :
        '转换结果为空，请换一张图片。');
    } catch (error) {
      announce(error.message);
    } finally {
      if (generationRun === run) {
        generating = false;
        syncGenerateButton();
      }
    }
  }

  function filename(design = project) {
    return design.name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '') || '拼豆图纸';
  }

  async function download(blob, name, destination) {
    if (android) {
      const result = await sendToAndroid(blob, name, destination);
      announce(result.message);
      return result;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = name;
    link.href = url;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    const result = {outcome: 'ok', message: '文件已导出。'};
    announce(result.message);
    return result;
  }

  function encodedChunk(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
      reader.onerror = () => reject(new Error('无法读取要保存的文件。'));
      reader.readAsDataURL(blob);
    });
  }

  async function sendToAndroid(blob, name, destination) {
    const id = android.beginExport(name, blob.type.split(';')[0], blob.size, destination);
    if (!id) throw new Error('无法准备导出，请重试或检查设备剩余空间。');
    const size = 256 * 1024;
    try {
      for (let offset = 0; offset < blob.size; offset += size) {
        const chunk = await encodedChunk(blob.slice(offset, offset + size));
        if (!android.appendExport(id, chunk)) throw new Error('无法暂存导出文件，请重试。');
      }
      const completion = new Promise(resolve => nativeExports.set(id, resolve));
      if (!android.finishExport(id)) throw new Error('无法打开保存界面，请重试。');
      return await completion;
    } catch (error) {
      android.abortExport(id);
      throw error;
    } finally {
      nativeExports.delete(id);
    }
  }

  if (android) {
    globalThis.BeadAndroidExportResult = (id, outcome, message) => nativeExports.get(id)?.({outcome, message});
    globalThis.BeadAndroidImport = (url, name, type) => {
      if (typeof url !== 'string' || !url.startsWith(location.origin + '/incoming/')) return;
      handleFile(fetch(url, {cache: 'no-store'}).then(response => {
        if (!response.ok) throw new Error('无法读取分享的图片。');
        return response.blob();
      }).then(blob => loadImage(new File([blob], name || '相册图片', {type}))));
    };
  }

  function exportProject(design, suffix = '.beads.json') {
    return download(new Blob([JSON.stringify(design, null, 2)], {type: 'application/json'}), filename(design) + suffix, 'files');
  }

  async function runExport(kind, exportOptions = {}, destination = 'files') {
    const name = filename(), design = project;
    if (kind === 'project') {
      return exportProject(design);
    }
    if (kind === 'csv') {
      return download(new Blob([C.csv(design)], {type: 'text/csv;charset=utf-8'}), name + '-材料清单.csv', destination);
    }
    if (kind === 'pdf') {
      return download(await R.buildPdf(design, exportOptions), name + '-拼豆图纸.pdf', destination);
    }
    const image = kind === 'pixels' ? R.drawPixels(design) : R.drawChart(design, exportOptions);
    const tail = kind === 'pixels' ? '-像素.png' : exportOptions.mode === 'bead' ? '-圆豆预览.png' : '-拼豆图纸.png';
    return download(await R.toBlob(image), name + tail, destination);
  }


  function showDialog(title, content) {
    dialogFocus = document.activeElement;
    $('dialog-title').textContent = title;
    const body = $('dialog-body');
    body.innerHTML = content;
    decorate(body);
    $dialog.showModal();
    return body;
  }
  $('close-dialog').addEventListener('click', () => $dialog.close());
  $dialog.addEventListener('close', () => {
    if (dialogFocus?.isConnected) dialogFocus.focus({preventScroll: true});
  });

  function showExport() {
    const destinationPicker = galleryAvailable ?
      '<div class="field"><label for="export-destination">PNG 保存位置</label>' +
      '<select id="export-destination"><option value="files">文件（选择位置）</option>' +
      '<option value="gallery">保存到相册「豆格工坊」</option></select>' +
      '<small class="hint">PDF、CSV 和项目 JSON 在文件中选择保存位置。</small></div>' : '';
    const body = showDialog('导出图纸', '<p>按制作和保存需求选择文件格式。</p>' +
      '<div class="export-options">' +
      '<label class="check"><input id="export-codes" type="checkbox" checked>色号</label>' +
      '<label class="check"><input id="export-legend" type="checkbox" checked>材料清单</label>' +
      '<label class="check"><input id="export-boards" type="checkbox">底板线</label>' +
      '<label class="check"><input id="export-progress" type="checkbox">已拼标记</label></div>' + destinationPicker +
      '<div class="dialog-grid">' +
      '<button class="button secondary" data-format="chart"><span data-icon="grid"></span>图纸 PNG</button>' +
      '<button class="button primary" data-format="pdf"><span data-icon="document"></span>A4 分页 PDF</button>' +
      '<button class="button secondary" data-format="bead"><span data-icon="bead"></span>圆豆 PNG</button>' +
      '<button class="button secondary" data-format="pixels"><span data-icon="image"></span>透明像素 PNG</button>' +
      '<button class="button secondary" data-format="csv"><span data-icon="layers"></span>材料清单 CSV</button>' +
      '<button class="button secondary" data-format="project"><span data-icon="folder"></span>项目 JSON</button></div>' +
      '<p id="export-status" class="hint" role="status"></p>');
    body.addEventListener('click', async event => {
      const button = event.target.closest('[data-format]');
      if (!button || button.disabled) return;
      const kind = button.dataset.format;
      const status = $('export-status');
      const buttons = [...body.querySelectorAll('[data-format]')];
      const destination = ['chart', 'bead', 'pixels'].includes(kind) ? $('export-destination')?.value ?? 'files' : 'files';
      for (const item of buttons) item.disabled = true;
      status.textContent = '正在导出…';
      try {
        const result = await runExport(kind, {mode: kind === 'bead' ? 'bead' : 'chart', grid: true, rulers: true,
          codes: $('export-codes').checked, boards: $('export-boards').checked,
          legend: $('export-legend').checked, progress: $('export-progress').checked}, destination);
        status.textContent = result.message;
      } catch (error) {
        status.textContent = error.message || '导出失败。';
      } finally {
        for (const item of buttons) item.disabled = false;
      }
    }, {signal: afterClose()});
  }

  function afterClose() {
    const controller = new AbortController();
    $dialog.addEventListener('close', () => controller.abort(), {once: true});
    return controller.signal;
  }

  function showColors(nextTool) {
    const title = nextTool === 'fill' ? '选择填充颜色' : '选择画笔颜色';
    const body = showDialog(title, '<div class="field"><label for="color-search">搜索色号或颜色</label>' +
      '<input id="color-search" type="search" placeholder="例如 A1 或 #FFFFFF" autocomplete="off"></div>' +
      '<p id="picker-count" class="hint" role="status"></p><div class="color-picker" id="picker-colors"></div>');
    const list = $('picker-colors'), search = $('color-search');
    function populate() {
      const query = search.value.trim().toLowerCase();
      const fragment = document.createDocumentFragment();
      let found = 0;
      project.palette.colors.forEach((color, i) => {
        if (![color.hex, color.code, color.name].some(value => value.toLowerCase().includes(query))) return;
        found++;
        const button = element('button');
        button.type = 'button';
        button.dataset.color = i;
        button.title = color.code + (color.name ? ' · ' + color.name : '') + ' · ' + color.hex;
        button.setAttribute('aria-label', '色号 ' + color.code);
        button.setAttribute('aria-pressed', String(activeColor === i));
        const swatch = element('span', null, 'swatch');
        swatch.style.setProperty('--swatch', color.hex);
        button.append(swatch, element('span', color.code, 'swatch-code'));
        fragment.append(button);
      });
      list.replaceChildren(fragment);
      $('picker-count').textContent = project.palette.label + ' · ' + found + ' 个结果';
    }
    populate();
    search.addEventListener('input', populate);
    body.addEventListener('click', event => {
      const button = event.target.closest('[data-color]');
      if (!button) return;
      selectColor(Number(button.dataset.color), nextTool);
      $dialog.close();
    }, {signal: afterClose()});
  }

  function addOption(select, text, value) {
    const option = element('option', text);
    option.value = value;
    select.append(option);
  }

  function showReplace() {
    showDialog('替换指定色号', '<form id="replace-form">' +
      '<div class="field"><label for="replace-from">原色号</label><div class="select-row">' +
      '<span id="replace-original" class="swatch" aria-hidden="true"></span><select id="replace-from"></select></div></div>' +
      '<div class="field"><div class="field-head"><strong id="replace-list-label">相似色列表</strong>' +
      '<small class="hint" id="replace-count"></small></div>' +
      '<div role="radiogroup" aria-labelledby="replace-list-label" aria-describedby="replace-count">' +
      '<ol id="replace-suggestions" class="replace-suggestions" role="list"></ol></div>' +
      '<p id="replace-none" class="hint" hidden>当前色板没有足够接近的推荐色，可手动输入色号。</p></div>' +
      '<div class="field"><label for="replace-to">手动输入色号</label>' +
      '<input id="replace-to" type="text" maxlength="24" autocomplete="off" autocapitalize="characters" ' +
      'spellcheck="false" placeholder="输入当前色板里的色号" aria-describedby="replace-error">' +
      '<p id="replace-error" class="replace-error" role="alert" hidden></p></div>' +
      '<button id="replace-empty" class="text-button" type="button" aria-pressed="false">改为空格</button>' +
      '<p id="replace-preview" class="replace-preview" role="status" hidden></p>' +
      '<div class="dialog-actions"><button type="submit" class="button primary">替换所有同色格</button></div></form>');
    const from = $('replace-from'), to = $('replace-to'), empty = $('replace-empty'),
      suggestions = $('replace-suggestions'), preview = $('replace-preview'), error = $('replace-error');
    const palette = project.palette;
    let removeBeads = false;

    for (const row of currentCount.rows) addOption(from, row.code + '（' + row.quantity + ' 颗）', row.index);
    if (currentCount.rows.some(row => row.index === activeColor)) from.value = activeColor;

    function targetIndex() {
      return removeBeads ? C.EMPTY : C.findColorIndex(palette, to.value);
    }

    function replacementSwatch(color) {
      const swatch = element('span', null, 'swatch');
      swatch.style.setProperty('--swatch', color.hex);
      swatch.setAttribute('aria-hidden', 'true');
      return swatch;
    }

    function updateTarget() {
      const target = targetIndex();
      empty.setAttribute('aria-pressed', String(removeBeads));
      for (const radio of suggestions.querySelectorAll('input')) {
        radio.checked = Number(radio.value) === target;
      }
      error.hidden = true;
      to.removeAttribute('aria-invalid');
      const original = currentCount.rows.find(row => row.index === Number(from.value));
      $('replace-original').style.setProperty('--swatch', original.hex);
      preview.replaceChildren();
      preview.hidden = target === null || target === original.index;
      if (!preview.hidden) {
        const color = palette.colors[target];
        preview.append(replacementSwatch(original), original.code + ' → ');
        if (color) preview.append(replacementSwatch(color));
        preview.append((color?.code ?? '空格') + ' · ' + original.quantity + ' 颗');
        if (C.replacementHasLargeGap(original, color)) {
          preview.append(element('span', '按色板估算色差较大', 'replace-gap'));
        }
      }
    }

    function setTarget(index) {
      removeBeads = index === C.EMPTY;
      to.value = palette.colors[index]?.code ?? '';
      updateTarget();
    }

    function refreshRecommendations() {
      const indices = C.replacementChoices(palette, Number(from.value));
      $('replace-count').textContent = indices.length ? indices.length + ' 色，越靠前越相似' : '';
      $('replace-none').hidden = indices.length !== 0;
      suggestions.parentElement.hidden = indices.length === 0;
      suggestions.replaceChildren(...indices.map(index => {
        const color = palette.colors[index];
        const item = element('li');
        const label = element('label', null, 'replace-choice');
        const radio = element('input');
        radio.type = 'radio';
        radio.name = 'replace-color';
        radio.value = index;
        label.append(radio, replacementSwatch(color), element('span', color.code, 'replace-code'));
        if (color.name) label.append(element('span', color.name, 'hint'));
        item.append(label);
        return item;
      }));
      suggestions.scrollTop = 0;
      setTarget(null);
    }

    from.addEventListener('change', refreshRecommendations);
    suggestions.addEventListener('change', event => {
      if (event.target.checked) setTarget(Number(event.target.value));
    });
    empty.addEventListener('click', () => setTarget(removeBeads ? null : C.EMPTY));
    to.addEventListener('input', () => {
      removeBeads = false;
      updateTarget();
    });
    refreshRecommendations();

    $('replace-form').addEventListener('submit', event => {
      event.preventDefault();
      const target = targetIndex();
      if (target === null || target === Number(from.value)) {
        error.textContent = target === Number(from.value) ? '替换色号需要与原色号不同。' :
          to.value.trim() ? '当前色板里找不到这个色号。' : '请选择相似色或输入色号。';
        error.hidden = false;
        to.setAttribute('aria-invalid', 'true');
        to.focus();
        return;
      }
      const next = C.replace(project, Number(from.value), target);
      commit(next, {manual: true});
      $dialog.close();
      announce('指定色号已替换。');
    });
  }

  function remapPalette() {
    const next = selectedPalette();
    if (next.id === project.palette.id) return;
    try {
      activeColor = 0;
      commit(C.changePalette(project, next), {fields: true, manual: true});
      announce('当前图纸已匹配到 ' + next.label + '。');
    } catch (error) {
      announce(error.message);
    }
  }

  function showTransforms() {
    const limit = project.board;
    const body = showDialog('变换图纸', '<div class="dialog-grid">' +
      '<button class="button secondary" data-transform="mirror">水平镜像</button><button class="button secondary" data-transform="flip">垂直翻转</button>' +
      '<button class="button secondary" data-transform="rotate">顺时针旋转 90°</button><button class="button secondary" data-transform="crop">裁掉空白边缘</button>' +
      '<button class="button secondary" data-transform="palette">应用所选色板</button></div>' +
      '<form id="resize-form"><div class="field"><div class="field-head"><label>画布尺寸</label></div>' +
      '<div class="dimension-row"><label><span>宽</span><input id="resize-width" type="number" min="1" max="' + limit + '" required aria-label="调整画布宽"></label>' +
      '<span aria-hidden="true">×</span><label><span>高</span><input id="resize-height" type="number" min="1" max="' + limit + '" required aria-label="调整画布高"></label></div>' +
      '<small class="hint">以画布中心为基准增补空格或裁切。</small></div>' +
      '<div class="dialog-actions"><button class="button primary">调整画布</button></div></form>');
    body.querySelector('[data-transform="palette"]').disabled = selectedPalette().id === project.palette.id;
    $('resize-width').value = project.width;
    $('resize-height').value = project.height;
    body.addEventListener('click', event => {
      const button = event.target.closest('[data-transform]');
      if (!button) return;
      if (button.dataset.transform === 'palette') {
        remapPalette();
      } else {
        commit(C.transform(project, button.dataset.transform), {fields: true, resetView: true, manual: true});
      }
      setView('chart');
      $dialog.close();
    }, {signal: afterClose()});
    $('resize-form').addEventListener('submit', event => {
      event.preventDefault();
      commit(C.transform(project, 'resize', $('resize-width').value, $('resize-height').value),
        {fields: true, resetView: true, manual: true});
      setView('chart');
      $dialog.close();
    });
  }

  function allowReplaceDesign() {
    return !hasProtectedEdits() ||
      window.confirm('当前图纸或制作进度将被替换。请先导出项目 JSON 保存需要保留的内容。继续吗？');
  }

  function showNew() {
    const limit = project.board;
    showDialog('新建空白图纸', '<form id="new-form">' +
      '<div class="field"><label for="new-name">图纸名称</label><input id="new-name" type="text" maxlength="72" value="未命名图纸" required></div>' +
      '<div class="field"><div class="field-head"><label>图纸尺寸</label></div>' +
      '<div class="dimension-row"><label><span>宽</span><input id="new-width" type="number" min="1" max="' + limit + '" value="29" required aria-label="新建图纸宽"></label>' +
      '<span>×</span><label><span>高</span><input id="new-height" type="number" min="1" max="' + limit + '" value="29" required aria-label="新建图纸高"></label></div></div>' +
      '<div class="dialog-actions"><button class="button primary">创建空白图纸</button></div></form>');
    $('new-form').addEventListener('submit', event => {
      event.preventDefault();
      if (!allowReplaceDesign()) return;
      const next = C.makeProject({name: $('new-name').value, width: $('new-width').value, height: $('new-height').value,
        palette: selectedPalette(), pitch: project.pitch, board: project.board});
      startProject(next);
      setView('chart');
      setTool('pen');
      $dialog.close();
      navigateTo('workspace');
      announce('已创建空白图纸。');
    });
  }

  function showHelp() {
    showDialog('使用帮助', '<ol class="help-list">' +
      (android ? '<li>点上传图片，从系统相册或文件中选择。也可以从相册的分享菜单发给豆格工坊。</li>' :
        '<li>点击上传，拖入图片，或用 <kbd>Ctrl</kbd> + <kbd>V</kbd> 粘贴图片。图片会按当前设置自动转成图纸。</li>') +
      '<li>在“图纸”页选择底板规格，再拖动滑杆调整图纸格数。松手后会更新图纸，变换或手动编辑后的图纸按当前比例缩放。滑杆的上限是一块底板的边长。</li>' +
      '<li>在“图纸”页编辑、缩放、替换色号或查看原图。到“材料”页查询图纸尺寸和用量，或导出图纸。</li>' +
      '<li>勾选画布右侧的一个或多个色号，其他颜色会淡显。点“清除筛选”恢复全部颜色。</li>' +
      '<li>点画笔或填色工具选择颜色。当前色号显示在画布上方。</li>' +
      '<li>选择“标记完成”工具，重复点格可取消。筛选颜色后只能标记筛选色。导出项目 JSON 可保存制作进度。</li>' +
      '<li>A4 PDF 会把宽图或长图分成多页，用原图的行列坐标标出各页范围。</li></ol>' +
      '<p><strong>快捷键</strong></p><p><kbd>H</kbd> 平移，<kbd>B</kbd> 画笔，<kbd>E</kbd> 橡皮，<kbd>G</kbd> 填色，' +
      '<kbd>I</kbd> 吸管，<kbd>M</kbd> 进度，<kbd>+</kbd>/<kbd>-</kbd> 缩放，<kbd>0</kbd> 适合画布。' +
      '画布聚焦后用方向键移动、空格应用当前工具。</p>');
  }

  function showSources() {
    showDialog('品牌色板来源', '<p>内置色板的 HEX 是屏幕颜色参考，用量可按材料色号核对。</p>' +
      '<ul class="help-list"><li>MARD、COCO、漫漫、Artkal C/M 来自 ' +
      '<a href="https://github.com/HansBug/pindou-color-data" target="_blank" rel="noreferrer">HansBug/pindou-color-data</a>。</li>' +
      '<li>Perler、Hama Midi、Artkal S 来自 <a href="https://github.com/maxcleme/beadcolors" target="_blank" rel="noreferrer">maxcleme/beadcolors</a>。</li></ul>');
  }

  function fitsBoard(design, board) {
    return design.width <= board && design.height <= board;
  }

  function fitOnBoard(design, board) {
    if (fitsBoard(design, board)) return design.board === board ? design : {...design, board};
    const {width, height} = C.fitGridSize(design.width, design.height, board);
    return C.transform({...design, board}, 'scale', width, height);
  }

  async function readProjectFile(file) {
    if (file.size > 5_000_000) throw new Error('项目文件过大。');
    const imported = C.projectOf(JSON.parse(await file.text()));
    if (!fitsBoard(imported, 104) &&
        !window.confirm('旧图纸超过一块底板。是否等比缩小到 104 格并重置已拼格后打开？原文件会保留。')) return;
    if (!allowReplaceDesign()) return;
    const next = fitOnBoard(imported, fitsBoard(imported, imported.board) ? imported.board : 104);
    startProject(next);
    project[manualEdits] = true;
    setView('chart');
    syncControls();
    save();
    navigateTo('workspace');
    announce('已打开项目 ' + next.name);
  }

  function handleFile(promise) {
    return promise.catch(error => {
      const message = error instanceof SyntaxError ? '项目文件格式无效，请检查 JSON 内容。' : error.message;
      announce(message || '无法打开所选文件。');
    });
  }

  function bindFile(id, run) {
    $(id).addEventListener('change', event => {
      const file = event.target.files[0];
      event.target.value = '';
      if (file) handleFile(run(file));
    });
  }
  bindFile('image-file', loadImage);
  bindFile('project-file', readProjectFile);
  $('upload').addEventListener('click', () => $('image-file').click());
  $generate.addEventListener('click', () => {
    if (!$generate.disabled && confirmRegeneration()) generate({openChart: true});
  });
  $('open-project').addEventListener('click', () => $('project-file').click());
  $('new-project').addEventListener('click', showNew);
  $('sample').addEventListener('click', () => {
    if (!allowReplaceDesign()) return;
    startSample();
    navigateTo('workspace');
  });
  $('export').addEventListener('click', showExport);
  $('export-csv').addEventListener('click', () => handleFile(runExport('csv')));
  $('replace').addEventListener('click', showReplace);
  $('transforms').addEventListener('click', showTransforms);
  $('help').addEventListener('click', showHelp);
  $('sources').addEventListener('click', showSources);
  $('export-original').addEventListener('click', () => {
    if (originalProject) handleFile(exportProject(originalProject, '-原尺寸.beads.json'));
  });
  for (const link of navLinks) {
    link.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      const id = link.hash.slice(1);
      if (currentPage?.id === id) window.scrollTo(0, 0);
      else navigateTo(id);
    });
  }
  $('skip-canvas').addEventListener('click', event => {
    event.preventDefault();
    navigateTo('workspace');
    $canvas.focus();
  });
  window.addEventListener('hashchange', () => showPage());

  function onDrop(event) {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    $('upload').classList.remove('dragging');
    const file = event.dataTransfer.files[0];
    if (file) handleFile(/\.beads\.json$/i.test(file.name) ? readProjectFile(file) : loadImage(file));
  }
  document.addEventListener('dragover', event => {
    if (event.dataTransfer.types.includes('Files')) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      $('upload').classList.toggle('dragging', !!event.target.closest('#upload, #stage'));
    }
  });
  document.addEventListener('dragleave', event => {
    if (!event.relatedTarget) $('upload').classList.remove('dragging');
  });
  document.addEventListener('drop', onDrop);
  document.addEventListener('paste', event => {
    const clipboard = event.clipboardData;
    if ($dialog.open || !clipboard) return;
    const file = [...clipboard.items].find(item => item.kind === 'file' && item.type.startsWith('image/'))?.getAsFile() ??
      [...clipboard.files].find(item => item.type.startsWith('image/'));
    if (!file) return;
    event.preventDefault();
    handleFile(loadImage(file));
  });

  for (const id of viewInputs) {
    $(id).addEventListener('input', () => {
      if (id === 'show-codes' && $(id).checked && view === 'bead') setView('chart');
      scheduleDraw();
    });
    $(id).addEventListener('change', save);
  }
  for (const id of conversionInputs) {
    $(id).addEventListener('change', event => {
      const select = event.target;
      if (select.value === conversion[id]) return;
      if (source && !confirmRegeneration()) {
        select.value = conversion[id];
        return;
      }
      conversion[id] = select.value;
      if (source) generate();
      else save();
    });
  }
  $gridSize.addEventListener('input', updateSizeReadout);
  $gridSize.addEventListener('change', applySize);
  $('project-name').addEventListener('change', () => {
    const name = $('project-name').value.trim() || '未命名图纸';
    $('project-name').value = name;
    if (name !== project.name) commit({...project, name});
  });
  $('project-name').addEventListener('keydown', event => {
    if (event.key === 'Enter') event.currentTarget.blur();
  });
  $('board').addEventListener('change', event => {
    if (gesture?.before) {
      event.target.value = project.board;
      return;
    }
    const board = Number(event.target.value);
    const shrink = !fitsBoard(project, board);
    if (shrink && !window.confirm('当前图纸放不下。切换底板会等比缩小图纸并重置已拼格，可撤销。继续切换吗？')) {
      event.target.value = project.board;
      return;
    }
    if (shrink) {
      $gridSize.value = board;
      keyboardCell = null;
      hoverCell = null;
    }
    commit(fitOnBoard(project, board), {resetView: true, manual: shrink || project[manualEdits], keepResizeBasis: !shrink});
  });
  for (const button of all('[data-view]')) button.addEventListener('click', () => setView(button.dataset.view));
  for (const button of all('[data-tool]')) button.addEventListener('click', () => activateTool(button.dataset.tool));
  $('zoom-out').addEventListener('click', () => zoomTo(1 / 1.3));
  $('zoom-in').addEventListener('click', () => zoomTo(1.3));
  $('fit').addEventListener('click', () => { resetZoom(); scheduleDraw(); });
  $('undo').addEventListener('click', () => moveHistory('undo'));
  $('redo').addEventListener('click', () => moveHistory('redo'));
  $('color-filter-list').addEventListener('change', event => {
    const checkbox = event.target;
    if (checkbox.checked) highlighted.add(checkbox.value);
    else highlighted.delete(checkbox.value);
    updateHighlight();
  });
  $('reset-color-filter').addEventListener('click', () => {
    highlighted.clear();
    updateHighlight();
    const list = $('color-filter-list');
    list.scrollTop = 0;
    list.querySelector('input')?.focus({preventScroll: true});
  });
  $('reset-progress').addEventListener('click', () => {
    if (!window.confirm('清除所有已拼标记？可用撤销恢复。')) return;
    commit({...project, done: Array(project.cells.length).fill(0)});
    announce('已重置制作进度。');
  });

  document.addEventListener('keydown', event => {
    if ($dialog.open || ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName) || event.target.isContentEditable) return;
    const key = event.key.toLowerCase();
    const mod = event.ctrlKey || event.metaKey;
    if (mod && (key === 'z' || key === 'y')) {
      event.preventDefault();
      moveHistory(key === 'y' || event.shiftKey ? 'redo' : 'undo');
      return;
    }
    if (mod || event.altKey) return;
    const shortcut = {h: 'hand', b: 'pen', e: 'erase', g: 'fill', i: 'pick', m: 'done'}[key];
    if (shortcut && currentPage?.id === 'workspace') activateTool(shortcut);
    if (key === '+' || key === '=') zoomTo(1.3);
    if (key === '-') zoomTo(1 / 1.3);
    if (key === '0') { resetZoom(); scheduleDraw(); }
  });

  async function restoreSource(saved) {
    if (!saved) return;
    if (saved.sample) { setSource(sampleSource(), saved); return; }
    if (typeof saved.dataUrl !== 'string' || !/^data:image\/(?:png|webp);base64,/.test(saved.dataUrl)) return;
    const token = sourceToken;
    try {
      const bitmap = await readSourceImage(saved.dataUrl);
      if (token !== sourceToken) return;
      const image = R.canvas(bitmap.naturalWidth, bitmap.naturalHeight);
      image.getContext('2d', {willReadFrequently: true}).drawImage(bitmap, 0, 0);
      setSource({image, name: saved.name, originalWidth: saved.originalWidth, originalHeight: saved.originalHeight}, saved);
    } catch {
      announce('已恢复图纸，原图需要重新导入。');
    }
  }

  function formatCloudTime(timestamp) {
    if (!timestamp) return '';
    const date = new Date(timestamp);
    if (Number.isNaN(date.getTime())) return '';
    const pad = value => String(value).padStart(2, '0');
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
      ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
  }

  function formatBytes(size) {
    if (!Number.isFinite(size) || size <= 0) return '0 B';
    if (size < 1024) return size + ' B';
    if (size < 1024 * 1024) return (size / 1024).toFixed(1) + ' KB';
    return (size / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function paletteLabelOf(id) {
    return basePalettes.find(entry => entry.id === id)?.label ?? id;
  }

  function syncCloudButtons() {
    const saveBtn = $('cloud-save');
    const saveLabel = $('cloud-save-label');
    const saveAsBtn = $('cloud-save-as');
    const saveCurrentBtn = $('cloud-save-current');
    const uploadImgBtn = $('cloud-upload-image');
    const saveSourceBtn = $('save-source-cloud');
    const saveSourceLabel = $('save-source-cloud-label');
    if (saveBtn) saveBtn.disabled = cloudBusy;
    if (saveLabel) saveLabel.textContent = cloudBusy ? '保存中…' : activeCloudPatternId ? '更新云端' : '保存到云端';
    if (saveAsBtn) {
      saveAsBtn.hidden = !activeCloudPatternId;
      saveAsBtn.disabled = cloudBusy;
    }
    if (saveCurrentBtn) {
      saveCurrentBtn.disabled = cloudBusy;
      saveCurrentBtn.lastElementChild.textContent = activeCloudPatternId ? '更新当前图纸' : '保存当前图纸';
    }
    if (uploadImgBtn) uploadImgBtn.disabled = cloudBusy;
    const hasCustomSource = Boolean(source && !source.sample);
    if (saveSourceBtn) saveSourceBtn.disabled = cloudBusy || !hasCustomSource;
    if (saveSourceLabel) saveSourceLabel.textContent = activeCloudImageId && hasCustomSource ? '原图已存云端' : '保存原图到云端';
  }

  function setCloudTab(nextTab) {
    cloudTab = nextTab === 'images' ? 'images' : 'patterns';
    for (const button of all('[data-cloud-tab]')) {
      button.setAttribute('aria-pressed', String(button.dataset.cloudTab === cloudTab));
    }
    $('cloud-patterns-pane').hidden = cloudTab !== 'patterns';
    $('cloud-images-pane').hidden = cloudTab !== 'images';
    $('cloud-save-current').hidden = cloudTab !== 'patterns';
    $('cloud-upload-image').hidden = cloudTab !== 'images';
  }

  async function cloudRequest(url, options = {}) {
    const response = await fetch(url, {credentials: 'same-origin', ...options});
    let data = null;
    try { data = await response.json(); } catch {}
    if (!response.ok) {
      if (response.status === 401) throw new Error('登录状态已失效，请重新登录求职进度本。');
      throw new Error(data?.message || ('云端操作失败（HTTP ' + response.status + '）'));
    }
    return data;
  }

  function makePatternThumbnail(design) {
    const maxSide = 192;
    const scale = Math.max(2, Math.floor(maxSide / Math.max(design.width, design.height)));
    const width = design.width * scale, height = design.height * scale;
    const node = R.canvas(width, height);
    const tctx = node.getContext('2d');
    R.pattern(tctx, design, {left: 0, top: 0, width: design.width, height: design.height},
      {mode: 'bead', x: 0, y: 0, size: scale, grid: false, rulers: false});
    let dataUrl = node.toDataURL('image/webp', .86);
    if (!dataUrl.startsWith('data:image/webp')) dataUrl = node.toDataURL('image/png');
    return dataUrl;
  }

  async function canvasToUploadBlob(imageCanvas) {
    let blob = await R.toBlob(imageCanvas, 'image/png');
    if (blob.size > 3_500_000) blob = await R.toBlob(imageCanvas, 'image/webp', .92);
    return blob;
  }

  async function uploadCanvasImageToCloud(imageCanvas, name, originalWidth, originalHeight) {
    const blob = await canvasToUploadBlob(imageCanvas);
    const ext = blob.type === 'image/webp' ? '.webp' : '.png';
    const fileName = (name || '上传图片').replace(/\.[^.]+$/, '') + ext;
    const form = new FormData();
    form.append('file', blob, fileName);
    form.append('name', name || fileName);
    form.append('width', String(originalWidth || imageCanvas.width));
    form.append('height', String(originalHeight || imageCanvas.height));
    const data = await cloudRequest('/api/poc/bead/images', {method: 'POST', body: form});
    return data.image;
  }

  async function refreshCloudLibrary({silent = false} = {}) {
    try {
      const [patternRes, imageRes] = await Promise.all([
        cloudRequest('/api/poc/bead/patterns'),
        cloudRequest('/api/poc/bead/images')
      ]);
      cloudPatterns = Array.isArray(patternRes?.patterns) ? patternRes.patterns : [];
      cloudImages = Array.isArray(imageRes?.images) ? imageRes.images : [];
      if (activeCloudPatternId && !cloudPatterns.some(item => item.id === activeCloudPatternId)) {
        activeCloudPatternId = null;
      }
      if (activeCloudImageId && !cloudImages.some(item => item.id === activeCloudImageId)) {
        activeCloudImageId = null;
      }
      renderCloudLibrary();
      syncCloudButtons();
    } catch (error) {
      if (!silent) announce(error.message || '无法加载云端空间。');
    }
  }

  function renderConversionCloudStrip() {
    const wrap = $('conversion-cloud-images');
    const list = $('conversion-cloud-list');
    if (!cloudImages.length) {
      wrap.hidden = true;
      list.replaceChildren();
      return;
    }
    wrap.hidden = false;
    const fragment = document.createDocumentFragment();
    for (const item of cloudImages.slice(0, 10)) {
      const chip = element('button', null, 'cloud-source-chip');
      chip.type = 'button';
      chip.title = item.name + ' (' + item.width + ' × ' + item.height + ')';
      const img = document.createElement('img');
      img.src = item.url;
      img.alt = item.name;
      img.loading = 'lazy';
      chip.append(img, element('span', item.name));
      chip.addEventListener('click', () => handleFile(loadCloudImageForConversion(item)));
      fragment.append(chip);
    }
    list.replaceChildren(fragment);
  }

  function renderCloudLibrary() {
    $('cloud-pattern-count').textContent = String(cloudPatterns.length);
    $('cloud-image-count').textContent = String(cloudImages.length);
    renderConversionCloudStrip();

    const patternsList = $('cloud-patterns-list');
    if (!cloudPatterns.length) {
      const empty = element('div', null, 'cloud-empty');
      empty.append(
        element('strong', '还没有保存到云端的图纸'),
        element('p', '在「图纸」页点击「保存到云端」，即可在手机和电脑间同步图纸与制作进度。')
      );
      patternsList.replaceChildren(empty);
    } else {
      const fragment = document.createDocumentFragment();
      for (const item of cloudPatterns) {
        const card = element('article', null, 'cloud-card' + (item.id === activeCloudPatternId ? ' is-current' : ''));
        const preview = element('div', null, 'cloud-card-preview');
        if (item.thumbnailDataUrl) {
          const img = document.createElement('img');
          img.src = item.thumbnailDataUrl;
          img.alt = item.name;
          img.loading = 'lazy';
          preview.append(img);
        }
        if (item.id === activeCloudPatternId) preview.append(element('span', '当前打开', 'cloud-badge'));
        if (item.sourceImageId) preview.append(element('span', '含原图', 'cloud-source-pill'));

        const body = element('div', null, 'cloud-card-body');
        const title = element('div', item.name, 'cloud-card-title');
        title.title = item.name;
        const progress = item.totalBeads > 0 ? (' · 进度 ' + item.completedBeads + '/' + item.totalBeads) : '';
        const meta1 = element('div', item.width + ' × ' + item.height + ' 格 · ' + paletteLabelOf(item.paletteId) + progress, 'cloud-card-meta');
        const meta2 = element('div', '更新于 ' + formatCloudTime(item.updatedAt), 'cloud-card-meta');
        body.append(title, meta1, meta2);

        const actions = element('div', null, 'cloud-card-actions');
        const openBtn = element('button', '打开图纸', 'button primary');
        openBtn.type = 'button';
        openBtn.addEventListener('click', () => handleFile(openCloudPattern(item.id)));
        const renameBtn = element('button', '重命名', 'text-button');
        renameBtn.type = 'button';
        renameBtn.addEventListener('click', () => showRenameCloudPattern(item));
        const deleteBtn = element('button', '删除', 'text-button danger-button');
        deleteBtn.type = 'button';
        deleteBtn.addEventListener('click', () => handleFile(deleteCloudPattern(item)));
        actions.append(openBtn, renameBtn, deleteBtn);

        card.append(preview, body, actions);
        fragment.append(card);
      }
      patternsList.replaceChildren(fragment);
    }

    const imagesList = $('cloud-images-list');
    if (!cloudImages.length) {
      const empty = element('div', null, 'cloud-empty');
      empty.append(
        element('strong', '还没有保存到云端的原图'),
        element('p', '点击右上角「上传原图」，或在「转换」页手动点击「保存原图到云端」。')
      );
      imagesList.replaceChildren(empty);
    } else {
      const fragment = document.createDocumentFragment();
      for (const item of cloudImages) {
        const card = element('article', null, 'cloud-card' + (item.id === activeCloudImageId ? ' is-current' : ''));
        const preview = element('div', null, 'cloud-card-preview');
        const img = document.createElement('img');
        img.src = item.url;
        img.alt = item.name;
        img.loading = 'lazy';
        preview.append(img);
        if (item.id === activeCloudImageId) preview.append(element('span', '当前原图', 'cloud-badge'));

        const body = element('div', null, 'cloud-card-body');
        const title = element('div', item.name, 'cloud-card-title');
        title.title = item.name;
        const meta1 = element('div', item.width + ' × ' + item.height + ' px · ' + formatBytes(item.sizeBytes), 'cloud-card-meta');
        const meta2 = element('div', '上传于 ' + formatCloudTime(item.createdAt), 'cloud-card-meta');
        body.append(title, meta1, meta2);

        const actions = element('div', null, 'cloud-card-actions');
        const useBtn = element('button', '载入转换', 'button primary');
        useBtn.type = 'button';
        useBtn.addEventListener('click', () => handleFile(loadCloudImageForConversion(item)));
        const deleteBtn = element('button', '删除', 'text-button danger-button');
        deleteBtn.type = 'button';
        deleteBtn.addEventListener('click', () => handleFile(deleteCloudImage(item)));
        actions.append(useBtn, deleteBtn);

        card.append(preview, body, actions);
        fragment.append(card);
      }
      imagesList.replaceChildren(fragment);
    }
  }

  async function saveCurrentSourceToCloud() {
    if (!source || source.sample || cloudBusy) return;
    cloudBusy = true;
    syncCloudButtons();
    try {
      const uploaded = await uploadCanvasImageToCloud(source.image, source.name, source.originalWidth, source.originalHeight);
      activeCloudImageId = uploaded.id;
      save();
      await refreshCloudLibrary({silent: true});
      announce('原图已保存到云端。');
    } finally {
      cloudBusy = false;
      syncCloudButtons();
    }
  }

  async function uploadCloudImageFile(file) {
    if (file.size > 32 * 1024 * 1024) throw new Error('图片太大，请选择 32 MB 以内的文件。');
    if (!(file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(file.name)) ||
        file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)) throw new Error('请选择受支持的位图图片。');
    cloudBusy = true;
    syncCloudButtons();
    const url = URL.createObjectURL(file);
    try {
      const bitmap = await readSourceImage(url);
      const originalWidth = bitmap.naturalWidth, originalHeight = bitmap.naturalHeight;
      if (!originalWidth || !originalHeight) throw new Error('无法读取图片尺寸。');
      const scale = Math.min(1, 1600 / Math.max(originalWidth, originalHeight));
      const image = R.canvas(Math.max(1, Math.round(originalWidth * scale)), Math.max(1, Math.round(originalHeight * scale)));
      const imageCtx = image.getContext('2d', {willReadFrequently: true});
      imageCtx.imageSmoothingQuality = 'high';
      imageCtx.drawImage(bitmap, 0, 0, image.width, image.height);
      const uploaded = await uploadCanvasImageToCloud(image, file.name || '上传图片', originalWidth, originalHeight);
      await refreshCloudLibrary({silent: true});
      announce('已上传原图「' + uploaded.name + '」。');
    } finally {
      URL.revokeObjectURL(url);
      cloudBusy = false;
      syncCloudButtons();
    }
  }

  async function savePatternToCloud({asNew = false} = {}) {
    if (!project || cloudBusy) return;
    cloudBusy = true;
    syncCloudButtons();
    try {
      let sourceImageId = activeCloudImageId;
      if (source && !source.sample && !sourceImageId) {
        const uploaded = await uploadCanvasImageToCloud(source.image, source.name, source.originalWidth, source.originalHeight);
        sourceImageId = uploaded.id;
        activeCloudImageId = uploaded.id;
      }
      const counts = C.count(project);
      const payload = {
        project,
        options: Object.fromEntries(viewInputs.map(id => [id, $(id).checked])),
        conversion: {...conversion, size: Number($gridSize.value)},
        manualDirty: Boolean(project[manualEdits])
      };
      if (originalProject) payload.originalProject = originalProject;
      const body = {
        name: project.name,
        boardSize: project.board,
        width: project.width,
        height: project.height,
        paletteId: project.palette.id,
        totalBeads: counts.total,
        completedBeads: counts.completed,
        thumbnailDataUrl: makePatternThumbnail(project),
        sourceImageId,
        payload
      };
      const updating = Boolean(!asNew && activeCloudPatternId);
      const data = updating
        ? await cloudRequest('/api/poc/bead/patterns/' + encodeURIComponent(activeCloudPatternId), {
            method: 'PUT',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(body)
          })
        : await cloudRequest('/api/poc/bead/patterns', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(body)
          });
      activeCloudPatternId = data.pattern.id;
      save();
      await refreshCloudLibrary({silent: true});
      announce(updating ? '已更新云端图纸「' + data.pattern.name + '」。' : '已保存到云端「' + data.pattern.name + '」。');
    } finally {
      cloudBusy = false;
      syncCloudButtons();
    }
  }

  async function restoreCloudSource(imageSummary) {
    if (!imageSummary?.url) return;
    const token = sourceToken;
    try {
      const bitmap = await readSourceImage(imageSummary.url);
      if (token !== sourceToken) return;
      const image = R.canvas(bitmap.naturalWidth, bitmap.naturalHeight);
      image.getContext('2d', {willReadFrequently: true}).drawImage(bitmap, 0, 0);
      let dataUrl = image.toDataURL('image/png');
      if (dataUrl.length > 3_000_000) dataUrl = image.toDataURL('image/webp', .94);
      setSource(
        {image, name: imageSummary.name, originalWidth: imageSummary.width || bitmap.naturalWidth,
          originalHeight: imageSummary.height || bitmap.naturalHeight, sample: false},
        {dataUrl, name: imageSummary.name, originalWidth: imageSummary.width || bitmap.naturalWidth,
          originalHeight: imageSummary.height || bitmap.naturalHeight}
      );
      activeCloudImageId = imageSummary.id;
      syncCloudButtons();
    } catch {
      announce('图纸已打开，但云端原图加载失败。');
    }
  }

  async function openCloudPattern(patternId) {
    if (cloudBusy) return;
    if (!allowReplaceDesign()) return;
    cloudBusy = true;
    syncCloudButtons();
    try {
      const detail = await cloudRequest('/api/poc/bead/patterns/' + encodeURIComponent(patternId));
      const saved = detail.payload || {};
      const imported = C.projectOf(saved.project);
      const next = fitOnBoard(imported, fitsBoard(imported, imported.board) ? imported.board : 104);
      originalProject = null;
      if (saved.originalProject) {
        try { originalProject = C.projectOf(saved.originalProject); } catch {}
      }
      restoreConversion(saved);
      startProject(next, null, null, {
        cloudPatternId: detail.pattern.id,
        cloudImageId: detail.sourceImage?.id ?? null
      });
      for (const id of viewInputs) {
        const value = saved.options?.[id];
        if (typeof value === 'boolean') $(id).checked = value;
      }
      project[manualEdits] = Boolean(saved.manualDirty);
      const previousSize = saved.conversion?.size ?? Math.max(next.width, next.height);
      if (previousSize > 0) $gridSize.value = C.dimension(previousSize);
      $('export-original').hidden = !originalProject;
      setView('chart');
      update({fields: true, resetView: true});
      if (detail.sourceImage) await restoreCloudSource(detail.sourceImage);
      renderCloudLibrary();
      navigateTo('workspace');
      announce('已打开云端图纸「' + next.name + '」。');
    } finally {
      cloudBusy = false;
      syncCloudButtons();
    }
  }

  async function loadCloudImageForConversion(item) {
    if (cloudBusy) return;
    cloudBusy = true;
    syncCloudButtons();
    const token = ++sourceToken;
    try {
      const bitmap = await readSourceImage(item.url);
      if (token !== sourceToken) return;
      const image = R.canvas(bitmap.naturalWidth, bitmap.naturalHeight);
      image.getContext('2d', {willReadFrequently: true}).drawImage(bitmap, 0, 0);
      let dataUrl = image.toDataURL('image/png');
      if (dataUrl.length > 3_000_000) dataUrl = image.toDataURL('image/webp', .94);
      activeCloudPatternId = null;
      activeCloudImageId = item.id;
      setSource(
        {image, name: item.name, originalWidth: item.width || bitmap.naturalWidth,
          originalHeight: item.height || bitmap.naturalHeight, sample: false},
        {dataUrl, name: item.name, originalWidth: item.width || bitmap.naturalWidth,
          originalHeight: item.height || bitmap.naturalHeight}
      );
      renderCloudLibrary();
      navigateTo('conversion');
      announce('已载入云端原图「' + item.name + '」，可选择色板后点「生成图纸」。');
    } finally {
      cloudBusy = false;
      syncCloudButtons();
    }
  }

  function showRenameCloudPattern(item) {
    showDialog('重命名云端图纸', '<form id="cloud-rename-form">' +
      '<div class="field"><label for="cloud-rename-input">图纸名称</label><input id="cloud-rename-input" type="text" maxlength="72" required></div>' +
      '<div class="dialog-actions"><button type="button" class="button secondary" id="cloud-rename-cancel">取消</button>' +
      '<button type="submit" class="button primary">保存名称</button></div></form>');
    const input = $('cloud-rename-input');
    input.value = item.name;
    input.select();
    $('cloud-rename-cancel').addEventListener('click', () => $dialog.close());
    $('cloud-rename-form').addEventListener('submit', event => {
      event.preventDefault();
      const nextName = input.value.trim();
      if (!nextName) return;
      handleFile((async () => {
        const res = await cloudRequest('/api/poc/bead/patterns/' + encodeURIComponent(item.id) + '/rename', {
          method: 'PATCH',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({name: nextName})
        });
        if (activeCloudPatternId === item.id && project) {
          project = {...project, name: res.pattern.name};
          $('project-name').value = res.pattern.name;
          save();
        }
        $dialog.close();
        await refreshCloudLibrary({silent: true});
        announce('已重命名为「' + res.pattern.name + '」。');
      })());
    });
  }

  async function deleteCloudPattern(item) {
    if (!window.confirm('确认删除云端图纸「' + item.name + '」吗？此操作无法撤销。')) return;
    await cloudRequest('/api/poc/bead/patterns/' + encodeURIComponent(item.id), {method: 'DELETE'});
    if (activeCloudPatternId === item.id) {
      activeCloudPatternId = null;
      save();
    }
    await refreshCloudLibrary({silent: true});
    announce('已删除云端图纸「' + item.name + '」。');
  }

  async function deleteCloudImage(item) {
    if (!window.confirm('确认删除云端原图「' + item.name + '」吗？已保存的图纸本身不会被删除。')) return;
    await cloudRequest('/api/poc/bead/images/' + encodeURIComponent(item.id), {method: 'DELETE'});
    if (activeCloudImageId === item.id) {
      activeCloudImageId = null;
      save();
    }
    await refreshCloudLibrary({silent: true});
    announce('已删除云端原图「' + item.name + '」。');
  }

  bindFile('cloud-image-file', uploadCloudImageFile);
  $('save-source-cloud').addEventListener('click', () => handleFile(saveCurrentSourceToCloud()));
  $('cloud-save').addEventListener('click', () => handleFile(savePatternToCloud({asNew: false})));
  $('cloud-save-as').addEventListener('click', () => handleFile(savePatternToCloud({asNew: true})));
  $('cloud-save-current').addEventListener('click', () => handleFile(savePatternToCloud({asNew: false})));
  $('cloud-upload-image').addEventListener('click', () => $('cloud-image-file').click());
  $('open-cloud-images-link').addEventListener('click', event => {
    event.preventDefault();
    setCloudTab('images');
    navigateTo('cloud');
  });
  for (const button of all('[data-cloud-tab]')) {
    button.addEventListener('click', () => setCloudTab(button.dataset.cloudTab));
  }

  function init() {
    decorate();
    setCloudTab('patterns');
    let saved;
    try {
      saved = JSON.parse(localStorage.getItem(settingsKey));
      if (saved) project = C.projectOf(saved.project);
    } catch {
      saved = null;
      project = null;
    }
    activeCloudPatternId = saved?.cloudPatternId ?? null;
    activeCloudImageId = saved?.cloudImageId ?? null;
    restoreConversion(saved);
    if (project) {
      if (saved.originalProject) {
        try { originalProject = C.projectOf(saved.originalProject); } catch {}
      }
      const reduced = !fitsBoard(project, 104);
      if (reduced) originalProject = project;
      const lastProject = project;
      if (!fitsBoard(project, project.board)) project = fitOnBoard(project, 104);
      for (const id of viewInputs) {
        const value = saved.options?.[id];
        if (typeof value === 'boolean') $(id).checked = value;
      }
      project[manualEdits] = !!saved.manualDirty || reduced;
      activeColor = C.count(project).rows[0]?.index ?? 0;
      update({fields: true, resetView: true, persist: false});
      const previousSize = saved.conversion?.size ?? Math.max(Number(saved.conversion?.width) || 0,
        Number(saved.conversion?.height) || 0);
      if (previousSize > 0) $gridSize.value = C.dimension(previousSize);
      serializedSource = saved.serializedSource ?? null;
      restoreSource(serializedSource);
      if (!serializedSource?.sample) setView('chart');
      if (lastProject !== project) save();
      if (reduced) announce('已缩小旧版图纸。原尺寸备份可在「材料」页导出。');
    } else {
      startSample();
    }
    $('export-original').hidden = !originalProject;
    showPage({focus: false});
    syncCloudButtons();
    refreshCloudLibrary({silent: true});
    new ResizeObserver(scheduleDraw).observe($stage);
  }

  init();

})();

