// Dış cephe renderının çevresi: ağaç, çit, araba ve yürüyüş yolu. Ön cephe −y yönündedir. Vaziyet planı okunduysa (arsa) parsel sınırı, yol,
// ağaç ve otopark yerleri oradan gelir; okunmadıysa hepsi örnektir.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { planGeometrisi } from './geometri3d.js';

const ON = 5, YAN = 4; // bahçenin binadan taşması (m)

function rasgele(s) { return () => (s = (s * 16807) % 2147483647) / 2147483647; }

function icinde(halka, x, y) {
  let ic = false;
  halka.forEach((a, i) => { const b = halka[(i + 1) % halka.length]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) ic = !ic; });
  return ic;
}

// Gerçek çevre (OpenStreetMap, motorun arsa.cevre bilgisi): komşu binalar sade kütle, yollar asfalt. Katı yazmayan bina [kat] katlı sayılır.
// boylar: binaların yükseklikleri (m), sırayla virgüllü metin; 0: bina yok
export function komsuParcalari(cevre, z, boylar) {
  const plan = (m, p, z0, z1) => ({ m, geo: planGeometrisi({ dis: p.dis, delikler: p.delikler, z0, z1 }) });
  const h = boylar.split(',').map(Number);
  return [...cevre.binalar.flatMap((b, i) => (h[i] > 0 ? [{ ...plan('komsu', b, z - 0.3, z + h[i]), bina: b }] : [])), ...cevre.yollar.map((y) => plan('asfalt', y, z - 0.05, z + 0.01))];
}

// secim: {arsa, agac, cit, araba, yol}; bina: {halka: [[x, y]] kutu, odalar, zemin, parcalar, arsa: motorun arsa bilgisi}; gezi: kesintisiz gezide kameranın geçtiği [x, y] noktaları
export function cevreParcalari(secim, bina, gezi = null) {
  const parcalar = [], z = bina.zemin, xs = bina.halka.map((p) => p[0]), ys = bina.halka.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const ekle = (m, geo) => parcalar.push({ m, geo });
  const kutu = (m, ax, ay, bx, by, alt, ust) => ekle(m, new THREE.BoxGeometry(bx - ax, ust - alt, by - ay).translate((ax + bx) / 2, z + (alt + ust) / 2, -(ay + by) / 2));
  const uzak = (x, y) => (gezi ? Math.min(...gezi.map((p) => Math.hypot(p[0] - x, p[1] - y))) : Infinity);
  const arsa = secim.arsa ? bina.arsa : null;
  // Parselin [x, y] noktasından (dx, dy) yönünde sınıra uzaklığı
  const sinira = (x, y, dx, dy) => arsa ? Math.min(...arsa.sinir.map((a, i) => {
    const b = arsa.sinir[(i + 1) % arsa.sinir.length], ex = b[0] - a[0], ey = b[1] - a[1], p = dx * ey - dy * ex;
    if (Math.abs(p) < 1e-9) return Infinity;
    const t = ((a[0] - x) * ey - (a[1] - y) * ex) / p, s = ((a[0] - x) * dy - (a[1] - y) * dx) / p;
    return t > 0 && s >= -1e-6 && s <= 1 + 1e-6 ? t : Infinity;
  })) : Infinity;
  // Plandaki yaya girişlerinin x'i (yol kenarında)
  const girisler = () => {
    const a = arsa.sinir[arsa.yol?.kenar], b = arsa.sinir[(arsa.yol?.kenar + 1) % arsa.sinir.length];
    return a ? arsa.girisler.filter((q) => q.tur === 'yaya').map((q) => a[0] + (b[0] - a[0]) * q.t) : [];
  };
  // Kapı yolunun bittiği yer: parselin ön sınırı, arsa yoksa örnek bahçenin önü
  const onu = (x, y) => { const t = sinira(x, y, 0, -1); return Number.isFinite(t) ? y - t : y0 - ON; };
  const yanPay = (x, y, dx, dy, d) => { const t = sinira(x, y, dx, dy); return Number.isFinite(t) ? Math.min(d, Math.max(t - 0.95, 0.7)) : d; };
  const kapilar = secim.yol || secim.cit ? disKapilar(bina) : [], yollar = [];
  for (const k of kapilar) { // kapıdan dışarı, sonra ön bahçe sınırına
    const g = 0.65, dik = k.ny < -0.7;
    if (dik) {
      // Önünde araba duruyorsa yol, arabanın arkasından plandaki en yakın "GİRİŞ"e döner
      const oto = arsa?.arabalar.find((p) => p.y < k.y && Math.abs(p.x - k.x) < 2.6 + g), serit = oto && oto.y + 1.4 + g;
      const giris = oto && serit < k.y - 0.6 ? girisler().filter((u) => !arsa.arabalar.some((p) => Math.abs(p.x - u) < 2.4 + g)).sort((p, q) => Math.abs(p - k.x) - Math.abs(q - k.x))[0] : undefined;
      if (giris === undefined) yollar.push([k.x - g, onu(k.x, k.y), k.x + g, k.y - 0.1]);
      else yollar.push([k.x - g, serit - g, k.x + g, k.y - 0.1], [Math.min(k.x, giris) - g, serit - g, Math.max(k.x, giris) + g, serit + g], [giris - g, onu(giris, serit), giris + g, serit]);
    }
    else if (Math.abs(k.nx) > 0.7) {
      const u = arsa ? k.x + k.nx * yanPay(k.x, k.y, k.nx, 0, 2) : k.nx > 0 ? x1 + 1.5 : x0 - 1.5, v = k.y;
      yollar.push([Math.min(k.x, u - g), v - g, Math.max(k.x, u + g), v + g], [u - g, onu(u, v), u + g, v]);
    } else {
      const sag = k.x > (x0 + x1) / 2, v = arsa ? k.y + yanPay(k.x, k.y, 0, 1, 1.5) : y1 + 1.5, u = sag ? x1 + yanPay(x1, v, 1, 0, 1.5) : x0 - yanPay(x0, v, -1, 0, 1.5);
      yollar.push([k.x - g, k.y + 0.1, k.x + g, v + g], [Math.min(k.x, u - g), v - g, Math.max(k.x, u + g), v + g], [u - g, onu(u, v), u + g, v]);
    }
  }
  if (secim.yol) yollar.forEach(([a, b, c, d], i) => kutu('yol', a, b, c, d, -0.05, 0.03 + i * 0.0015)); // üst üste gelenler titremesin

  if (arsa) arsaKur();
  else if (secim.araba) {
    kutu('yol', x0 - 180, y0 - ON - 1.7, x1 + 180, y0 - ON - 0.2, -0.05, 0.05);
    kutu('asfalt', x0 - 180, y0 - ON - 8, x1 + 180, y0 - ON - 1.7, -0.05, 0.012);
    araba(ekle, x0 + (x1 - x0) * 0.14, y0 - ON - 2.8, z + 0.012);
  }

  if (secim.cit) {
    const kose = arsa?.sinir ?? [[x0 - YAN, y0 - ON], [x1 + YAN, y0 - ON], [x1 + YAN, y1 + ON], [x0 - YAN, y1 + ON]];
    kose.forEach((a, i) => {
      const h = hat(a, kose[(i + 1) % kose.length]), onde = arsa ? arsa.yol?.kenar === i : i === 0;
      // yürüyüş yolunun ve otopark girişinin geçtiği yer açık kalır
      const bos = onde ? [...yollar.filter((y) => Math.abs(h.dik((y[0] + y[2]) / 2, y[1])) < 0.4).map((y) => { const t = h.boyunca((y[0] + y[2]) / 2, y[1]); return [t - 0.7, t + 0.7]; }),
        ...(arsa?.girisler ?? []).filter((g) => g.tur === 'otopark' || !secim.yol).map((g) => { const p = g.tur === 'otopark' ? 1.5 : 0.6; return [g.t * h.boy - p, g.t * h.boy + p]; })].sort((p, q) => p[0] - q[0]) : [];
      let bas = 0;
      for (const [p, q] of [...bos, [h.boy, h.boy]]) { if (Math.min(p, h.boy) - bas > (arsa ? 0.8 : 0.3)) citParcasi(h, bas, Math.min(p, h.boy)); bas = Math.max(bas, q); }
    });
  }
  // a → b hattı: boyunca s, dışına t kadar giden noktalar (dış, saat yönünün tersine dizili sınırda sağdadır)
  function hat(a, b) {
    const boy = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / boy, (b[1] - a[1]) / boy], n = [u[1], -u[0]];
    const nokta = (s, t) => [a[0] + u[0] * s + n[0] * t, a[1] + u[1] * s + n[1] * t];
    return { boy, nokta, boyunca: (x, y) => (x - a[0]) * u[0] + (y - a[1]) * u[1], dik: (x, y) => (x - a[0]) * n[0] + (y - a[1]) * n[1],
      kutu: (m, s0, s1, t0, t1, alt, ust) => ekle(m, planGeometrisi({ dis: [nokta(s0, t1), nokta(s1, t1), nokta(s1, t0), nokta(s0, t0)].reverse(), z0: z + alt, z1: z + ust })) };
  }
  function citParcasi(h, a, b) {
    const adet = Math.max(1, Math.round((b - a) / 2.2)), w = (b - a) / adet;
    const k = (m, p, q, kal, alt, ust) => { if (!gezi || uzak(...h.nokta((p + q) / 2, 0)) >= 1.2) h.kutu(m, p, q, -kal, kal, alt, ust); };
    for (let i = 0; i < adet; i++) {
      k('subasman', a + i * w, a + (i + 1) * w, 0.09, -0.1, 0.4);
      for (let j = 0; j < 5; j++) k('ceviz', a + i * w + 0.03, a + (i + 1) * w - 0.03, 0.012, 0.47 + j * 0.135, 0.575 + j * 0.135);
    }
    for (let i = 0; i <= adet; i++) k('dograma', a + i * w - 0.03, a + i * w + 0.03, 0.03, 0.4, 1.16);
  }
  // Parsel sınırı (çit yoksa alçak bordür), yol kenarında kaldırım ve asfalt, otopark yerleri
  function arsaKur() {
    arsa.sinir.forEach((a, i) => {
      const h = hat(a, arsa.sinir[(i + 1) % arsa.sinir.length]);
      if (arsa.yol?.kenar === i) {
        const [bas, son] = (secim.gercek && arsa.cevre?.yol_ara) || [-180, h.boy + 180]; // gerçek çevrede sokağın kendi boyu
        const w = arsa.yol.genislik, kal = Math.min(1.5, w * 0.18);
        h.kutu('yol', bas, son, 0.02, kal, -0.05, 0.05);
        h.kutu('asfalt', bas, son, kal, w - kal, -0.05, 0.012);
        h.kutu('yol', bas, son, w - kal, w, -0.05, 0.05);
        for (const g of arsa.girisler) if (g.tur === 'otopark') h.kutu('yol', g.t * h.boy - 1.5, g.t * h.boy + 1.5, -0.6, 0.02, -0.05, 0.02);
      } else if (!secim.cit) h.kutu('subasman', 0, h.boy, -0.05, 0.05, -0.1, 0.12);
    });
    for (const p of arsa.arabalar) {
      const r = p.aci * Math.PI / 180, u = [Math.cos(r), Math.sin(r)], h = hat([p.x - u[0] * 2.6, p.y - u[1] * 2.6], [p.x + u[0] * 2.6, p.y + u[1] * 2.6]);
      h.kutu('yol', 0, h.boy, -1.3, 1.3, -0.05, 0.018);
      if (secim.araba && uzak(p.x, p.y) > 2.8) araba((m, geo) => ekle(m, geo.rotateY(r).translate(p.x, 0, -p.y)), 0, 0, z + 0.018);
    }
  }

  if (secim.agac && arsa?.agaclar.length) {
    arsa.agaclar.forEach((a, i) => { if (uzak(a.x, a.y) > 1.8) agac(ekle, a.x, a.y, z, 3.6 + 0.8 * rasgele(91 + i * 37)(), 17 + i * 31); });
  } else if (secim.agac) {
    // Köşelere ve arkaya: ön cephe açık kalır
    const yerler = [[x0 - 2.6, y0 - 2.6, 4.6], [x1 + 2.7, y0 - 3, 5.2], [x0 - 2.4, y1 + 3, 6.4], [x0 + (x1 - x0) * 0.42, y1 + 3.6, 5.8], [x1 + 2.2, y1 + 2.8, 6.8]];
    yerler.forEach(([x, y, boy], i) => { if (uzak(x, y) > 2.4 && !yolda(x, y, 0.4)) agac(ekle, x, y, z, boy, 17 + i * 31); });
    const q = rasgele(77);
    for (let x = x0 + 0.6; x < x1 - 0.4; x += 1.7) { // ön bahçe çiti boyunca çalılar
      const r = 0.34 + 0.12 * q(), y = y0 - ON + 0.75;
      if (uzak(x, y) > 1.2 && !yolda(x, y, r + 0.1)) cali(ekle, x, y, z, r, Math.floor(1 + 1e4 * q()));
    }
  }
  function yolda(x, y, pay) { return yollar.some((k) => x > k[0] - pay && x < k[2] + pay && y > k[1] - pay && y < k[3] + pay); }
  return parcalar;
}

// Zemin kattan dışarı açılan kapılar: bir yanı oda, öbür yanında binanın dışına kadar duvar yok. Dönen: kapının ortası ve dışarı yönü
function disKapilar({ halka, odalar, zemin, parcalar }) {
  const ilk = Math.min(...odalar.map((o) => o.zemin)), xs = halka.map((p) => p[0]), ys = halka.map((p) => p[1]);
  const duvar = parcalar.filter((p) => p.m === 'duvar' && p.dis && p.z0 < ilk + 1 && p.z1 > ilk + 1), sonuc = [];
  for (const p of parcalar) {
    if (p.m !== 'kapi' || !p.dis || p.dis.length !== 4 || p.z0 > ilk + 0.3 || p.z0 < zemin - 0.1 || p.z1 < ilk + 1.7) continue;
    const [a, b, c] = p.dis, u = Math.hypot(b[0] - a[0], b[1] - a[1]), v = Math.hypot(c[0] - b[0], c[1] - b[1]), [boy, kal] = u > v ? [u, v] : [v, u];
    if (boy < 0.6 || kal > 0.06) continue;
    const yon = u > v ? [(b[0] - a[0]) / u, (b[1] - a[1]) / u] : [(c[0] - b[0]) / v, (c[1] - b[1]) / v];
    const x = p.dis.reduce((t, n) => t + n[0], 0) / 4, y = p.dis.reduce((t, n) => t + n[1], 0) / 4;
    for (const s of [1, -1]) {
      const nx = -yon[1] * s, ny = yon[0] * s;
      let acik = true;
      for (let t = 0.3; acik && t < 40; t += 0.1) {
        const X = x + nx * t, Y = y + ny * t;
        if (X < Math.min(...xs) - 0.1 || X > Math.max(...xs) + 0.1 || Y < Math.min(...ys) - 0.1 || Y > Math.max(...ys) + 0.1) break;
        if (odalar.some((o) => o.zemin < ilk + 1 && icinde(o.halkalar[0], X, Y)) || duvar.some((d) => icinde(d.dis, X, Y) && !(d.delikler ?? []).some((h) => icinde(h, X, Y)))) acik = false;
      }
      if (acik && !sonuc.some((k) => Math.hypot(k.x - x, k.y - y) < 0.5)) sonuc.push({ x, y, nx, ny });
    }
  }
  return sonuc;
}

function agac(ekle, x, y, z, boy, tohum) {
  const q = rasgele(tohum), govde = boy * 0.3, tac = boy * 0.34;
  const dal = (a, b, r) => ekle('ceviz', new THREE.TubeGeometry(new THREE.CatmullRomCurve3([a, a.clone().lerp(b, 0.5).add(new THREE.Vector3((q() - 0.5) * 0.15, 0, (q() - 0.5) * 0.15)), b]), 4, r, 6).translate(x, z, -y));
  const tepe = new THREE.Vector3((q() - 0.5) * 0.2, govde, (q() - 0.5) * 0.2);
  dal(new THREE.Vector3(0, -0.1, 0), tepe, 0.015 * boy);
  // Tacı örten yaprak öbekleri: dal uçlarının çevresinde
  const uclar = Array.from({ length: 11 }, (_, i) => {
    const a = i * 2.4, u = Math.sqrt((i + 0.5) / 11), v = new THREE.Vector3(Math.cos(a) * u * tac, govde + boy * (0.1 + 0.46 * (1 - u * 0.75) * (0.55 + 0.45 * q())), Math.sin(a) * u * tac);
    dal(tepe, v, 0.005 * boy);
    return v;
  });
  yapraklar(ekle, uclar.map((v) => [x + v.x, z + v.y, -y + v.z, boy * (0.15 + 0.045 * q())]), 260, 0.09 + boy * 0.007, q);
}

function cali(ekle, x, y, z, r, tohum) { yapraklar(ekle, [[x, z + r * 0.8, -y, r]], 260, 0.05, rasgele(tohum)); }

// Öbek başına [adet] yaprak: küre kabuğuna dağılmış, ortasından hafif kıvrık iki üçgen. Köşe normali öbeğin dışına bakar: ışık yaprak yaprak kırılmaz
function yapraklar(ekle, obekler, adet, boy, q) {
  const n = obekler.length * adet, konum = new Float32Array(n * 18), normal = new Float32Array(n * 18);
  const d = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), o = new THREE.Vector3(), t = new THREE.Vector3();
  let i = 0;
  for (const [ox, oy, oz, r] of obekler) for (let k = 0; k < adet; k++) {
    const u = 2 * q() - 1, f = 2 * Math.PI * q(), s = Math.sqrt(1 - u * u);
    d.set(s * Math.cos(f), u, s * Math.sin(f));
    o.copy(d).multiplyScalar(r * (0.55 + 0.5 * q())); o.y *= 0.82; o.add(t.set(ox, oy, oz));
    a.set(q() - 0.5, q() - 0.5, q() - 0.5).cross(d).normalize();
    b.crossVectors(a, d).addScaledVector(d, 0.9 * (q() - 0.5)).normalize();
    const L = boy * (0.75 + 0.6 * q()), W = L * 0.55;
    const kose = [[-L, 0], [0, -W], [L, 0], [-L, 0], [L, 0], [0, W]];
    for (const [p, w] of kose) {
      t.copy(o).addScaledVector(a, p).addScaledVector(b, w).addScaledVector(d, -Math.abs(p) * 0.25);
      t.toArray(konum, i); d.toArray(normal, i); i += 3;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(konum, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  ekle('yaprak', geo);
}

// Yol kenarında duran binek araba; boyu x yönünde, z tekerleğin bastığı kot
function araba(ekle, x, y, z) {
  const yan = (noktalar, en, m, pah, alt = 0) => { // yandan görünüş, enine uzatılır
    const s = new THREE.Shape();
    s.moveTo(...noktalar[0]);
    for (const p of noktalar.slice(1)) p.length === 2 ? s.lineTo(...p) : p.length === 4 ? s.quadraticCurveTo(...p) : s.absarc(p[0], p[1], p[2], p[3], p[4], true);
    const g = new THREE.ExtrudeGeometry(s, { depth: en - 2 * pah, bevelEnabled: pah > 0, bevelSize: pah, bevelThickness: pah, bevelSegments: 4, curveSegments: 14 });
    ekle(m, g.translate(x, z + alt, -y - en / 2 + pah));
  };
  const T = 0.33, on = -1.36, arka = 1.32, r = 0.375;
  // Gövde: burun solda; tekerlek yuvaları oyuk
  yan([[-2.12, 0.24], [on - r, 0.24], [on, T, r, Math.PI + 0.24, -0.24], [arka - r, 0.24], [arka, T, r, Math.PI + 0.24, -0.24], [2.14, 0.26], [2.24, 0.4, 2.2, 0.66], [2.18, 0.93, 1.95, 0.95],
    [0, 0.98, -0.85, 0.93], [-1.75, 0.86, -2.08, 0.68], [-2.24, 0.45, -2.12, 0.24]], 1.8, 'araba', 0.05);
  yan([[-0.98, 0.9], [-0.55, 1.28, -0.28, 1.36], [0.3, 1.46, 0.85, 1.38], [1.4, 1.26, 1.82, 0.92]], 1.44, 'cam_siyah', 0.07);
  yan([[-0.3, 1.365], [0.3, 1.47, 0.86, 1.39], [0.84, 1.42], [0.3, 1.5, -0.28, 1.39]], 1.3, 'araba', 0.02);
  for (const s of [-1, 1]) {
    const w = y + s * 0.79;
    for (const t of [on, arka]) {
      ekle('koyu', new THREE.CylinderGeometry(T, T, 0.21, 32).rotateX(Math.PI / 2).translate(x + t, z + T, -w));
      ekle('celik', new THREE.CylinderGeometry(0.215, 0.215, 0.215, 28).rotateX(Math.PI / 2).translate(x + t, z + T, -w));
      for (let i = 0; i < 5; i++) ekle('koyu', new THREE.BoxGeometry(0.035, 0.15, 0.222).translate(0, 0.115, 0).rotateZ(i * 1.2566).translate(x + t, z + T, -w));
    }
    const yuvar = (m, en, boy, der, a, b, c) => ekle(m, new RoundedBoxGeometry(en, boy, der, 2, Math.min(en, boy, der) * 0.4).translate(x + a, z + b, -y + c));
    yuvar('opal', 0.16, 0.09, 0.36, -2.1, 0.66, s * 0.62);
    yuvar('celik', 0.08, 0.1, 0.34, 2.19, 0.74, s * 0.64);
    yuvar('araba', 0.14, 0.11, 0.18, -0.66, 0.98, s * 0.94);
    yuvar('krom', 0.16, 0.02, 0.02, 0.28, 0.8, s * 0.905);
    // yan camların direği
    ekle('araba', planGeometrisi({ dis: [[x + 0.36, y + s * 0.66], [x + 0.43, y + s * 0.66], [x + 0.43, y + s * 0.725], [x + 0.36, y + s * 0.725]], z0: z + 0.9, z1: z + 1.4 }));
  }
  ekle('koyu', new THREE.BoxGeometry(0.04, 0.14, 1.0).translate(x - 2.185, z + 0.4, -y));
}
