const assert = require('node:assert/strict');
const test = require('node:test');
const { crc32, inflateSync } = require('node:zlib');
const createPng = require('../src/png.js');

const fallback = new Blob(['fallback'], { type: 'image/png' });

function makeCanvas(width, pixels) {
  const rgba = new Uint8ClampedArray(pixels.flat());
  return {
    width,
    height: pixels.length / width,
    getContext() {
      return {
        getImageData(x, y, w, h) {
          assert.equal(x, 0);
          assert.equal(w, width);
          return { data: rgba.slice(y * w * 4, (y + h) * w * 4) };
        },
      };
    },
    toBlob(callback, type) {
      assert.equal(type, 'image/png');
      callback(fallback);
    },
  };
}

async function checkPng(width, pixels) {
  const canvas = makeCanvas(width, pixels);
  const blob = await createPng(canvas);
  assert.equal(blob.type, 'image/png');
  const png = Buffer.from(await blob.arrayBuffer());
  assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a');

  const chunks = [];
  for (let offset = 8; offset < png.length;) {
    const end = offset + 8 + png.readUInt32BE(offset);
    const type = png.toString('ascii', offset + 4, offset + 8);
    assert.equal(png.readUInt32BE(end), crc32(png.subarray(offset + 4, end)), type);
    chunks.push({ type, data: png.subarray(offset + 8, end) });
    offset = end + 4;
  }
  const types = chunks.map((chunk) => chunk.type);
  assert.match(types.join(''), /^IHDR.*PLTE.*IDAT.*IEND$/);
  assert.equal(chunks.at(-1).data.length, 0);
  const header = chunks[0].data;
  assert.equal(header.readUInt32BE(0), width);
  assert.equal(header.readUInt32BE(4), canvas.height);
  assert.deepEqual([...header.subarray(8)], [8, 3, 0, 0, 0]);

  const palette = chunks.find((chunk) => chunk.type === 'PLTE').data;
  const alpha = chunks.find((chunk) => chunk.type === 'tRNS')?.data;
  assert.equal(palette.length, new Set(pixels.map((pixel) => pixel.join(','))).size * 3);
  const data = inflateSync(Buffer.concat(chunks.filter((chunk) => chunk.type === 'IDAT').map((chunk) => chunk.data)));
  assert.equal(data.length, (width + 1) * canvas.height);
  let pos = 0;
  const decoded = [];
  for (let y = 0; y < canvas.height; y++) {
    assert.equal(data[pos++], 0);
    for (let x = 0; x < width; x++) {
      const index = data[pos++];
      const start = index * 3;
      decoded.push([...palette.subarray(start, start + 3), alpha?.[index] ?? 255]);
    }
  }
  assert.deepEqual(decoded, pixels);
}

test('PNG-8で複数行の画像を保存しても色と画素の並びが変わらない', async () => {
  const white = [255, 255, 255, 255];
  const blue = [53, 135, 255, 255];
  const cyan = [0, 255, 255, 255];
  await checkPng(3, [white, blue, cyan, cyan, white, blue]);
});

const colors = Array.from({ length: 256 }, (_, i) => [i, 0, 0, 255]);

test('256色まで減色せずにPNG-8にできる', async () => {
  await checkPng(16, colors);
});

test('257色以上の画像はブラウザー標準のPNG出力に切り替える', async () => {
  assert.equal(await createPng(makeCanvas(257, [...colors, [0, 1, 0, 255]])), fallback);
});

test('透過や半透明がある画像はブラウザー標準のPNG出力に切り替える', async () => {
  for (const alpha of [0, 128]) {
    const canvas = makeCanvas(2, [colors[0], [0, 0, 0, alpha]]);
    assert.equal(await createPng(canvas), fallback);
  }
});
