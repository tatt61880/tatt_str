(function () {
  'use strict';

  const signature = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
  const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
    let crc = index;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    return crc;
  });

  function uint32(value) {
    return Uint8Array.of(value >>> 24, value >>> 16, value >>> 8, value);
  }

  function chunk(name, data) {
    const type = new TextEncoder().encode(name);
    let crc = 0xffffffff;
    for (const bytes of [type, data]) {
      for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
    }
    return new Blob([uint32(data.length), type, data, uint32(~crc)]);
  }

  function readIndexedPixels(canvas) {
    const { width, height } = canvas;
    const context = canvas.getContext('2d');
    const palette = [];
    const indices = new Map();
    const rows = new Uint8Array((width + 1) * height);
    let offset = 0;

    // RGBAの読み出しは一度に約1MiBまで。圧縮に入る前にクリック時点の画素を確定する。
    const step = Math.max(1, Math.floor(262144 / width));
    for (let y = 0; y < height; y += step) {
      const count = Math.min(step, height - y);
      const { data } = context.getImageData(0, y, width, count);
      let i = 0;
      for (let row = 0; row < count; row++) {
        offset++; // 各行の先頭はフィルターなし（0）
        for (let x = 0; x < width; x++, i += 4) {
          if (data[i + 3] !== 255) return null;
          const rgb = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
          let index = indices.get(rgb);
          if (index === undefined) {
            if (indices.size === 256) return null;
            index = indices.size;
            indices.set(rgb, index);
            palette.push(data[i], data[i + 1], data[i + 2]);
          }
          rows[offset++] = index;
        }
      }
    }
    return { width, height, palette, rows };
  }

  async function encodePng8({ width, height, palette, rows }, compressor) {
    const header = Uint8Array.of(...uint32(width), ...uint32(height), 8, 3, 0, 0, 0);
    const stream = new Blob([rows]).stream().pipeThrough(compressor);
    const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
    return new Blob(
      [
        signature,
        chunk('IHDR', header),
        chunk('PLTE', Uint8Array.from(palette)),
        chunk('IDAT', compressed),
        chunk('IEND', new Uint8Array()),
      ],
      { type: 'image/png' },
    );
  }

  async function createPng(canvas) {
    if (typeof CompressionStream === 'function') {
      try {
        const compressor = new CompressionStream('deflate');
        const pixels = readIndexedPixels(canvas);
        if (pixels) return encodePng8(pixels, compressor);
      } catch {
        // 画素の読み出しや圧縮の初期化ができない環境では標準のPNG出力を使う。
      }
    }

    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('PNG画像を作成できませんでした。'));
      }, 'image/png');
    });
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = createPng;
  else window.createTattPng = createPng;
})();
