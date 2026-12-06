(() => {
  if (window.UITLootboxLensShader) return;

  const SVG_ID = 'uit-lootbox-lens-svg';
  const FILTER_ID = 'uit-lootbox-radial-lens';
  let cachedDataUrl = null;

  const buildRadialMapDataUrl = (size = 512) => {
    if (cachedDataUrl) return cachedDataUrl;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const half = size / 2;
    const aaBand = 2.0 / half;

    for (let y = 0; y < size; y += 1) {
      const ny = (y - half + 0.5) / half;
      for (let x = 0; x < size; x += 1) {
        const nx = (x - half + 0.5) / half;
        const r2 = nx * nx + ny * ny;
        const idx = (y * size + x) * 4;

        if (r2 >= 1) {
          data[idx] = 128;
          data[idx + 1] = 128;
          data[idx + 2] = 128;
          data[idx + 3] = 0;
        } else {
          const r = Math.sqrt(r2);
          const edgeAlpha = r > 1 - aaBand ? Math.max(0, (1 - r) / aaBand) : 1;

          data[idx] = Math.round(127.5 - nx * 127.5);
          data[idx + 1] = Math.round(127.5 - ny * 127.5);
          data[idx + 2] = 128;
          data[idx + 3] = Math.round(edgeAlpha * 255);
        }
      }
    }

    ctx.putImageData(img, 0, 0);
    cachedDataUrl = canvas.toDataURL('image/png');
    return cachedDataUrl;
  };

  const ensureSvgFilter = () => {
    let svg = document.getElementById(SVG_ID);
    if (!svg) {
      const ns = 'http://www.w3.org/2000/svg';
      svg = document.createElementNS(ns, 'svg');
      svg.id = SVG_ID;
      svg.setAttribute('aria-hidden', 'true');
      svg.style.cssText = 'position:fixed;width:0;height:0;pointer-events:none;';

      const defs = document.createElementNS(ns, 'defs');
      const filter = document.createElementNS(ns, 'filter');
      filter.id = FILTER_ID;
      filter.setAttribute('color-interpolation-filters', 'sRGB');
      filter.setAttribute('filterUnits', 'userSpaceOnUse');
      filter.setAttribute('primitiveUnits', 'userSpaceOnUse');

      const feImage = document.createElementNS(ns, 'feImage');
      feImage.setAttribute('result', 'lensMap');
      feImage.setAttribute('preserveAspectRatio', 'none');
      feImage.setAttribute('href', buildRadialMapDataUrl(512));

      const feDisp = document.createElementNS(ns, 'feDisplacementMap');
      feDisp.setAttribute('in', 'SourceGraphic');
      feDisp.setAttribute('in2', 'lensMap');
      feDisp.setAttribute('xChannelSelector', 'R');
      feDisp.setAttribute('yChannelSelector', 'G');
      feDisp.setAttribute('scale', '92');
      feDisp.setAttribute('result', 'displaced');

      const feClipInside = document.createElementNS(ns, 'feComposite');
      feClipInside.setAttribute('in', 'displaced');
      feClipInside.setAttribute('in2', 'lensMap');
      feClipInside.setAttribute('operator', 'in');
      feClipInside.setAttribute('result', 'lensCircle');

      const feCutOutside = document.createElementNS(ns, 'feComposite');
      feCutOutside.setAttribute('in', 'SourceGraphic');
      feCutOutside.setAttribute('in2', 'lensMap');
      feCutOutside.setAttribute('operator', 'out');
      feCutOutside.setAttribute('result', 'outsideLens');

      const feMerge = document.createElementNS(ns, 'feMerge');
      const nodeOutside = document.createElementNS(ns, 'feMergeNode');
      nodeOutside.setAttribute('in', 'outsideLens');
      const nodeLens = document.createElementNS(ns, 'feMergeNode');
      nodeLens.setAttribute('in', 'lensCircle');
      feMerge.appendChild(nodeOutside);
      feMerge.appendChild(nodeLens);

      filter.appendChild(feImage);
      filter.appendChild(feDisp);
      filter.appendChild(feClipInside);
      filter.appendChild(feCutOutside);
      filter.appendChild(feMerge);
      defs.appendChild(filter);
      svg.appendChild(defs);
      (document.body || document.documentElement).appendChild(svg);
    }
    return { svg, filterId: FILTER_ID };
  };

  window.UITLootboxLensShader = {
    mount(viewportEl, stageEl) {
      const { svg, filterId } = ensureSvgFilter();
      const filter = svg.querySelector(`#${filterId}`);
      const feImage = filter.querySelector('feImage');
      const feDisp = filter.querySelector('feDisplacementMap');

      const syncBounds = () => {
        const w = viewportEl.clientWidth || 860;
        const h = viewportEl.clientHeight || 320;
        let diameter = Math.round(Math.min(h - 14, 306));
        if (diameter % 2 !== 0) diameter -= 1;

        const x = Math.round((w - diameter) / 2);
        const y = Math.round((h - diameter) / 2);
        const strength = Math.round(diameter * 0.30);

        // Exact optical magnification of feDisplacementMap: diameter / (diameter - scale)
        const magnification = diameter / Math.max(1, diameter - strength);
        viewportEl.style.setProperty('--cd-lb-needle-scale', magnification.toFixed(5));

        filter.setAttribute('x', '0');
        filter.setAttribute('y', '0');
        filter.setAttribute('width', String(w));
        filter.setAttribute('height', String(h));

        feImage.setAttribute('x', String(x));
        feImage.setAttribute('y', String(y));
        feImage.setAttribute('width', String(diameter));
        feImage.setAttribute('height', String(diameter));

        feDisp.setAttribute('scale', String(strength));
      };

      syncBounds();
      stageEl.style.filter = `url(#${filterId})`;

      return {
        update() {},
        resize: syncBounds,
        destroy() {
          stageEl.style.filter = '';
          viewportEl.style.removeProperty('--cd-lb-needle-scale');
        }
      };
    }
  };
})();