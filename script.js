let cvReady = false;
let resultDataUrl = null;

// Guarda a imagem original completa (sem máscara) em tamanho de trabalho,
// para a caneta mágica poder "restaurar" pixels.
let originalImageData = null; // ImageData RGBA original
let currentMask = null;       // Uint8ClampedArray do alfa atual (mesmo tamanho da imagem)
let workW = 0, workH = 0;

let currentTool = 'none';
let isDrawing = false;
let magicEraserFired = false;
let BRUSH_RADIUS = 14;         // ajustável via slider, em px da imagem de trabalho
const COLOR_TOLERANCE = 32;    // tolerância de cor para a borracha mágica (flood fill)
let radiusPreviewTimeout = null;

// Undo/redo: pilhas de snapshots do currentMask
let undoStack = [];
let redoStack = [];
const MAX_HISTORY = 30;

// Carrega OpenCV.js
const script = document.createElement('script');
script.src = 'https://docs.opencv.org/4.8.0/opencv.js';
document.head.appendChild(script);

var Module = {
  onRuntimeInitialized() {
    cvReady = true;
    document.getElementById('cv-status').textContent = '✓ OpenCV pronto';
    setTimeout(() => document.getElementById('cv-status').style.display = 'none', 2000);
  }
};

// ---------- Upload ----------
const dropZone = document.getElementById('drop-zone');
const fileInput = document.getElementById('file-input');

dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('drag-over'); });
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
dropZone.addEventListener('drop', e => {
  e.preventDefault();
  dropZone.classList.remove('drag-over');
  const file = e.dataTransfer.files[0];
  if (file && file.type.startsWith('image/')) loadFile(file);
});
fileInput.addEventListener('change', () => { if (fileInput.files[0]) loadFile(fileInput.files[0]); });

function loadFile(file) {
  const reader = new FileReader();
  reader.onload = e => {
    document.getElementById('original-img').src = e.target.result;
    document.getElementById('panel').style.display = 'flex';
    document.getElementById('process-btn').style.display = 'inline-block';
    document.getElementById('download-btn').style.display = 'none';
    document.getElementById('reset-btn').style.display = 'none';
    document.getElementById('toolbar').style.display = 'none';
    resultDataUrl = null;
    originalImageData = null;
    currentMask = null;
    undoStack = [];
    redoStack = [];
    setStatus('');
    const editCanvas = document.getElementById('edit-canvas');
    editCanvas.getContext('2d').clearRect(0, 0, editCanvas.width, editCanvas.height);
  };
  reader.readAsDataURL(file);
}

// ---------- Processamento (GrabCut) ----------
function processImage() {
  if (!cvReady) { setStatus('OpenCV ainda carregando, aguarde…', 'error'); return; }

  const btn = document.getElementById('process-btn');
  btn.disabled = true;
  setStatus('<span class="spinner"></span>Processando com GrabCut…', 'loading');

  setTimeout(() => {
    try {
      runGrabCut();
    } catch(e) {
      setStatus('Erro: ' + e.message, 'error');
      btn.disabled = false;
    }
  }, 50);
}

function runGrabCut() {
  const img = document.getElementById('original-img');
  const canvas = document.getElementById('work-canvas');
  const ctx = canvas.getContext('2d');

  const MAX = 800;
  let w = img.naturalWidth, h = img.naturalHeight;
  if (w > MAX || h > MAX) {
    const ratio = Math.min(MAX / w, MAX / h);
    w = Math.round(w * ratio);
    h = Math.round(h * ratio);
  }

  canvas.width = w;
  canvas.height = h;
  ctx.drawImage(img, 0, 0, w, h);

  const src = cv.imread(canvas);
  const bgdModel = new cv.Mat();
  const fgdModel = new cv.Mat();
  const mask = new cv.Mat();

  const margin = 0.02;
  const rect = new cv.Rect(
    Math.round(w * margin),
    Math.round(h * margin),
    Math.round(w * (1 - margin * 2)),
    Math.round(h * (1 - margin * 2))
  );

  cv.cvtColor(src, src, cv.COLOR_RGBA2RGB);
  cv.grabCut(src, mask, rect, bgdModel, fgdModel, 10, cv.GC_INIT_WITH_RECT);

  const tmp1 = new cv.Mat(), tmp2 = new cv.Mat(), mask2 = new cv.Mat();
  const matFGD = new cv.Mat(mask.rows, mask.cols, cv.CV_8UC1, new cv.Scalar(cv.GC_FGD));
  const matPRFGD = new cv.Mat(mask.rows, mask.cols, cv.CV_8UC1, new cv.Scalar(cv.GC_PR_FGD));
  cv.compare(mask, matFGD, tmp1, cv.CMP_EQ);
  cv.compare(mask, matPRFGD, tmp2, cv.CMP_EQ);
  cv.bitwise_or(tmp1, tmp2, mask2);

  const maskSmooth = new cv.Mat();
  cv.GaussianBlur(mask2, maskSmooth, new cv.Size(3, 3), 0);

  // Imagem original RGBA em tamanho de trabalho
  ctx.drawImage(img, 0, 0, w, h);
  const srcRGBA = cv.imread(canvas);
  const channels = new cv.MatVector();
  cv.split(srcRGBA, channels);

  // Guarda a imagem original (sem alfa aplicado) para o editor
  workW = w; workH = h;
  originalImageData = ctx.getImageData(0, 0, w, h); // RGBA cheio, alfa=255
  currentMask = new Uint8ClampedArray(maskSmooth.data); // alfa calculado pelo GrabCut
  undoStack = [];
  redoStack = [];

  channels.set(3, maskSmooth);
  const result = new cv.Mat();
  cv.merge(channels, result);

  ctx.clearRect(0, 0, w, h);
  cv.imshow(canvas, result);

  // Desenha no canvas editável visível
  const editCanvas = document.getElementById('edit-canvas');
  editCanvas.width = w;
  editCanvas.height = h;
  const editCtx = editCanvas.getContext('2d');
  editCtx.clearRect(0, 0, w, h);
  editCtx.drawImage(canvas, 0, 0);

  resultDataUrl = canvas.toDataURL('image/png');
  document.getElementById('download-btn').style.display = 'inline-block';
  document.getElementById('reset-btn').style.display = 'inline-block';
  document.getElementById('undo-btn').style.display = 'inline-block';
  document.getElementById('redo-btn').style.display = 'inline-block';
  document.getElementById('toolbar').style.display = 'flex';
  setStatus('✓ Pronto! Use as ferramentas para ajustar.', 'success');
  document.getElementById('process-btn').disabled = false;

  [src, bgdModel, fgdModel, mask, tmp1, tmp2, mask2, matFGD, matPRFGD, maskSmooth, srcRGBA, result, channels].forEach(m => {
    try { m.delete(); } catch(e) {}
  });

  setupEditCanvas();
}

// ---------- Editor: ferramentas ----------
function setTool(tool) {
  currentTool = tool;
  document.querySelectorAll('.tool-btn').forEach(b => b.classList.toggle('active', b.dataset.tool === tool));

  const sizeControl = document.getElementById('brush-size-control');
  const cursor = document.getElementById('brush-cursor');
  const needsBrush = (tool === 'eraser' || tool === 'magic-pen' || tool === 'magic-eraser');
  sizeControl.style.display = needsBrush ? 'flex' : 'none';
  if (!needsBrush) cursor.style.display = 'none';
  updateCursorVisual();
}

function onBrushSizeChange(value) {
  BRUSH_RADIUS = parseInt(value, 10);
  document.getElementById('brush-size-value').textContent = BRUSH_RADIUS + 'px';
  updateCursorVisual();
  showRadiusPreview();
}

function updateCursorVisual() {
  const cursor = document.getElementById('brush-cursor');
  // Tamanho do cursor na tela precisa considerar o zoom do canvas (CSS vs resolução real)
  const canvas = document.getElementById('edit-canvas');
  if (!canvas || !canvas.width) return;
  const rect = canvas.getBoundingClientRect();
  const scale = rect.width / canvas.width;
  const screenDiameter = BRUSH_RADIUS * 2 * scale;
  cursor.style.width = screenDiameter + 'px';
  cursor.style.height = screenDiameter + 'px';
}

function showRadiusPreview() {
  const preview = document.getElementById('radius-preview');
  const diameter = BRUSH_RADIUS * 4; // escala maior para visualização central, em px de tela
  preview.style.width = diameter + 'px';
  preview.style.height = diameter + 'px';
  preview.style.display = 'block';
  clearTimeout(radiusPreviewTimeout);
  radiusPreviewTimeout = setTimeout(() => { preview.style.display = 'none'; }, 500);
}

function setupEditCanvas() {
  const canvas = document.getElementById('edit-canvas');
  const w = canvas.width, h = canvas.height;
  // Guarda o conteúdo atual antes de clonar (clonar perde o conteúdo desenhado)
  const snapshot = document.createElement('canvas');
  snapshot.width = w;
  snapshot.height = h;
  snapshot.getContext('2d').drawImage(canvas, 0, 0);

  // Remove listeners antigos clonando o nó
  const newCanvas = canvas.cloneNode(false);
  canvas.parentNode.replaceChild(newCanvas, canvas);
  newCanvas.id = 'edit-canvas';
  newCanvas.width = w;
  newCanvas.height = h;
  newCanvas.getContext('2d').drawImage(snapshot, 0, 0);

  newCanvas.addEventListener('mousedown', e => { isDrawing = true; beginStroke(); applyToolAt(e); });
  newCanvas.addEventListener('mousemove', e => {
    moveCursorVisual(e.clientX, e.clientY);
    if (isDrawing) applyToolAt(e);
  });
  newCanvas.addEventListener('mouseenter', () => {
    if (currentTool !== 'none') document.getElementById('brush-cursor').style.display = 'block';
  });
  window.addEventListener('mouseup', () => { if (isDrawing) { isDrawing = false; endStroke(); } });
  newCanvas.addEventListener('mouseleave', () => { document.getElementById('brush-cursor').style.display = 'none'; });

  // Touch
  newCanvas.addEventListener('touchstart', e => { e.preventDefault(); isDrawing = true; beginStroke(); applyToolAt(e.touches[0]); });
  newCanvas.addEventListener('touchmove', e => {
    e.preventDefault();
    moveCursorVisual(e.touches[0].clientX, e.touches[0].clientY);
    if (isDrawing) applyToolAt(e.touches[0]);
  });
  window.addEventListener('touchend', () => { if (isDrawing) { isDrawing = false; endStroke(); } });

  updateCursorVisual();
}

function beginStroke() {
  magicEraserFired = false;
  if (currentMask) undoStack.push(currentMask.slice());
  if (undoStack.length > MAX_HISTORY) undoStack.shift();
  redoStack = []; // nova ação invalida o redo
}

function endStroke() {
  // snapshot já foi salvo no início do traço; nada a fazer aqui além de log futuro se precisar
}

function undo() {
  if (undoStack.length === 0 || !currentMask) return;
  redoStack.push(currentMask.slice());
  currentMask = undoStack.pop();
  renderEditCanvas();
}

function redo() {
  if (redoStack.length === 0 || !currentMask) return;
  undoStack.push(currentMask.slice());
  currentMask = redoStack.pop();
  renderEditCanvas();
}

document.addEventListener('keydown', e => {
  const isCtrl = e.ctrlKey || e.metaKey; // metaKey cobre Cmd no Mac
  if (!isCtrl) return;
  if (e.key === 'z' || e.key === 'Z') {
    e.preventDefault();
    undo();
  } else if (e.key === 'y' || e.key === 'Y') {
    e.preventDefault();
    redo();
  }
});

function moveCursorVisual(clientX, clientY) {
  const cursor = document.getElementById('brush-cursor');
  if (currentTool === 'none') return;
  cursor.style.left = clientX + 'px';
  cursor.style.top = clientY + 'px';
  cursor.style.display = 'block';
}

function getCanvasCoords(evt) {
  const canvas = document.getElementById('edit-canvas');
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  const x = Math.round((evt.clientX - rect.left) * scaleX);
  const y = Math.round((evt.clientY - rect.top) * scaleY);
  return { x, y };
}

function applyToolAt(evt) {
  if (currentTool === 'none') return;
  const { x, y } = getCanvasCoords(evt);
  if (x < 0 || y < 0 || x >= workW || y >= workH) return;

  if (currentTool === 'eraser') {
    brushAlpha(x, y, 0);
  } else if (currentTool === 'magic-pen') {
    brushAlpha(x, y, 255);
  } else if (currentTool === 'magic-eraser') {
    if (!magicEraserFired) { // só dispara uma vez por clique (flood fill é caro)
      floodFillErase(x, y);
      magicEraserFired = true;
    }
  }
  renderEditCanvas();
}

// Pincel circular: seta alfa em currentMask
function brushAlpha(cx, cy, alphaValue) {
  const r = BRUSH_RADIUS;
  const r2 = r * r;
  for (let dy = -r; dy <= r; dy++) {
    const y = cy + dy;
    if (y < 0 || y >= workH) continue;
    for (let dx = -r; dx <= r; dx++) {
      if (dx*dx + dy*dy > r2) continue;
      const x = cx + dx;
      if (x < 0 || x >= workW) continue;
      currentMask[y * workW + x] = alphaValue;
    }
  }
}

// Flood fill (região conectada) por similaridade de cor, zera alfa
function floodFillErase(startX, startY) {
  const data = originalImageData.data;
  const idx0 = (startY * workW + startX) * 4;
  const r0 = data[idx0], g0 = data[idx0+1], b0 = data[idx0+2];

  const visited = new Uint8Array(workW * workH);
  const stack = [[startX, startY]];
  const tol2 = COLOR_TOLERANCE * COLOR_TOLERANCE;

  while (stack.length) {
    const [x, y] = stack.pop();
    if (x < 0 || y < 0 || x >= workW || y >= workH) continue;
    const pos = y * workW + x;
    if (visited[pos]) continue;
    visited[pos] = 1;

    const idx = pos * 4;
    const dr = data[idx] - r0, dg = data[idx+1] - g0, db = data[idx+2] - b0;
    const dist2 = dr*dr + dg*dg + db*db;
    if (dist2 > tol2) continue;

    currentMask[pos] = 0;

    stack.push([x+1, y]);
    stack.push([x-1, y]);
    stack.push([x, y+1]);
    stack.push([x, y-1]);
  }
}

function renderEditCanvas() {
  const canvas = document.getElementById('edit-canvas');
  const ctx = canvas.getContext('2d');
  const imgData = ctx.createImageData(workW, workH);
  const src = originalImageData.data;
  const out = imgData.data;
  for (let i = 0; i < workW * workH; i++) {
    out[i*4] = src[i*4];
    out[i*4+1] = src[i*4+1];
    out[i*4+2] = src[i*4+2];
    out[i*4+3] = currentMask[i];
  }
  ctx.putImageData(imgData, 0, 0);
  resultDataUrl = canvas.toDataURL('image/png');
}

function resetEdits() {
  if (!originalImageData) return;
  runGrabCut(); // reprocessa do zero
}

function setStatus(msg, type = '') {
  const el = document.getElementById('status');
  el.innerHTML = msg;
  el.className = 'status' + (type ? ' ' + type : '');
}

function toggleDownloadMenu() {
  const menu = document.getElementById('download-menu');
  menu.style.display = menu.style.display === 'none' ? 'block' : 'none';
}

document.addEventListener('click', e => {
  const btn = document.getElementById('download-btn');
  const menu = document.getElementById('download-menu');
  if (menu && btn && !btn.contains(e.target) && !menu.contains(e.target)) {
    menu.style.display = 'none';
  }
});

function downloadResult(format) {
  if (!resultDataUrl) return;

  const src = document.getElementById('edit-canvas');
  const tmp = document.createElement('canvas');

  if (format === 'ico') {
    tmp.width = 32;
    tmp.height = 32;
  } else {
    tmp.width = workW;
    tmp.height = workH;
  }

  const ctx = tmp.getContext('2d');

  if (format === 'jpeg') {
    // Fundo branco para JPEG (não suporta transparência)
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, tmp.width, tmp.height);
  }

  ctx.drawImage(src, 0, 0, tmp.width, tmp.height);

  let mimeType, extension;
  if (format === 'jpeg') {
    mimeType = 'image/jpeg';
    extension = 'jpg';
  } else {
    // PNG e ICO: ambos exportam como PNG (ICO moderno aceita PNG internamente)
    mimeType = 'image/png';
    extension = format === 'ico' ? 'ico' : 'png';
  }

  const a = document.createElement('a');
  a.href = tmp.toDataURL(mimeType, format === 'jpeg' ? 0.95 : undefined);
  a.download = `sem-fundo.${extension}`;
  a.click();
}
