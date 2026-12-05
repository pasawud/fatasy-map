function pngBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG encoding failed')), 'image/png');
  });
}

function drawPinLabel(ctx, name, x, y, font, dark) {
  ctx.font = font;
  ctx.strokeStyle = dark ? '#172136' : '#fff3d2';
  ctx.fillStyle = dark ? '#fff4d5' : '#32291b';
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.strokeText(name, x, y);
  ctx.fillText(name, x, y);
}

function drawSymbol(ctx, symbol, x, y, layer = false, emphasized = false) {
  ctx.beginPath();
  ctx.arc(x, y, layer ? 9 : 7, 0, Math.PI * 2);
  ctx.fillStyle = emphasized ? '#984532' : layer ? '#32605f' : '#fbf2d8';
  ctx.fill();
  ctx.strokeStyle = layer ? '#fff3d2' : '#795c36';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.font = '13px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = layer ? '#fff8df' : '#392c1b';
  ctx.fillText(symbol, x, y + .5);
  ctx.textAlign = 'start';
  ctx.textBaseline = 'alphabetic';
}

async function renderImage({ map, width, height, toLatLng, asset, world, showPins, pins, layers, route }) {
  const size = world ? { x: width, y: height } : map.getSize();
  const point = world
    ? latLng => ({ x: latLng.lng, y: height - latLng.lat })
    : latLng => map.latLngToContainerPoint(latLng);
  const topLeft = point(toLatLng(0, 0));
  const bottomRight = point(toLatLng(width, height));
  // Freeze positions before image and font decoding so one capture has one viewport.
  const points = pins.map(pin => ({ ...pin, point: point(pin.position) }));
  const badges = layers.map(layer => ({ ...layer, point: point(layer.position) }));
  const routePoints = route.map(point);
  const density = world ? 1 : Math.min(2, 2800 / Math.max(size.x, size.y));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(size.x * density);
  canvas.height = Math.round(size.y * density);
  const ctx = canvas.getContext('2d');
  ctx.scale(density, density);
  const image = new Image();
  image.src = asset.url;
  await Promise.all([image.decode(), document.fonts.ready]);
  ctx.fillStyle = asset.background;
  ctx.fillRect(0, 0, size.x, size.y);
  ctx.filter = asset.filter;
  ctx.drawImage(image, topLeft.x, topLeft.y, bottomRight.x - topLeft.x, bottomRight.y - topLeft.y);
  ctx.filter = 'none';

  if (routePoints.length > 1) {
    ctx.beginPath();
    ctx.moveTo(routePoints[0].x, routePoints[0].y);
    for (const { x, y } of routePoints.slice(1)) ctx.lineTo(x, y);
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#a76b32';
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (showPins) {
    for (const pin of points) {
      const { x, y } = pin.point;
      if (pin.region) {
        ctx.textAlign = 'center';
        drawPinLabel(ctx, pin.name.replace(/^ทวีป/, ''), x, y, '700 16px "Noto Serif Thai", serif', asset.dark);
        ctx.textAlign = 'start';
      } else {
        drawSymbol(ctx, pin.symbol, x, y);
        drawPinLabel(ctx, pin.name, x + 11, y + 4, '600 12px "IBM Plex Sans Thai", sans-serif', asset.dark);
      }
    }
    for (const layer of badges) {
      drawSymbol(ctx, layer.symbol, layer.point.x + 9, layer.point.y - 20, true, layer.emphasized);
    }
  }
  return pngBlob(canvas);
}

export function initMapImage(readMap) {
  const dialog = document.getElementById('map-image-dialog');
  const area = document.getElementById('map-image-area');
  const pins = document.getElementById('map-image-pins');
  const generate = document.getElementById('btn-generate-image');
  const status = document.getElementById('map-image-status');
  const preview = document.getElementById('map-image-preview');
  const download = document.getElementById('map-image-download');
  let imageUrl = '';
  let revision = 0;

  function clearPreview() {
    revision++;
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    imageUrl = '';
    preview.removeAttribute('src');
    download.removeAttribute('href');
    preview.classList.add('hidden');
    download.classList.add('hidden');
    status.textContent = '';
    generate.disabled = false;
  }

  document.getElementById('btn-map-image').addEventListener('click', () => dialog.showModal());
  dialog.addEventListener('close', clearPreview);
  area.addEventListener('change', clearPreview);
  pins.addEventListener('change', clearPreview);

  generate.addEventListener('click', async () => {
    clearPreview();
    const request = revision;
    generate.disabled = true;
    status.textContent = 'กำลังสร้างภาพ…';
    try {
      const world = area.value === 'world';
      const blob = await renderImage({ ...readMap(world), world, showPins: pins.checked });
      if (revision !== request || !dialog.open) return;
      imageUrl = URL.createObjectURL(blob);
      preview.src = imageUrl;
      await preview.decode();
      if (revision !== request || !dialog.open) return;
      download.href = imageUrl;
      download.download = world ? 'world-atlas.png' : 'atlas-current-view.png';
      preview.classList.remove('hidden');
      download.classList.remove('hidden');
      status.textContent = `${preview.naturalWidth} × ${preview.naturalHeight} พิกเซล`;
    } catch (error) {
      if (revision === request) {
        status.textContent = 'สร้างภาพไม่สำเร็จ ลองกดสร้างอีกครั้ง';
        console.error(error);
      }
    } finally {
      if (revision === request) generate.disabled = false;
    }
  });
}
