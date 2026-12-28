// Komşu binaların yükseklikleri ve elle eklenen binalar; metni `komsu_duzenleyici.dart` `komsuBoylari` yazar, iki görüntüleyici birlikte kullanır.
// "9.4,0,12.5|6.4:x,y,x,y,…": haritadaki binaların yükseklikleri (m, sırayla; 0: bina yok), sonra eklenenlerin yüksekliği ve köşeleri.
export function komsuListesi(binalar, metin) {
  const [boylar, ...ekler] = (metin ?? '').split('|'), h = boylar.split(',').map(Number);
  return [
    ...binalar.flatMap((b, i) => (h[i] > 0 ? [{ dis: b.dis, delikler: b.delikler ?? [], h: h[i] }] : [])),
    ...ekler.map((e) => {
      const [boy, kose] = e.split(':'), n = kose.split(',').map(Number);
      return { dis: Array.from({ length: n.length / 2 }, (_, i) => [n[2 * i], n[2 * i + 1]]), delikler: [], h: Number(boy) };
    }),
  ];
}
