// Render çıktılarının dosyaya çevrilmesi: indirme, ZIP (sıkıştırmasız; PNG zaten sıkışıktır) ve MP4.

export function indir(blob, ad) {
  const adres = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = adres; a.download = ad;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(adres), 60e3);
}

let tablo;
function crc32(b) {
  tablo ??= Uint32Array.from({ length: 256 }, (_, i) => { for (let k = 0; k < 8; k++) i = i & 1 ? 0xedb88320 ^ (i >>> 1) : i >>> 1; return i; });
  let c = ~0;
  for (let i = 0; i < b.length; i++) c = tablo[(c ^ b[i]) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}

// dosyalar: [{ad, blob}]
export async function zipYap(dosyalar) {
  const t = new Date(), saat = (t.getHours() << 11) | (t.getMinutes() << 5) | (t.getSeconds() >> 1);
  const gun = ((t.getFullYear() - 1980) << 9) | ((t.getMonth() + 1) << 5) | t.getDate();
  const govde = [], dizin = [];
  let yer = 0, dizinBoyu = 0;
  for (const { ad, blob } of dosyalar) {
    const isim = new TextEncoder().encode(ad), crc = crc32(new Uint8Array(await blob.arrayBuffer()));
    const ortak = (v, k) => { // iki başlıkta da aynı olan alanlar; 0x800: ad UTF-8
      v.setUint16(k, 20, true); v.setUint16(k + 2, 0x800, true); v.setUint16(k + 6, saat, true); v.setUint16(k + 8, gun, true);
      v.setUint32(k + 10, crc, true); v.setUint32(k + 14, blob.size, true); v.setUint32(k + 18, blob.size, true); v.setUint16(k + 22, isim.length, true);
    };
    const bas = new DataView(new ArrayBuffer(30)), son = new DataView(new ArrayBuffer(46));
    bas.setUint32(0, 0x04034b50, true); ortak(bas, 4);
    son.setUint32(0, 0x02014b50, true); son.setUint16(4, 20, true); ortak(son, 6); son.setUint32(42, yer, true);
    govde.push(bas, isim, blob); dizin.push(son, isim);
    yer += 30 + isim.length + blob.size; dizinBoyu += 46 + isim.length;
  }
  const kapanis = new DataView(new ArrayBuffer(22));
  kapanis.setUint32(0, 0x06054b50, true);
  kapanis.setUint16(8, dosyalar.length, true); kapanis.setUint16(10, dosyalar.length, true);
  kapanis.setUint32(12, dizinBoyu, true); kapanis.setUint32(16, yer, true);
  return new Blob([...govde, ...dizin, kapanis], { type: 'application/zip' });
}

// Fotoğraf uygulamaları resmi 360° tanısın diye JPEG'e küre bilgisi (XMP) eklenir
async function kureBilgisi(blob) {
  const { width: w, height: h } = await createImageBitmap(blob);
  const x = `http://ns.adobe.com/xap/1.0/\0<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:GPano="http://ns.google.com/photos/1.0/panorama/" `
    + `GPano:ProjectionType="equirectangular" GPano:UsePanoramaViewer="True" GPano:FullPanoWidthPixels="${w}" GPano:FullPanoHeightPixels="${h}" GPano:CroppedAreaImageWidthPixels="${w}" GPano:CroppedAreaImageHeightPixels="${h}" `
    + 'GPano:CroppedAreaLeftPixels="0" GPano:CroppedAreaTopPixels="0"/></rdf:RDF></x:xmpmeta>';
  const m = new TextEncoder().encode(x), n = m.length + 2;
  return new Blob([blob.slice(0, 2), new Uint8Array([0xff, 0xe1, n >> 8, n & 255]), m, blob.slice(2)], { type: 'image/jpeg' });
}

const adresi = (blob) => new Promise((tamam, hata) => { const o = new FileReader(); o.onload = () => tamam(o.result); o.onerror = () => hata(o.error); o.readAsDataURL(blob); });

// 360° gezinti: resimleri de içinde taşıyan tek HTML sayfası; internet ve program istemez, telefonda parmakla çevrilir. yerler: [{ad, blob}]
export async function gezintiSayfasi(yerler, kaynak = '') {
  const resimler = [];
  for (const { ad, blob } of yerler) resimler.push({ ad, resim: await adresi(await kureBilgisi(blob)) });
  return new Blob([SAYFA.replace('/*YERLER*/', () => JSON.stringify(resimler).replaceAll('<', '\\u003c')).replace('/*KAYNAK*/', kaynak)], { type: 'text/html' });
}

const SAYFA = `<!DOCTYPE html>
<html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no"><title>360° gezinti</title>
<style>
html,body{margin:0;height:100%;background:#111;overflow:hidden;font:15px "Segoe UI",Roboto,Arial,sans-serif;color:#fff}
canvas{position:fixed;inset:0;width:100%;height:100%;touch-action:none;cursor:grab}
nav{position:fixed;left:0;right:0;bottom:0;display:flex;gap:8px;overflow-x:auto;padding:12px 12px calc(12px + env(safe-area-inset-bottom));background:linear-gradient(transparent,#000a)}
button,a{flex:none;border:1px solid #fff6;border-radius:18px;background:#0008;color:#fff;padding:8px 14px;font:inherit;text-decoration:none;cursor:pointer}
button[aria-pressed=true]{background:#fff;color:#111}
#ust{position:fixed;top:12px;left:12px;right:12px;display:flex;justify-content:space-between;align-items:center;pointer-events:none;text-shadow:0 1px 4px #000}
#ust a{pointer-events:auto}
</style></head><body><canvas></canvas><small style="position:fixed;right:12px;bottom:64px;opacity:.8;text-shadow:0 1px 3px #000;pointer-events:none">/*KAYNAK*/</small><div id="ust"><b></b><a download>Resmi indir</a></div><nav></nav>
<script>
const YERLER = /*YERLER*/;
const t = document.querySelector('canvas'), gl = t.getContext('webgl'), nav = document.querySelector('nav'), ad = document.querySelector('b'), indir = document.querySelector('a');
const golge = (tur, kod) => { const g = gl.createShader(tur); gl.shaderSource(g, kod); gl.compileShader(g); return g; };
const p = gl.createProgram();
gl.attachShader(p, golge(gl.VERTEX_SHADER, 'attribute vec2 a;varying vec2 v;void main(){v=a;gl_Position=vec4(a,0.,1.);}'));
gl.attachShader(p, golge(gl.FRAGMENT_SHADER, 'precision highp float;varying vec2 v;uniform sampler2D r;uniform vec2 yon,tan_;void main(){vec3 d=normalize(vec3(v*tan_,-1.));float c=cos(yon.y),s=sin(yon.y);d=vec3(d.x,d.y*c-d.z*s,d.y*s+d.z*c);gl_FragColor=texture2D(r,vec2(fract((atan(d.x,-d.z)+yon.x)/6.2831853+.5),asin(clamp(d.y,-1.,1.))/3.14159265+.5));}'));
gl.linkProgram(p); gl.useProgram(p);
gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
gl.enableVertexAttribArray(0); gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p); gl.useProgram(p); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
const U = (n) => gl.getUniformLocation(p, n), uYon = U('yon'), uTan = U('tan_');
gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
for (const [k, d] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, d);
let yaw = 0, egim = -0.08, aci = 1.35, hazir = false, dokundu = false, son = 0, secim = 0;
function ac(i) {
  const o = new Image(), bu = ++secim;
  o.onload = () => {
    if (bu !== secim) return;
    let k = o; const enCok = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    if (o.width > enCok) { k = document.createElement('canvas'); k.width = enCok; k.height = enCok / 2; k.getContext('2d').drawImage(o, 0, 0, k.width, k.height); }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, k);
    yaw = 0; egim = -0.08; hazir = true;
  };
  o.src = YERLER[i].resim; ad.textContent = YERLER[i].ad; indir.href = YERLER[i].resim; indir.download = YERLER[i].ad.replace(/[^\\p{L}\\p{N} ]+/gu, '-') + ' 360.jpg';
  [...nav.children].forEach((b, j) => b.setAttribute('aria-pressed', i === j));
}
if (YERLER.length > 1) YERLER.forEach((y, i) => { const b = document.createElement('button'); b.textContent = y.ad; b.onclick = () => ac(i); nav.append(b); });
ac(0);
const parmak = new Map();
t.onpointerdown = (e) => { dokundu = true; parmak.set(e.pointerId, [e.clientX, e.clientY]); t.setPointerCapture(e.pointerId); };
t.onpointermove = (e) => {
  const o = parmak.get(e.pointerId); if (!o) return;
  const k = aci / Math.max(innerWidth, innerHeight), once = [...parmak.values()];
  if (parmak.size === 1) { yaw -= (e.clientX - o[0]) * k; egim = Math.max(-1.5, Math.min(1.5, egim + (e.clientY - o[1]) * k)); }
  const uz = (l) => Math.hypot(l[0][0] - l[1][0], l[0][1] - l[1][1]), eski = parmak.size === 2 && uz(once);
  parmak.set(e.pointerId, [e.clientX, e.clientY]);
  if (eski) yakin(eski / uz([...parmak.values()]));
};
t.onpointerup = t.onpointercancel = (e) => parmak.delete(e.pointerId);
const yakin = (k) => { aci = Math.max(0.5, Math.min(1.9, aci * k)); };
t.onwheel = (e) => { e.preventDefault(); dokundu = true; yakin(e.deltaY > 0 ? 1.08 : 1 / 1.08); };
(function ciz(z) {
  requestAnimationFrame(ciz);
  const w = Math.round(innerWidth * devicePixelRatio), h = Math.round(innerHeight * devicePixelRatio);
  if (t.width !== w || t.height !== h) { t.width = w; t.height = h; gl.viewport(0, 0, w, h); }
  if (!dokundu && hazir) yaw += Math.min(50, z - son) * 0.00006; // dokunulana dek yavaşça döner
  son = z;
  if (!hazir) return;
  const u = Math.tan(aci / 2), b = Math.max(w, h);
  gl.uniform2f(uYon, yaw, egim); gl.uniform2f(uTan, u * w / b, u * h / b);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
})(0);
</script></body></html>`;

const MUXER = 'https://cdn.jsdelivr.net/npm/mp4-muxer@5.1.3/build/mp4-muxer.min.mjs';

// Kareleri tarayıcının kendi video kodlayıcısıyla MP4'e yazar. hata: kodlayıcı durursa çağrılır.
export async function videoYazici(w, h, hiz, hata) {
  if (!('VideoEncoder' in window)) throw new Error('Bu tarayıcı video üretemiyor. Güncel Chrome ya da Edge kullanın.');
  const ortak = { width: w, height: h, framerate: hiz, bitrate: Math.round(w * h * hiz * 0.36), latencyMode: 'quality' };
  let ayar, tur;
  for (const [codec, ad] of [['avc1.640028', 'avc'], ['avc1.4d0028', 'avc'], ['avc1.42e028', 'avc'], ['vp09.00.40.08', 'vp9']]) {
    const a = { ...ortak, codec };
    if ((await VideoEncoder.isConfigSupported(a).catch(() => null))?.supported) { ayar = a; tur = ad; break; }
  }
  if (!ayar) throw new Error('Tarayıcıda bu boyutta video kodlayıcı yok. Daha küçük boyut deneyin.');
  const { Muxer, ArrayBufferTarget } = await import(MUXER);
  const kap = new Muxer({ target: new ArrayBufferTarget(), video: { codec: tur, width: w, height: h, frameRate: hiz }, fastStart: 'in-memory' });
  const kod = new VideoEncoder({ output: (p, m) => kap.addVideoChunk(p, m), error: hata });
  kod.configure(ayar);
  let no = 0;
  return {
    dolu: () => kod.encodeQueueSize > 6,
    ekle(tuval) {
      const kare = new VideoFrame(tuval, { timestamp: Math.round(no * 1e6 / hiz), duration: Math.round(1e6 / hiz) });
      kod.encode(kare, { keyFrame: no++ % (2 * hiz) === 0 });
      kare.close();
    },
    async bitir() {
      await kod.flush(); kod.close(); kap.finalize();
      return new Blob([kap.target.buffer], { type: 'video/mp4' });
    },
    kapat() { if (kod.state !== 'closed') kod.close(); },
  };
}
