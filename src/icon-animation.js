(function () {
  'use strict';

  const stage = document.getElementById('icon-animation');
  const canvas = stage.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  if (!stage.showModal || !ctx) return;

  const mix = (a, b, u) => a + (b - a) * u;
  function ease(t) {
    const u = Math.max(0, Math.min(1, t));
    return u * u * (3 - 2 * u);
  }

  function bind(selector, description, duration, prepare) {
    const button = document.querySelector(selector);
    const icon = button.querySelector('img');
    function enable() {
      if (icon.naturalWidth) button.disabled = false;
    }
    if (icon.complete) enable();
    else icon.addEventListener('load', enable, { once: true });

    button.addEventListener('click', (event) => {
      if (stage.open) return;
      const draw = prepare(icon, duration);
      const rect = icon.getBoundingClientRect();
      const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
      const controller = new AbortController();
      const { signal } = controller;
      stage.setAttribute('aria-label', description);
      stage.classList.toggle('from-pointer', event.detail > 0);
      stage.showModal();
      const { clientWidth: width, clientHeight: height } = canvas;
      const density = Math.min(window.devicePixelRatio, 2, 2560 / Math.max(width, height));
      canvas.width = Math.round(width * density);
      canvas.height = Math.round(height * density);
      const zoom = Math.min(width / 300, height / 232, 3);
      icon.style.visibility = 'hidden';
      stage.addEventListener('click', stop, { signal });
      stage.addEventListener('cancel', stop, { signal });
      stage.addEventListener(
        'keydown',
        (e) => {
          if (e.key === 'Tab') stop();
        },
        { signal },
      );
      motion.addEventListener('change', stop, { signal });
      document.addEventListener('visibilitychange', stop, { signal });
      const { scrollX, scrollY } = window;
      window.addEventListener(
        'scroll',
        () => {
          if (window.scrollX !== scrollX || window.scrollY !== scrollY) stop();
        },
        { signal },
      );
      for (const type of ['pagehide', 'resize', 'orientationchange']) window.addEventListener(type, stop, { signal });

      let frame;
      let timer;
      const start = performance.now();
      tick(start);

      function tick(now) {
        const t = Math.max(0, (now - start) / 1000);
        if (t >= duration) return stop();
        const reduced = motion.matches;
        const u = reduced ? 1 : ease(Math.min(t, duration - t) / 0.38);
        const x = mix(rect.left + rect.width / 2, width / 2, u);
        const y = mix(rect.top + rect.height / 2, height / 2, u);
        const scale = mix(rect.width / 152, zoom, u) * density;
        stage.style.backgroundColor = 'rgba(255,255,255,' + u + ')';
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.save();
        ctx.setTransform(scale, 0, 0, scale, x * density, y * density);
        ctx.imageSmoothingEnabled = scale < 1;
        draw(t, reduced);
        ctx.restore();
        if (reduced) timer = setTimeout(stop, 1800);
        else frame = requestAnimationFrame(tick);
      }

      function stop() {
        clearTimeout(timer);
        cancelAnimationFrame(frame);
        controller.abort();
        icon.style.removeProperty('visibility');
        stage.close();
        canvas.width = 0;
      }
    });
  }

  // 文字列生成に使うブロック画像を共用する。
  const blocks = new Image();
  blocks.onload = () => bind('#logo', 'Taがブロックに分かれ、Tattに組み直されます', 4.8, prepareLogo);
  blocks.src = './images/blocks.png?v=2023.11.11';

  function paintBlock(context, id, x, y) {
    // aの顔だけは、左右をつないだまま一緒に動かす。
    if (id === '8') context.drawImage(blocks, 225, 0, 25, 19, x + 12, y - 1, 25, 19);
    context.drawImage(blocks, id * 25, 0, 25, 19, x, y, 25, 19);
  }

  function prepareLogo(icon, duration) {
    // 数字はブロックの絵柄、ピリオドは空白。
    const pieces = [];
    const capital = ['10000', '..0..', '..0..', '..0..', '..0..', '..0..', '..0..', '..0..', '..5..'];
    const a = ['.89..', '0..0.', '.000.', '0..0.', '0..0.', '.60.7'];
    const small = ['.1..', '.0..', '0000', '.0..', '.0..', '.0..', '.0..', '.607'];

    // 拡大したときに継ぎ目が残らないよう、完成形は原寸で奥から組み立てる。
    const letters = [capital, a, small, small].map((rows, letter) => {
      const left = [5, 77, 149, 209][letter];
      const shape = document.createElement('canvas');
      shape.width = rows[0].length * 12 + 13;
      shape.height = 152;
      const face = shape.getContext('2d');
      for (let row = rows.length - 1; row >= 0; row--) {
        for (let col = rows[row].length - 1; col >= 0; col--) {
          const id = rows[row][col];
          if (id === '.' || id === '9') continue;
          const x = col * 12;
          const y = 122 - (rows.length - 1 - row) * 13 - col;
          pieces.push({ id, letter, x: left + x, y });
          paintBlock(face, id, x, y);
          if (col + 1 < rows[row].length && rows[row][col + 1] !== '.' && id !== '8') {
            face.drawImage(blocks, 0, 19, 25, 19, x, y, 25, 19);
          }
          if (row + 1 < rows.length && rows[row + 1][col] !== '.') face.drawImage(blocks, 25, 19, 25, 19, x, y, 25, 19);
        }
      }
      return { shape, left };
    });

    const original = pieces.filter(({ letter }) => letter < 2);
    return (t, reduced) => {
      const phase = reduced ? 2.4 : Math.min(t, (duration - t - 0.38) * 1.46 + 0.38);
      const reveal = ease((phase - 0.44) / 0.22);
      if (reveal < 1) ctx.drawImage(icon, -76, -76, 152, 152);
      if (reveal === 0) return;
      ctx.globalAlpha = reveal;

      const joined = ease((phase - 2.08) / 0.2);
      if (joined < 1)
        pieces.forEach(({ id, letter, x, y }, i) => {
          // Taから分かれたブロックを一部複製し、渦を描いて左から順に着地させる。
          const source = original[i % original.length];
          const spread = ease((phase - 0.68 - source.x / 1050) / 0.49);
          if (letter >= 2 && spread === 0) return;
          const settle = ease((phase - 1.21 - x / 680 - (122 - y) / 1200) / 0.5);
          const radius = 13 * Math.sqrt(i + 1);
          const angle = i * 2.4 + phase * 1.45;
          const left = mix(mix(source.x - 66, radius * 1.28 * Math.cos(angle), spread), x - 126, settle);
          const top = mix(mix(source.y - 67, radius * Math.sin(angle), spread), y - 67, settle);
          ctx.save();
          ctx.translate(left, top);
          ctx.rotate(0.5 * Math.sin(angle) * spread * (1 - settle));
          if (letter >= 2) ctx.scale(spread, spread);
          paintBlock(ctx, id, -10, -9);
          ctx.restore();
        });

      if (!joined) return;
      ctx.globalAlpha = joined;
      letters.forEach(({ shape, left }, letter) => {
        const beat = (t - 2.3 - letter * 0.14) / 0.36;
        const hop = beat > 0 && beat < 1 ? 9 * Math.sin(beat * Math.PI) : 0;
        ctx.drawImage(shape, left - 136, -76 - hop);
      });
    };
  }

  bind('.profile-icon', '小さなTattが集まって作者アイコンを描きます', 4.8, preparePortrait);

  function preparePortrait(icon) {
    // 96pxの原画は2px四方で1ドット。中央の1体を起点に、外側へ仲間を増やす。
    const cells = [];
    for (let y = 0; y < 48; y++) {
      for (let x = 0; x < 48; x++) {
        cells.push({ x, y, r: Math.hypot(x - 23, y - 23) });
      }
    }
    return (t, reduced) => {
      const pull = reduced ? 1 : ease((t - 0.5) / 2.15);
      const merge = reduced ? 0 : ease((t - 3.6) / 0.48);
      const size = mix(152, 222, pull);
      const cell = size / (1 + 47 * pull * pull);
      const radius = 1 + pull * pull * 42;
      const origin = mix(23.5, 24, pull);
      if (merge < 1) {
        const color = ease((pull - 0.36) / 0.52);
        const offset = -cell * origin;
        const span = cell * 48;
        ctx.save();
        if (color > 0) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(offset, offset, span, span);
        }
        ctx.imageSmoothingEnabled = cell * ctx.getTransform().a < 96;
        for (const { x, y, r } of cells) {
          if (r >= radius) continue;
          const dot = cell * (1 - 0.16 * pull) * ease((radius - r) / Math.max(1, radius * 0.2));
          const left = (x + 0.5 - origin) * cell - dot / 2;
          const top = (y + 0.5 - origin) * cell - dot / 2;
          ctx.drawImage(icon, left, top, dot, dot);
        }
        // 原画のドットと小さなTattを重ね、白地を抜きながら色を付ける。
        if (color > 0) {
          ctx.imageSmoothingEnabled = false;
          ctx.globalCompositeOperation = 'lighten';
          ctx.globalAlpha = color;
          ctx.drawImage(icon, offset, offset, span, span);
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = color * ease((pull - 0.55) / 0.45) * 0.4;
          ctx.drawImage(icon, offset, offset, span, span);
        }
        ctx.restore();
      }
      if (merge) {
        ctx.globalAlpha = merge;
        const side = mix(222, 152, ease((t - 4.08) / 0.34));
        ctx.drawImage(icon, -side / 2, -side / 2, side, side);
      }
    };
  }
})();
