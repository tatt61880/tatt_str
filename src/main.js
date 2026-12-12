(function () {
  'use strict';

  const VERSION_TEXT = 'v2026.12.12';

  const ID_NO_BLOCK = -1;
  const ID_INITIAL = -2;
  const ID_TARGET = -3;
  const ID_SIMPLE = 0;
  const BLOCK_WIDTH = 25;
  const BLOCK_HEIGHT = 19;
  const BLOCK_WIDTH_OUTPUT = 12;
  const BLOCK_HEIGHT_OUTPUT = 13;
  const FONT_NAME = '"MS Gothic", "Osaka-Mono", monospace';
  const DEFAULT_FONT_SIZE = 12;
  const MIN_FONT_SIZE = 2;
  const MAX_FONT_SIZE = 20;

  const FONT_URL =
    'https://cdn.jsdelivr.net/gh/itouhiro/PixelMplus@d89b95f04eeb95bf98bb09cb9234a2f99d186df5';
  const FONT_INTEGRITY = {
    10: 'sha256-AbXkrqWju+gEY8F454aNWjTNdejte8TZcJfrsaca98c=',
    12: 'sha256-AvGUZ+p8wjXMBsVwt/bDsKEqb2gryNdMQ/LTI9l7zRI=',
  };
  const FONT_ALIASES = { '〜': '～', '‖': '∥', '−': '－' };
  const dotFonts = new Map();

  let canvasPreview;
  let canvasOutput;
  let contextPreview;
  let contextOutput;
  let textInput;
  let fontSizeInput;
  let dotFontInput;
  let fontError = false;
  let drawLineInput;
  let fitWidthInput;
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
    canvasPreview = document.getElementById('cv1');
    canvasOutput = document.getElementById('cv2');
    contextPreview = canvasPreview.getContext('2d');
    contextOutput = canvasOutput.getContext('2d');
    textInput = document.getElementById('text-input');
    fontSizeInput = document.getElementById('font-size-input');
    dotFontInput = document.getElementById('dot-font');
    drawLineInput = document.getElementById('checkbox-draw-line');
    fitWidthInput = document.getElementById('fit-width');

    document.getElementById('version').textContent = VERSION_TEXT;
    textInput.value = 'Hello!!';
    fontSizeInput.value = DEFAULT_FONT_SIZE;

    try {
      blockImage = await loadImage('./images/blocks.png?v=2023.11.11');
    } catch {
      document.getElementById('status').textContent =
        'ブロック画像を読み込めませんでした。ページを再読み込みしてください。';
      return;
    }

    document.getElementById('save-image').addEventListener('click', () => {
      canvasOutput.toBlob((blob) => {
        if (!blob) {
          document.getElementById('status').textContent =
            '画像を保存できませんでした。';
          return;
        }
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'tatt-str.png';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      }, 'image/png');
    });

    const observer = new ResizeObserver(([entry]) => {
      availableWidth = entry.contentRect.width;
      updateFitWidth();
    });
    observer.observe(canvasOutput.parentElement);
    fitWidthInput.addEventListener('change', updateFitWidth);
    textInput.addEventListener('input', render);
    fontSizeInput.addEventListener('input', render);
    dotFontInput.addEventListener('change', () => {
      fontError = false;
      render();
    });
    drawLineInput.addEventListener('change', render);

    render();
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
      const response = await fetch(
        `${FONT_URL}/PixelMplus${size}-Regular.ttf`,
        {
          integrity: FONT_INTEGRITY[size],
          referrerPolicy: 'no-referrer',
          signal: controller.signal,
        }
      );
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
      dotFonts.delete(size);
      if (getDotSize() === size) {
        dotFontInput.checked = false;
        fontError = true;
      }
    } finally {
      clearTimeout(timer);
      font.loading = false;
      if (getDotSize() === size || fontError) render();
    }
  }

  function getDotSize() {
    const fontSize = getFontSize();
    if (!dotFontInput.checked || fontSize < 10) return 0;
    return fontSize < 12 ? 10 : 12;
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
    // 濁点などが分かれた文字は、合成してから収録の有無を調べます。
    const key =
      character.length === 1
        ? FONT_ALIASES[character] ?? character
        : character.normalize('NFC');
    const code = key.charCodeAt(0);
    if (
      key.length !== 1 ||
      !font.characters[code] ||
      code < 32 ||
      code === 127 ||
      code === 173
    )
      return null;
    if (font.glyphs.has(key)) return font.glyphs.get(key);

    // 5倍で描いた各ドットの中心を読み、輪郭のアンチエイリアスを避けます。
    // PixelMplus12 の字形は基準線から下に0.4ドットずれているため、5倍時に2px補正します。
    const size = font.size;
    const scale = 5;
    const center = Math.floor(scale / 2);
    const height = size + 1;
    const width = (size + 2) * scale;
    if (
      rasterCanvas.width !== width ||
      rasterCanvas.height !== (height + 2) * scale
    ) {
      rasterCanvas.width = width;
      rasterCanvas.height = (height + 2) * scale;
    }
    rasterContext.clearRect(0, 0, rasterCanvas.width, rasterCanvas.height);
    rasterContext.font = `${size * scale}px PixelMplus${size}`;
    rasterContext.textBaseline = 'alphabetic';
    rasterContext.fillText(key, scale, size * scale - (size === 12 ? 2 : 0));
    const image = rasterContext.getImageData(
      scale,
      scale,
      size * scale,
      height * scale
    );
    const advance = Math.round(rasterContext.measureText(key).width / scale);
    const rows = [];
    for (let y = 0; y < height; y++) {
      let row = 0;
      for (let x = 0; x < advance; x++) {
        row =
          (row << 1) |
          (getAlpha(image, x * scale + center, y * scale + center) !== 0
            ? 1
            : 0);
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
    const text = textInput.value.slice(0, 500).replace(/\r\n?/g, '\n');
    const lines = text.split('\n');
    const fontSize = getFontSize();

    dotFontInput.disabled = fontSize < 10;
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
            outputBottom = Math.max(
              outputBottom,
              y * BLOCK_HEIGHT_OUTPUT - x + BLOCK_HEIGHT
            );
          }
        }
        width += data[0].length + 1;
      }
      maxWidth = Math.max(maxWidth, width);
    }
    if (!Number.isFinite(outputTop)) {
      outputTop = 0;
      outputBottom = fontSize * BLOCK_HEIGHT_OUTPUT;
    }
    // 全行で同じ基準位置・高さを使い、先頭・途中・末尾の空行も残します。
    const lineHeight = outputBottom - outputTop;
    const lineGap = 2 * BLOCK_HEIGHT_OUTPUT;
    const outputWidth = Math.ceil((maxWidth + 1.5) * BLOCK_WIDTH_OUTPUT);
    const outputHeight =
      glyphLines.length * lineHeight + (glyphLines.length - 1) * lineGap;
    const status = document.getElementById('status');
    const save = document.getElementById('save-image');
    if (
      outputWidth > 16000 ||
      outputHeight > 16000 ||
      outputWidth * outputHeight > 16000000
    ) {
      canvasOutput.width = canvasOutput.height = 1;
      updateFitWidth();
      status.textContent =
        '画像が大きすぎます。文字数や行数を減らしてください。';
      save.disabled = true;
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
      status.textContent = 'ドットフォントを読み込んでいます…';
    } else if (fontError) {
      status.textContent =
        'ドットフォントを読み込めなかったため、端末のフォントを使用しています。';
    } else {
      status.textContent = '';
    }
    save.disabled = text.length === 0 || dotFont?.loading === true;
  }

  function getFontSize() {
    if (fontSizeInput.value === '') return DEFAULT_FONT_SIZE;
    const value = Math.round(Number(fontSizeInput.value));
    if (!Number.isFinite(value)) return DEFAULT_FONT_SIZE;
    return Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, value));
  }

  function createGlyphLines(lines, fontSize, dotFont) {
    const characters = lines.map(splitGraphemes);
    if (!dotFont?.characters) {
      drawPreview(lines, fontSize);
      return characters.map((line) =>
        line.map((character) => getCharData(character, fontSize))
      );
    }

    const scale = fontSize / dotFont.size;
    const font = `${fontSize}px ${FONT_NAME}`;
    contextPreview.font = font;
    const glyphs = characters.map((line) =>
      line.map((character) => {
        const bitmap = getDotGlyph(dotFont, character);
        const width = bitmap
          ? Math.round(bitmap.width * scale)
          : Math.ceil(contextPreview.measureText(character).width);
        return { character, bitmap, width };
      })
    );
    const lineHeight = fontSize + 6;
    canvasPreview.width =
      4 +
      Math.max(
        ...glyphs.map((line) =>
          line.reduce((sum, glyph) => sum + glyph.width, 0)
        )
      );
    canvasPreview.height = lines.length * lineHeight;
    contextPreview.font = font;
    contextPreview.fillStyle = 'blue';
    contextPreview.textBaseline = 'alphabetic';
    return glyphs.map((line, index) => {
      let x = 2;
      const baseline = index * lineHeight + 2 + fontSize;
      return line.map(({ character, bitmap, width }) => {
        const left = x;
        x += width;
        if (bitmap)
          return drawDotGlyph(bitmap, width, fontSize, scale, left, baseline);
        contextPreview.fillText(character, left, baseline);
        return getCharData(character, fontSize);
      });
    });
  }

  function drawDotGlyph(bitmap, width, fontSize, scale, left, baseline) {
    // 元の各ドットを整数境界まで拡大し、通常表示とブロックに同じ字形を使います。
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
        contextPreview.fillRect(left + x0, baseline + y0, x1 - x0, y1 - y0);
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

  function drawPreview(lines, fontSize) {
    const font = `${fontSize}px ${FONT_NAME}`;
    contextPreview.font = font;

    const measuredWidth = Math.ceil(
      Math.max(...lines.map((line) => contextPreview.measureText(line).width))
    );
    canvasPreview.width = Math.max(1, measuredWidth + 4);
    const lineHeight = fontSize + 6;
    canvasPreview.height = lines.length * lineHeight;

    contextPreview.font = font;
    contextPreview.fillStyle = 'blue';
    contextPreview.textBaseline = 'top';
    lines.forEach((line, index) =>
      contextPreview.fillText(line, 2, 2 + index * lineHeight)
    );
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
    const measuredWidth = Math.max(
      1,
      Math.ceil(Math.max(metrics.width, metrics.actualBoundingBoxRight)) +
        leftPadding
    );
    const baseline = Math.ceil(fontSize * 1.5);
    const dataHeight = Math.max(
      fontSize * 2,
      baseline + Math.ceil(metrics.actualBoundingBoxDescent) + 1
    );

    rasterCanvas.width = measuredWidth;
    rasterCanvas.height = dataHeight;
    rasterContext.font = font;
    rasterContext.fillStyle = '#000000';
    rasterContext.textBaseline = 'alphabetic';
    rasterContext.fillText(character, leftPadding, baseline);

    const imageData = rasterContext.getImageData(
      0,
      0,
      rasterCanvas.width,
      rasterCanvas.height
    );
    const horizontalBounds = findHorizontalBounds(imageData);

    if (horizontalBounds === null) {
      return createEmptyData(dataHeight, measuredWidth);
    }

    const { minX, maxX } = horizontalBounds;
    const dataWidth = maxX - minX + 1;
    const data = Array.from({ length: dataHeight }, () =>
      Array(dataWidth).fill(ID_NO_BLOCK)
    );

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
        if (
          0 <= nextX &&
          nextX < width &&
          0 <= nextY &&
          nextY < height &&
          data[nextY][nextX] === ID_INITIAL
        ) {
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

        if (
          y !== height - 1 &&
          x !== 0 &&
          !hasBottom &&
          data[y + 1][x - 1] !== ID_NO_BLOCK
        ) {
          drawBlock(posX, posY, 2, 1);
        }

        if (hasRight && hasBottom && data[y + 1][x + 1] !== ID_NO_BLOCK) {
          drawBlock(posX, posY, 3, 1);
        }
      }
    }
  }

  function drawBlock(x, y, id, row) {
    contextOutput.drawImage(
      blockImage,
      id * BLOCK_WIDTH,
      row * BLOCK_HEIGHT,
      BLOCK_WIDTH,
      BLOCK_HEIGHT,
      x,
      y,
      BLOCK_WIDTH,
      BLOCK_HEIGHT
    );
  }
})();
