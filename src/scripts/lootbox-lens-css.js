(() => {
  if (window.UITLootboxLensCSS) return;

  const MAX_SCALE = 0.22;

  window.UITLootboxLensCSS = {
    mount(viewportEl) {
      const computeRadius = () => {
        const h = viewportEl.clientHeight || 320;
        return Math.round(Math.min((h - 14) * 0.5, 153));
      };

      let lensRadius = computeRadius();
      viewportEl.style.setProperty('--cd-lb-lens-glass-size', `${lensRadius * 2}px`);
      viewportEl.style.setProperty('--cd-lb-needle-scale', '1');

      return {
        update(tiles, trackX, viewportWidth, tileStep, tileWidth) {
          const centerX = viewportWidth * 0.5;
          const halfTile = tileWidth * 0.5;

          for (let i = 0; i < tiles.length; i += 1) {
            const tile = tiles[i];
            const tileCenter = trackX + i * tileStep + halfTile;
            const dist = tileCenter - centerX;
            const u = dist / lensRadius;

            if (u <= -1 || u >= 1) {
              if (tile._lensed) {
                tile.style.removeProperty('transform');
                tile.style.removeProperty('z-index');
                tile._lensed = false;
              }
              continue;
            }

            tile._lensed = true;
            const bell = Math.cos(Math.PI * 0.5 * u);
            const curve = bell * bell;
            const scale = 1 + MAX_SCALE * curve;
            const zIndex = Math.round(curve * 20) + 1;

            tile.style.setProperty(
              'transform',
              `scale3d(${scale.toFixed(4)}, ${scale.toFixed(4)}, 1)`,
              'important'
            );
            tile.style.setProperty('z-index', String(zIndex));
          }

          let needleScaleY = 1;
          if (tiles.length > 0 && tileStep > 0) {
            const nearestIdx = Math.max(
              0,
              Math.min(tiles.length - 1, Math.round((centerX - trackX - halfTile) / tileStep))
            );
            const nearestCenter = trackX + nearestIdx * tileStep + halfTile;
            const uCenter = (nearestCenter - centerX) / lensRadius;
            if (uCenter > -1 && uCenter < 1) {
              const bell = Math.cos(Math.PI * 0.5 * uCenter);
              needleScaleY = 1 + MAX_SCALE * bell * bell;
            }
          }
          viewportEl.style.setProperty('--cd-lb-needle-scale', needleScaleY.toFixed(5));
        },
        resize() {
          lensRadius = computeRadius();
          viewportEl.style.setProperty('--cd-lb-lens-glass-size', `${lensRadius * 2}px`);
        },
        destroy(tiles = []) {
          viewportEl.style.removeProperty('--cd-lb-lens-glass-size');
          viewportEl.style.removeProperty('--cd-lb-needle-scale');
          for (let i = 0; i < tiles.length; i += 1) {
            tiles[i].style.removeProperty('transform');
            tiles[i].style.removeProperty('z-index');
            tiles[i]._lensed = false;
          }
        }
      };
    }
  };
})();