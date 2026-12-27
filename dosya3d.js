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
