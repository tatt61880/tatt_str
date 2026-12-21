(function () {
  'use strict';

  const VERSION_TEXT = 'v2026.12.14';

  const ID_NO_BLOCK = -1;
  const ID_INITIAL = -2;
  const ID_TARGET = -3;
  const ID_SIMPLE = 0;
  const BLOCK_WIDTH = 25;
  const BLOCK_HEIGHT = 19;
  const BLOCK_WIDTH_OUTPUT = 12;
  const BLOCK_HEIGHT_OUTPUT = 13;
  const FONT_NAME = '"MS Gothic", "Osaka-Mono", monospace';

  const FONT_URL = 'https://cdn.jsdelivr.net/gh/itouhiro/PixelMplus@d89b95f04eeb95bf98bb09cb9234a2f99d186df5';
  const FONT_INTEGRITY = {
    10: 'sha256-AbXkrqWju+gEY8F454aNWjTNdejte8TZcJfrsaca98c=',
    12: 'sha256-AvGUZ+p8wjXMBsVwt/bDsKEqb2gryNdMQ/LTI9l7zRI=',
  };
  const FONT_ALIASES = { '〜': '～', '‖': '∥', '−': '－' };
  const dotFonts = new Map();

  let canvasOutput;
  let contextOutput;
  let textInput;
  let dotFontInput;
  let drawLineInput;
  let fitWidthInput;
  let saveButton;
  let copyButton;
  let copyLabel;
  let copyTimer;
  let pendingCopy;
  let availableWidth = Infinity;
  let blockImage;
  let outputX = 0;
  let outputY = 0;
  let outputTop = 0;
  let outputBottom = 0;

  const rasterCanvas = document.createElement('canvas');
  const rasterContext = rasterCanvas.getContext('2d', {
    willReadFrequently: true,
  });

  document.addEventListener('DOMContentLoaded', initialize);

  async function initialize() {
    canvasOutput = document.getElementById('cv2');
    contextOutput = canvasOutput.getContext('2d');
    textInput = document.getElementById('text-input');
    dotFontInput = document.getElementById('dot-font');
    drawLineInput = document.getElementById('checkbox-draw-line');
    fitWidthInput = document.getElementById('fit-width');
    saveButton = document.getElementById('save-image');
    copyButton = document.getElementById('copy-image');
    copyLabel = copyButton.querySelector('span');

    document.getElementById('version').textContent = VERSION_TEXT;
    watchTextInput();

    try {
      blockImage = await loadImage('./images/blocks.png?v=2023.11.11');
    } catch {
      document.getElementById('status').textContent = 'ブロック画像を読み込めませんでした。ページを再読み込みしてください。';
      return;
    }

    saveButton.addEventListener('click', saveImage);
    if (
      typeof navigator.clipboard?.write === 'function' &&
      typeof ClipboardItem === 'function' &&
      (!ClipboardItem.supports || ClipboardItem.supports('image/png'))
    ) {
      copyButton.hidden = false;
      copyButton.addEventListener('click', copyImage);
    }

    const observer = new ResizeObserver(([entry]) => {
      availableWidth = entry.contentRect.width;
      updateFitWidth();
    });
    observer.observe(canvasOutput.parentElement);
    fitWidthInput.addEventListener('change', updateFitWidth);
    initFontSizes();
    dotFontInput.addEventListener('change', () => {
      // オフからオンに戻したときは、取得できなかった書体を再試行する。
      if (dotFontInput.checked) {
        for (const [size, font] of dotFonts) {
          if (font.failed) dotFonts.delete(size);
        }
      }
      render();
    });
    drawLineInput.addEventListener('change', render);

    render();
  }

  function watchTextInput() {
    // 読み込み中も末尾を残せるように、上限は貼り付けやドロップを検査できる時点で設定する。
    textInput.maxLength = 500;
    const pasteError = document.getElementById('paste-error');
    let draggingSelection = false;
    let replacingAll = false;

    function guardLength(event, data, replacing, operation) {
      pasteError.textContent = '';
      if (!data) return;
      const inserted = data.getData('text/plain').replace(/\r\n?/g, '\n');
      const selected = replacing ? textInput.selectionEnd - textInput.selectionStart : 0;
      if (textInput.value.length - selected + inserted.length <= textInput.maxLength) return;
      event.preventDefault();
      pasteError.textContent = `${operation}と${textInput.maxLength}文字を超えます。絵文字などは2文字分として数えます。`;
    }

    textInput.addEventListener('paste', (event) => guardLength(event, event.clipboardData, true, '貼り付ける'));
    textInput.addEventListener('dragstart', () => {
      draggingSelection = true;
    });
    textInput.addEventListener('dragend', () => {
      draggingSelection = false;
    });
    textInput.addEventListener('drop', (event) => {
      // 同じ入力欄で選択範囲を移動するときだけ、その文字数を引く。
      // WebKit では移動でも dropEffect が none になることがある。
      const effect = event.dataTransfer?.dropEffect;
      const moving = draggingSelection && (effect === 'move' || (effect === 'none' && !event.ctrlKey && !event.altKey));
      guardLength(event, event.dataTransfer, moving, 'ドロップする');
    });
    textInput.addEventListener('beforeinput', () => {
      replacingAll = textInput.selectionStart === 0 && textInput.selectionEnd === textInput.value.length;
    });
    textInput.addEventListener('input', () => {
      if (replacingAll) canvasOutput.parentElement.scrollLeft = 0;
      replacingAll = false;
      pasteError.textContent = '';
      if (blockImage) render();
    });
  }

  function initFontSizes() {
    const group = document.querySelector('.font-sizes');
    const sizes = [...group.querySelectorAll('input')];
    let slidingTouch = false;

    group.addEventListener('change', render);
    // 短くなぞった後、押し始めの数字に届くクリックで選択が戻るのを防ぐ。
    group.addEventListener('touchend', (event) => {
      if (slidingTouch && event.cancelable) event.preventDefault();
      if (event.touches.length === 0) slidingTouch = false;
    });
    group.addEventListener('pointerdown', (start) => {
      if (!start.isPrimary || start.button !== 0) return;
      // 前の操作でキャプチャが残っていても、欄外の押下でサイズ変更を始めない。
      if (group.hasPointerCapture(start.pointerId) && !group.contains(document.elementFromPoint(start.clientX, start.clientY))) {
        group.releasePointerCapture(start.pointerId);
        return;
      }
      if (start.pointerType === 'touch') slidingTouch = false;
      const original = sizes.find((input) => input.checked);
      let sliding = false;

      // 横に動き始めるまでは、通常のクリックと縦スクロールに任せる。
      function move(event) {
        if (event.pointerId !== start.pointerId) return;
        if (!event.buttons) {
          finish(event);
          return;
        }
        if (!sliding) {
          const dx = Math.abs(event.clientX - start.clientX);
          if (dx < 6 || dx <= Math.abs(event.clientY - start.clientY)) return;
          sliding = true;
          if (start.pointerType === 'touch') slidingTouch = true;
          group.setPointerCapture(event.pointerId);
        }
        selectAt(event.clientX);
      }

      function finish(event) {
        if (event.pointerId !== start.pointerId) return;
        window.removeEventListener('pointerdown', finish, true);
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', finish);
        window.removeEventListener('pointercancel', finish);
        if (!sliding) return;
        if (event.type === 'pointercancel') {
          original.click();
        } else if (event.type === 'pointerup') {
          selectAt(event.clientX);
        }
      }

      // pointerup を受け取れなかった場合も、次の押下に操作を持ち越さない。
      window.addEventListener('pointerdown', finish, true);
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', finish);
      window.addEventListener('pointercancel', finish);
    });

    function selectAt(x) {
      const size = sizes.find((input) => x <= input.getBoundingClientRect().right) ?? sizes.at(-1);
      if (!size.checked) size.click();
      size.focus({ preventScroll: true });
    }
  }

  function createPng() {
    return new Promise((resolve, reject) => {
      canvasOutput.toBlob((blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('PNG画像を作成できませんでした。'));
        }
      }, 'image/png');
    });
  }

  async function saveImage() {
    try {
      const blob = await createPng();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'tatt-str.png';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch {
      document.getElementById('status').textContent = '画像を保存できませんでした。';
    }
  }

  function resetCopyLabel() {
    clearTimeout(copyTimer);
    copyTimer = null;
    copyLabel.textContent = '画像をコピー';
  }

  async function copyImage() {
    if (pendingCopy) return;
    clearTimeout(copyTimer);
    copyLabel.textContent = 'コピー中…';
    const png = createPng();
    pendingCopy = png;
    // Safariでもクリック中に書き込みを開始できるように、PNGの生成を待たずに渡す。
    const write = async () => navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    let message;
    try {
      // 書き込みが先に拒否された場合も、PNGの生成エラーを処理する。
      await Promise.all([png, write()]);
      message = 'コピー完了';
    } catch {
      message = 'コピー失敗';
    }
    if (pendingCopy !== png) return;
    pendingCopy = null;
    copyLabel.textContent = message;
    copyTimer = setTimeout(resetCopyLabel, 1800);
  }

  function updateFitWidth() {
    fitWidthInput.parentElement.hidden = canvasOutput.width <= availableWidth;
    canvasOutput.classList.toggle('fit-width', fitWidthInput.checked);
  }

  async function loadDotFont(size) {
    const font = { size, loading: true, glyphs: new Map() };
    dotFonts.set(size, font);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(`${FONT_URL}/PixelMplus${size}-Regular.ttf`, {
        integrity: FONT_INTEGRITY[size],
        referrerPolicy: 'no-referrer',
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error('Failed to load PixelMplus');
      }
      const buffer = await response.arrayBuffer();
      const characters = getFontCharacters(buffer);
      const face = new FontFace(`PixelMplus${size}`, buffer);
      await face.load();
      document.fonts.add(face);
      font.characters = characters;
    } catch {
      // 通信できないときも端末のフォントで生成・保存できます。
      font.failed = true;
    } finally {
      clearTimeout(timer);
      font.loading = false;
      if (getDotSize() === size) render();
    }
  }

  function getDotSize() {
    if (!dotFontInput.checked) return 0;
    return getFontSize() === 10 ? 10 : 12;
  }

  function getFontCharacters(buffer) {
    // 上記のPixelMplus 2書体は cmap の先頭が format 4 で、各範囲内に欠番がありません。
    // 未収録の文字はドット化せず、端末のフォントで従来どおりに描きます。
    const view = new DataView(buffer);
    const count = view.getUint16(4);
    for (let i = 0; i < count; i++) {
      const offset = 12 + 16 * i;
      if (view.getUint32(offset) !== 0x636d6170) continue; // cmap
      const cmap = view.getUint32(offset + 8);
      const table = cmap + view.getUint32(cmap + 8);
      if (view.getUint16(table) !== 4) break;
      const bytes = view.getUint16(table + 6);
      const characters = new Uint8Array(65536);
      for (let j = 0; j < bytes - 2; j += 2) {
        const end = view.getUint16(table + 14 + j);
        const start = view.getUint16(table + 16 + bytes + j);
        characters.fill(1, start, end + 1);
      }
      return characters;
    }
    throw new Error('Unsupported PixelMplus font');
  }

  function getDotGlyph(font, character) {
    // 半角カナと半角濁点・半濁点は1書記素でも、フォントには別々に収録されている。
    if (/^[ｦ-ﾝ][ﾞﾟ]$/u.test(character)) {
      const kana = getDotGlyph(font, character[0]);
      const mark = getDotGlyph(font, character[1]);
      if (!kana || !mark) return null;
      return {
        width: kana.width + mark.width,
        rows: kana.rows.map((row, y) => (row << mark.width) | mark.rows[y]),
      };
    }
    // 濁点などが分かれた文字は、合成してから収録の有無を調べます。
    const key = character.length === 1 ? (FONT_ALIASES[character] ?? character) : character.normalize('NFC');
    const code = key.charCodeAt(0);
    if (key.length !== 1 || !font.characters[code] || code < 32 || code === 127 || code === 173) return null;
    if (font.glyphs.has(key)) return font.glyphs.get(key);

    // 5倍で描いた各ドットの中心を読み、輪郭のアンチエイリアスを避けます。
    // PixelMplus12 の字形は基準線から下に0.4ドットずれているため、5倍時に2px補正します。
    const size = font.size;
    const scale = 5;
    const center = Math.floor(scale / 2);
    const height = size + 1;
    const width = (size + 2) * scale;
    if (rasterCanvas.width !== width || rasterCanvas.height !== (height + 2) * scale) {
      rasterCanvas.width = width;
      rasterCanvas.height = (height + 2) * scale;
    }
    rasterContext.clearRect(0, 0, rasterCanvas.width, rasterCanvas.height);
    rasterContext.font = `${size * scale}px PixelMplus${size}`;
    rasterContext.textBaseline = 'alphabetic';
    rasterContext.fillText(key, scale, size * scale - (size === 12 ? 2 : 0));
    const image = rasterContext.getImageData(scale, scale, size * scale, height * scale);
    const advance = Math.round(rasterContext.measureText(key).width / scale);
    const rows = [];
    for (let y = 0; y < height; y++) {
      let row = 0;
      for (let x = 0; x < advance; x++) {
        row = (row << 1) | (getAlpha(image, x * scale + center, y * scale + center) !== 0 ? 1 : 0);
      }
      rows.push(row);
    }
    const glyph = { width: advance, rows };
    font.glyphs.set(key, glyph);
    return glyph;
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = src;
    });
  }

  function render() {
    const status = document.getElementById('status');
    // 編集前の画像に対するコピー結果を、新しい画像に表示しない。
    if (pendingCopy || copyTimer) {
      pendingCopy = null;
      resetCopyLabel();
    }
    // 復元などで maxlength を超えていた場合も、途中までの画像は保存させない。
    if (textInput.value.length > textInput.maxLength) {
      canvasOutput.width = canvasOutput.height = 1;
      updateFitWidth();
      status.textContent = `入力を${textInput.maxLength}文字以内にしてください。絵文字などは2文字分として数えます。`;
      saveButton.disabled = true;
      copyButton.disabled = true;
      return;
    }
    const text = textInput.value.replace(/\r\n?/g, '\n');
    const lines = text.split('\n');
    const fontSize = getFontSize();

    const size = getDotSize();
    if (text && size && !dotFonts.has(size)) loadDotFont(size);
    const dotFont = dotFonts.get(size);
    const glyphLines = createGlyphLines(lines, fontSize, dotFont);
    outputTop = Infinity;
    outputBottom = 1;
    let maxWidth = 0;
    for (const glyphs of glyphLines) {
      let width = 0;
      for (const data of glyphs) {
        for (let y = 0; y < data.length; y++) {
          for (let x = 0; x < data[y].length; x++) {
            if (data[y][x] === ID_NO_BLOCK) continue;
            outputTop = Math.min(outputTop, y * BLOCK_HEIGHT_OUTPUT - x);
            outputBottom = Math.max(outputBottom, y * BLOCK_HEIGHT_OUTPUT - x + BLOCK_HEIGHT);
          }
        }
        width += data[0].length + 1;
      }
      maxWidth = Math.max(maxWidth, width);
    }
    const blank = !Number.isFinite(outputTop);
    if (blank) {
      outputTop = 0;
      outputBottom = fontSize * BLOCK_HEIGHT_OUTPUT;
    }
    // 全行で同じ基準位置・高さを使い、先頭・途中・末尾の空行も残します。
    const lineHeight = outputBottom - outputTop;
    const lineGap = 2 * BLOCK_HEIGHT_OUTPUT;
    const outputWidth = Math.ceil((maxWidth + 1.5) * BLOCK_WIDTH_OUTPUT);
    const outputHeight = glyphLines.length * lineHeight + (glyphLines.length - 1) * lineGap;
    const tooWide = outputWidth > 16000;
    const tooTall = outputHeight > 16000;
    const tooLarge = outputWidth * outputHeight > 16000000;
    if (tooWide || tooTall || tooLarge) {
      canvasOutput.width = canvasOutput.height = 1;
      updateFitWidth();
      status.textContent =
        tooWide && !tooTall && !tooLarge
          ? '画像の横幅が大きすぎます。長い行に改行を入れるか、フォントサイズを小さくしてください。'
          : '画像が大きすぎます。文字数や行数を減らしてください。';
      saveButton.disabled = true;
      copyButton.disabled = true;
      return;
    }
    canvasOutput.width = text.length ? outputWidth : 1;
    canvasOutput.height = text.length ? outputHeight : 1;
    updateFitWidth();
    contextOutput.fillStyle = '#ffffff';
    contextOutput.fillRect(0, 0, canvasOutput.width, canvasOutput.height);
    outputY = 0;
    for (const glyphs of glyphLines) {
      outputX = 0;
      for (const data of glyphs) {
        addTatt(data);
        drawData(data);
        outputX += data[0].length + 1;
      }
      outputY += lineHeight + lineGap;
    }
    if (text && dotFont?.loading) {
      status.textContent = 'PixelMplusを読み込んでいます…';
    } else if (text && blank) {
      status.textContent = '描画できるブロックがないため、保存すると白紙の画像になります。';
    } else if (text && dotFont?.failed) {
      status.textContent = 'PixelMplusを読み込めなかったため、端末のフォントを使用しています。';
    } else {
      status.textContent = '';
    }
    saveButton.disabled = text.length === 0 || dotFont?.loading === true;
    copyButton.disabled = saveButton.disabled;
  }

  function getFontSize() {
    return Number(document.querySelector('input[name="font-size"]:checked').value);
  }

  function createGlyphLines(lines, fontSize, dotFont) {
    return lines.map((line) =>
      splitGraphemes(line).map((character) => {
        const bitmap = dotFont?.characters ? getDotGlyph(dotFont, character) : null;
        if (bitmap === null) return getCharData(character, fontSize);
        return getDotCharData(bitmap, fontSize, fontSize / dotFont.size);
      }),
    );
  }

  function getDotCharData(bitmap, fontSize, scale) {
    // 元の各ドットを整数境界まで拡大してブロックを配置します。
    const width = Math.round(bitmap.width * scale);
    const data = createEmptyData(fontSize * 2, width);
    const top = Math.ceil(fontSize * 1.5);
    const ascent = bitmap.rows.length - 2;
    let minX = width;
    let maxX = -1;
    for (let y = 0; y < bitmap.rows.length; y++) {
      const y0 = Math.round((y - ascent) * scale);
      const y1 = Math.round((y + 1 - ascent) * scale);
      for (let x = 0; x < bitmap.width; x++) {
        if ((bitmap.rows[y] & (1 << (bitmap.width - 1 - x))) === 0) continue;
        const x0 = Math.round(x * scale);
        const x1 = Math.round((x + 1) * scale);
        for (let row = top + y0; row < top + y1; row++) {
          data[row].fill(ID_SIMPLE, x0, x1);
        }
        minX = Math.min(minX, x0);
        maxX = Math.max(maxX, x1 - 1);
      }
    }
    if (maxX < 0) return data;
    return data.map((row) => row.slice(minX, maxX + 1));
  }

  function splitGraphemes(text) {
    if (typeof Intl.Segmenter === 'function') {
      const segmenter = new Intl.Segmenter(undefined, {
        granularity: 'grapheme',
      });
      return Array.from(segmenter.segment(text), ({ segment }) => segment);
    }
    return Array.from(text);
  }

  function getCharData(character, fontSize) {
    const font = `${fontSize}px ${FONT_NAME}`;
    rasterContext.font = font;
    const metrics = rasterContext.measureText(character);
    const leftPadding = Math.ceil(Math.max(0, metrics.actualBoundingBoxLeft));
    const measuredWidth = Math.max(1, Math.ceil(Math.max(metrics.width, metrics.actualBoundingBoxRight)) + leftPadding);
    const baseline = Math.ceil(fontSize * 1.5);
    const dataHeight = Math.max(fontSize * 2, baseline + Math.ceil(metrics.actualBoundingBoxDescent) + 1);

    rasterCanvas.width = measuredWidth;
    rasterCanvas.height = dataHeight;
    rasterContext.font = font;
    rasterContext.fillStyle = '#000000';
    rasterContext.textBaseline = 'alphabetic';
    rasterContext.fillText(character, leftPadding, baseline);

    const imageData = rasterContext.getImageData(0, 0, rasterCanvas.width, rasterCanvas.height);
    const horizontalBounds = findHorizontalBounds(imageData);

    if (horizontalBounds === null) {
      return createEmptyData(dataHeight, measuredWidth);
    }

    const { minX, maxX } = horizontalBounds;
    const dataWidth = maxX - minX + 1;
    const data = Array.from({ length: dataHeight }, () => Array(dataWidth).fill(ID_NO_BLOCK));

    for (let y = 0; y < dataHeight; y++) {
      for (let x = minX; x <= maxX; x++) {
        // アンチエイリアスで薄く描かれた横線なども、元の処理と同様に残します。
        if (getAlpha(imageData, x, y) !== 0) {
          data[y][x - minX] = ID_SIMPLE;
        }
      }
    }

    return data;
  }

  function findHorizontalBounds(imageData) {
    let minX = imageData.width;
    let maxX = -1;

    for (let x = 0; x < imageData.width; x++) {
      for (let y = 0; y < imageData.height; y++) {
        if (getAlpha(imageData, x, y) === 0) continue;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        break;
      }
    }

    if (maxX < 0) return null;
    return { minX, maxX };
  }

  function getAlpha(imageData, x, y) {
    return imageData.data[(y * imageData.width + x) * 4 + 3];
  }

  function createEmptyData(height, width) {
    return Array.from({ length: height }, () => Array(width).fill(ID_NO_BLOCK));
  }

  function addTatt(data) {
    const height = data.length;
    const width = data[0].length;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (data[y][x] === ID_SIMPLE) data[y][x] = ID_INITIAL;
      }
    }

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (data[y][x] === ID_INITIAL) {
          setTarget(x, y, data);
          redistributeId(data);
        }
      }
    }
  }

  function setTarget(x, y, data) {
    const height = data.length;
    const width = data[0].length;
    const stack = [[x, y]];
    const directions = [
      [-1, -1],
      [-1, 0],
      [-1, 1],
      [0, -1],
      [0, 1],
      [1, -1],
      [1, 0],
      [1, 1],
    ];

    while (stack.length > 0) {
      const [currentX, currentY] = stack.pop();
      if (data[currentY][currentX] !== ID_INITIAL) continue;
      data[currentY][currentX] = ID_TARGET;

      for (const [dx, dy] of directions) {
        const nextX = currentX + dx;
        const nextY = currentY + dy;
        if (0 <= nextX && nextX < width && 0 <= nextY && nextY < height && data[nextY][nextX] === ID_INITIAL) {
          stack.push([nextX, nextY]);
        }
      }
    }
  }

  function redistributeId(data) {
    const height = data.length;
    const width = data[0].length;
    const bounds = getTargetBounds(data);
    if (bounds === null) return;

    const { minX, minY, maxX, maxY } = bounds;

    if (minY !== maxY || maxX - minX >= 2) {
      setLegBlocks(data, bounds);
      setFaceBlocks(data, bounds);
    }

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (data[y][x] === ID_TARGET) data[y][x] = ID_SIMPLE;
      }
    }
  }

  function getTargetBounds(data) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -1;
    let maxY = -1;

    for (let y = 0; y < data.length; y++) {
      for (let x = 0; x < data[y].length; x++) {
        if (data[y][x] !== ID_TARGET) continue;
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }

    if (maxX < 0) return null;
    return { minX, minY, maxX, maxY };
  }

  function setLegBlocks(data, bounds) {
    for (let y = bounds.maxY; y >= bounds.minY; y--) {
      const targets = getTargetXs(data[y]);
      if (targets.length === 0) continue;

      const left = targets[0];
      const right = targets.at(-1);
      if (left === right) {
        data[y][left] = 5;
      } else {
        data[y][left] = 6;
        data[y][right] = 7;
      }
      return;
    }
  }

  function setFaceBlocks(data, bounds) {
    for (let y = bounds.minY; y <= bounds.maxY; y++) {
      const targets = getTargetXs(data[y]);
      if (targets.length === 0) continue;

      const left = targets[0];
      const right = targets.at(-1);
      if (left === right) {
        data[y][left] = 1;
      } else if (right - left === 1) {
        data[y][left] = 8;
        data[y][right] = 9;
      } else if (right - left === 2 && data[y][left + 1] === ID_TARGET) {
        data[y][left] = 2;
        data[y][left + 1] = 3;
        data[y][right] = 4;
      } else {
        data[y][left] = 1;
      }
      return;
    }
  }

  function getTargetXs(row) {
    const result = [];
    for (let x = 0; x < row.length; x++) {
      if (row[x] === ID_TARGET) result.push(x);
    }
    return result;
  }

  function drawData(data) {
    const height = data.length;
    const width = data[0].length;
    const drawLine = drawLineInput.checked;

    for (let y = height - 1; y >= 0; y--) {
      for (let x = width - 1; x >= 0; x--) {
        if (data[y][x] === ID_NO_BLOCK) continue;

        const posX = (outputX + x + 1) * BLOCK_WIDTH_OUTPUT;
        const posY = outputY + y * BLOCK_HEIGHT_OUTPUT - x - outputTop;
        drawBlock(posX, posY, data[y][x], 0);

        if (drawLine) continue;

        const hasRight = x !== width - 1 && data[y][x + 1] !== ID_NO_BLOCK;
        const hasBottom = y !== height - 1 && data[y + 1][x] !== ID_NO_BLOCK;

        if (hasRight && data[y][x] !== 8) drawBlock(posX, posY, 0, 1);
        if (hasBottom) drawBlock(posX, posY, 1, 1);

        if (y !== height - 1 && x !== 0 && !hasBottom && data[y + 1][x - 1] !== ID_NO_BLOCK) {
          drawBlock(posX, posY, 2, 1);
        }

        if (hasRight && hasBottom && data[y + 1][x + 1] !== ID_NO_BLOCK) {
          drawBlock(posX, posY, 3, 1);
        }
      }
    }
  }

  function drawBlock(x, y, id, row) {
    contextOutput.drawImage(blockImage, id * BLOCK_WIDTH, row * BLOCK_HEIGHT, BLOCK_WIDTH, BLOCK_HEIGHT, x, y, BLOCK_WIDTH, BLOCK_HEIGHT);
  }
})();
