// Plandan tanınan eşyaların (motor: mobilya.py) 3B biçimi; oda renderı kullanır.
// Her eşya kendi ekseninde kurulur: x = en boyunca, y = yukarı, z = önü; sonra yerine döndürülür. Ölçüler metre.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { planGeometrisi } from './geometri3d.js';

class Kurucu {
  constructor() { this.parcalar = []; this.isiklar = []; this.donusum = new THREE.Matrix4(); }

  yer(e) {
    // plan yönü (cos a, sin a) dünyada (cos a, 0, -sin a): +z oraya döner
    this.donusum.makeRotationY(Math.atan2(Math.cos(e.aci), -Math.sin(e.aci))).setPosition(e.x, e.z, -e.y);
  }

  ekle(m, geo, x = 0, y = 0, z = 0, egim = 0) {
    if (egim) geo.rotateX(egim);
    geo.translate(x, y, z);
    this.parcalar.push({ m, geo: geo.applyMatrix4(this.donusum) });
  }

  // y: alt kotu; r > 0: yuvarlatılmış kenar
  kutu(m, en, boy, der, x, y, z, r = 0, egim = 0) {
    const g = r ? new RoundedBoxGeometry(en, boy, der, r > 0.02 ? 3 : 1, Math.min(r, en / 2.01, boy / 2.01, der / 2.01)) : new THREE.BoxGeometry(en, boy, der);
    this.ekle(m, g, x, y + boy / 2, z, egim);
  }

  silindir(m, r, boy, x, y, z, ust = r, parca = 24) { this.ekle(m, new THREE.CylinderGeometry(ust, r, boy, parca), x, y + boy / 2, z); }

  boru(m, r, noktalar) {
    const egri = new THREE.CatmullRomCurve3(noktalar.map((n) => new THREE.Vector3(...n)), false, 'catmullrom', 0.2);
    this.ekle(m, new THREE.TubeGeometry(egri, noktalar.length * 5, r, 10));
  }

  // Yanan lamba: r yarıçaplı küre; yarim verilirse eşyanın eni boyunca iki yana o kadar uzanan çizgi. guc: ışık şiddeti; led: dolap altı şeridi, düğmesi ayrıdır
  isik(x, y, z, r, guc, yarim = 0, led = false) {
    const yer = new THREE.Vector3(x, y, z).applyMatrix4(this.donusum), uc = new THREE.Vector3(x + yarim, y, z).applyMatrix4(this.donusum).sub(yer);
    this.isiklar.push({ yer: yer.toArray(), yarim: uc.toArray(), r, guc, led });
  }

  // Tek yüzlü cam levha: izleyici levhayı ince cam sayar, iki yüzü olsaydı iki kez yansıtırdı. yon: baktığı eksen
  cam(en, boy, x, y, z, yon = 'z') {
    const g = new THREE.PlaneGeometry(en, boy);
    if (yon === 'x') g.rotateY(Math.PI / 2); else if (yon === 'y') g.rotateX(-Math.PI / 2);
    this.ekle('cam_esya', g, x, y, z);
  }

  // Döndürülmüş kesit, z yönünde basık olabilir: kase, klozet
  tornala(m, kesit, x, y, z, enCarpan = 1, derCarpan = 1) {
    const g = new THREE.LatheGeometry(kesit.map(([a, b]) => new THREE.Vector2(a, b)), 36);
    g.scale(enCarpan, 1, derCarpan);
    this.ekle(m, g, x, y, z);
  }

  plan(m, dis, z0, z1, delikler = []) { this.parcalar.push({ m, geo: planGeometrisi({ dis, delikler, z0, z1 }) }); }
}

const ESYA = {
  yatak(k, { en, der }) {
    const bas = -der / 2;
    k.kutu('kumas', en + 0.08, 1.08, 0.09, 0, 0, bas + 0.045, 0.03);
    k.kutu('ahsap', en, 0.22, der - 0.09, 0, 0.08, 0.045, 0.015);
    k.kutu('carsaf', en - 0.03, 0.24, der - 0.13, 0, 0.29, 0.04, 0.07);
    const yorgan = der * 0.66;
    k.kutu('ortu', en + 0.05, 0.27, yorgan, 0, 0.3, der / 2 - yorgan / 2 + 0.015, 0.08);
    k.kutu('carsaf', en + 0.055, 0.075, 0.26, 0, 0.51, der / 2 - yorgan + 0.13, 0.035);
    const adet = en >= 1.3 ? 2 : 1, pen = Math.min(0.68, (en - 0.1) / adet - 0.04);
    for (let i = 0; i < adet; i++) k.kutu('carsaf', pen, 0.17, 0.44, (i - (adet - 1) / 2) * (pen + 0.05), 0.545, bas + 0.33, 0.08, 0.42);
  },
  komodin(k, { en, der }) {
    k.kutu('ahsap', en, 0.42, der - 0.02, 0, 0.08, -0.01, 0.006);
    k.kutu('koyu', en - 0.06, 0.08, der - 0.08, 0, 0, -0.02);
    for (const y of [0.095, 0.3]) k.kutu('dolap', en - 0.02, 0.19, 0.018, 0, y, der / 2 - 0.009, 0.004);
  },
  gardirop(k, { en, der, tavan }) {
    const boy = Math.min(2.25, tavan - 0.08), adet = Math.max(2, Math.round(en / 0.5)), w = en / adet;
    k.kutu('dolap', en, boy, der - 0.02, 0, 0, -0.01);
    k.kutu('koyu', en - 0.006, boy - 0.094, 0.003, 0, 0.082, der / 2 - 0.0125);
    for (let i = 0; i < adet; i++) {
      const x = (i - (adet - 1) / 2) * w;
      k.kutu('dolap', w - 0.006, boy - 0.09, 0.02, x, 0.08, der / 2 - 0.004, 0.003);
      k.kutu('krom', 0.012, 0.5, 0.02, x + (i % 2 ? -1 : 1) * (w / 2 - 0.045), 0.9, der / 2 + 0.018, 0.005);
    }
  },
  konsol(k, { en, der }) {
    k.kutu('ahsap', en, 0.36, der - 0.02, 0, 0.1, -0.01, 0.006);
    k.kutu('koyu', en - 0.12, 0.1, der - 0.1, 0, 0, -0.02);
    const adet = Math.max(2, Math.round(en / 0.6)), w = en / adet;
    for (let i = 0; i < adet; i++) k.kutu('dolap', w - 0.006, 0.34, 0.018, (i - (adet - 1) / 2) * w, 0.11, der / 2 - 0.009, 0.003);
  },
  koltuk(k, { en, der, kisi }) {
    const kol = Math.min(0.17, en * 0.13), sirt = 0.17, ic = en - 2 * kol, w = ic / kisi;
    for (const x of [-1, 1]) for (const z of [-1, 1]) k.silindir('koyu', 0.018, 0.1, x * (en / 2 - 0.07), 0, z * (der / 2 - 0.07), 0.024, 12);
    k.kutu('kumas', en - 0.02, 0.22, der - 0.03, 0, 0.1, 0, 0.03);
    k.kutu('kumas', en - 0.04, 0.68, sirt, 0, 0.12, -der / 2 + sirt / 2, 0.06);
    for (const x of [-1, 1]) k.kutu('kumas', kol, 0.5, der - 0.02, x * (en / 2 - kol / 2), 0.11, 0, 0.055);
    for (let i = 0; i < kisi; i++) {
      const x = (i - (kisi - 1) / 2) * w;
      k.kutu('kumas', w - 0.008, 0.16, der - sirt + 0.01, x, 0.31, sirt / 2, 0.05);
      k.kutu('kumas', w - 0.02, 0.4, 0.15, x, 0.45, -der / 2 + sirt + 0.05, 0.065, -0.16);
    }
  },
  sehpa(k, { en, der }) { masa(k, en, der, 0.41, 0.03, 0.035); k.kutu('ahsap', en - 0.12, 0.018, der - 0.12, 0, 0.14, 0, 0.004); },
  masa(k, { en, der }) { masa(k, en, der, 0.75, 0.035, 0.06); },
  // Mermeri iki yandan yere inen ada; z: tabureler, −z: çekmeceler (tezgâha bakar)
  ada(k, { en, der, tavan, tabure = true }) {
    const ust = 0.93, tabla = 0.06, tas = tabure && der >= 0.8 ? Math.min(0.32, der * 0.28) : 0.03;
    const ic = en - 2 * tabla, arka = -der / 2 + 0.045, on = der / 2 - tas, gd = on - arka, gz = (on + arka) / 2, alt = ust - tabla;
    k.kutu('calacatta', en, tabla, der, 0, alt, 0, 0.004);
    for (const x of [-1, 1]) k.kutu('calacatta', tabla, alt, der, x * (en - tabla) / 2, 0, 0, 0.004);
    k.kutu('koyu', ic, 0.09, gd - 0.09, 0, 0, gz);
    k.kutu('ceviz', ic, alt - 0.115, gd - 0.03, 0, 0.09, gz);
    k.kutu('koyu', ic, 0.025, gd - 0.05, 0, alt - 0.025, gz);
    // Oturma yanı: düşey çıtalar, altta ve üstte pirinç şerit
    const cita = Math.max(4, Math.round(ic / 0.034)), w = ic / cita;
    for (let i = 0; i < cita; i++) k.silindir('ceviz', w * 0.46, alt - 0.139, (i - (cita - 1) / 2) * w, 0.102, on - 0.015, w * 0.46, 10);
    for (const y of [0.09, alt - 0.037]) for (const z of [on - 0.004, arka + 0.004]) k.kutu('pirinc', ic, 0.012, 0.034, 0, y, z, 0.002);
    // Çalışma yanı: üçer çekmece, boydan boya pirinç tutamak
    const sutun = Math.max(1, Math.round(ic / 0.7)), s = ic / sutun, taban = 0.106, b = (alt - 0.041 - taban) / 3;
    k.kutu('koyu', ic - 0.004, 3 * b, 0.004, 0, taban, arka + 0.014);
    for (let i = 0; i < sutun; i++) for (let j = 0; j < 3; j++) {
      const x = (i - (sutun - 1) / 2) * s;
      k.kutu('ceviz', s - 0.005, b - 0.005, 0.02, x, taban + j * b, arka + 0.002, 0.002);
      k.kutu('pirinc', s * 0.62, 0.012, 0.014, x, taban + (j + 1) * b - 0.05, arka - 0.026, 0.004);
      for (const u of [-1, 1]) k.kutu('pirinc', 0.01, 0.01, 0.02, x + u * s * 0.27, taban + (j + 1) * b - 0.049, arka - 0.014);
    }
    // Süs kâsesi
    const kz = -der * 0.08, kx = en * 0.2;
    k.tornala('pirinc', [[0, 0], [0.07, 0], [0.075, 0.008], [0.12, 0.03], [0.165, 0.075], [0.16, 0.076], [0.112, 0.036], [0, 0.016]], kx, ust, kz);
    for (const [x, z, y] of [[0, 0.055, 0.06], [0.055, -0.03, 0.06], [-0.055, -0.028, 0.06], [0, 0, 0.115]]) k.ekle('porselen', new THREE.SphereGeometry(0.038, 20, 14), kx + x, ust + y, kz + z);
    if (tas > 0.1) {
      const adet = Math.max(1, Math.min(5, Math.floor((en - 0.1) / 0.58)));
      for (let i = 0; i < adet; i++) barTaburesi(k, (i - (adet - 1) / 2) * ((en - 0.12) / adet), der / 2 + 0.03);
    }
    // Sarkıtlar: tavandan iner, altı göz hizasının üstünde kalır
    const sarkit = en >= 2.4 ? 3 : en >= 1.2 ? 2 : 1, h = 1.72;
    if (tavan > 2.25) for (let i = 0; i < sarkit; i++) {
      const x = (i - (sarkit - 1) / 2) * (en / sarkit);
      k.silindir('pirinc', 0.05, 0.02, x, tavan - 0.022, 0);
      k.silindir('koyu', 0.0035, tavan - h - 0.27, x, h + 0.25, 0, 0.0035, 8);
      k.silindir('pirinc', 0.022, 0.08, x, h + 0.19, 0, 0.012);
      k.tornala('pirinc', [[0.155, 0.02], [0.15, 0.07], [0.12, 0.13], [0.07, 0.175], [0.02, 0.195], [0, 0.195], [0, 0.189], [0.02, 0.189], [0.066, 0.169], [0.114, 0.126], [0.144, 0.068], [0.15, 0.02], [0.155, 0.02]], x, h, 0);
      k.ekle('opal', new THREE.SphereGeometry(0.075, 28, 18), x, h + 0.075, 0);
      k.isik(x, h + 0.075, 0, 0.08, 1.5);
    }
  },
  sandalye(k, { en, der }) {
    for (const x of [-1, 1]) for (const z of [-1, 1]) k.kutu('ahsap', 0.032, z < 0 ? 0.84 : 0.44, 0.032, x * (en / 2 - 0.02), 0, z * (der / 2 - 0.02), 0.006);
    k.kutu('kumas', en - 0.01, 0.06, der - 0.01, 0, 0.42, 0, 0.022);
    k.kutu('kumas', en - 0.05, 0.3, 0.035, 0, 0.55, -der / 2 + 0.025, 0.015);
  },
  buzdolabi(k, { en, der }) {
    k.kutu('celik', en, 1.84, der - 0.06, 0, 0.02, -0.03, 0.01);
    k.kutu('celik', en - 0.004, 1.16, 0.055, 0, 0.03, der / 2 - 0.0275, 0.012);
    k.kutu('celik', en - 0.004, 0.655, 0.055, 0, 1.2, der / 2 - 0.0275, 0.012);
    for (const [y, b] of [[0.62, 0.5], [1.26, 0.35]]) k.kutu('krom', 0.02, b, 0.03, -en / 2 + 0.06, y, der / 2 + 0.02, 0.008);
  },
  ocak(k, { en, der, arka, on }) {
    k.kutu('cam_siyah', en, 0.008, der, 0, 0.901, 0, 0.003);
    for (const [x, z, r] of [[-0.25, -0.22, 0.075], [0.25, -0.22, 0.09], [-0.25, 0.22, 0.09], [0.25, 0.22, 0.065]]) {
      k.ekle('celik', new THREE.TorusGeometry(r, 0.0025, 6, 36).rotateX(Math.PI / 2), x * en, 0.91, z * der);
    }
    // Altında ankastre fırın, üstünde davlumbaz
    k.kutu('cam_siyah', 0.592, 0.58, 0.03, 0, 0.12, on + 0.016, 0.004);
    k.kutu('celik', 0.592, 0.125, 0.03, 0, 0.715, on + 0.016, 0.004);
    k.kutu('krom', 0.46, 0.016, 0.02, 0, 0.64, on + 0.055, 0.006);
    const w = Math.max(0.5, Math.min(0.6, en));
    k.kutu('celik', w, 0.06, 0.46, 0, 1.56, -arka + 0.23, 0.006);
    k.kutu('celik', 0.26, 0.62, 0.24, 0, 1.62, -arka + 0.12, 0.004);
  },
  evye(k, { en, der, arka, gomulu }) {
    const w = en - 0.04, d = der - 0.06, z = gomulu ? 0.72 : 0.9;
    if (gomulu) {
      k.kutu('celik', w, 0.008, d, 0, z, 0);
      for (const x of [-1, 1]) k.kutu('celik', 0.006, 0.182, d, x * (w / 2 - 0.004), z, 0);
      for (const s of [-1, 1]) k.kutu('celik', w, 0.182, 0.006, 0, z, s * (d / 2 - 0.004));
      k.silindir('krom', 0.04, 0.004, 0, z + 0.008, 0);
    }
    for (const x of [-1, 1]) k.kutu('celik', 0.02, 0.005, der, x * (en / 2 - 0.01), 0.899, 0);
    for (const s of [-1, 1]) k.kutu('celik', en, 0.005, 0.03, 0, 0.899, s * (der / 2 - 0.015));
    if (!gomulu) k.kutu('celik', w, 0.004, d, 0, 0.899, 0);
    const m = -Math.min(arka - 0.05, der / 2 + 0.03);
    k.silindir('krom', 0.026, 0.02, 0, 0.9, m);
    k.boru('krom', 0.012, [[0, 0.91, m], [0, 1.14, m], [0, 1.23, m + 0.05], [0, 1.24, m + 0.13], [0, 1.17, m + 0.19]]);
    k.kutu('krom', 0.07, 0.012, 0.014, 0.05, 0.95, m, 0.004);
  },
  klozet(k, { en, der }) {
    const arka = -der / 2, tank = 0.15, r = en / 2, uz = (der - tank) / 2 + 0.02, orta = arka + tank + uz - 0.04;
    k.kutu('porselen', en, 0.38, tank, 0, 0.42, arka + tank / 2, 0.025);
    k.kutu('porselen', en + 0.006, 0.03, tank + 0.006, 0, 0.8, arka + tank / 2, 0.012);
    k.silindir('krom', 0.022, 0.008, 0, 0.83, arka + tank / 2);
    k.tornala('porselen', [[0.0, 0], [0.62, 0], [0.62, 0.03], [0.56, 0.14], [0.68, 0.26], [0.94, 0.36], [1, 0.4], [0.97, 0.415], [0, 0.415]], 0, 0, orta, r, uz);
    k.kutu('porselen', en * 0.62, 0.41, 0.22, 0, 0, arka + tank + 0.02, 0.03);
    k.tornala('porselen', [[0, 0], [0.97, 0], [1, 0.008], [1, 0.024], [0.95, 0.036], [0, 0.044]], 0, 0.418, orta, r, uz);
  },
  lavabo(k, { en, der }) {
    const arka = -der / 2, d = Math.max(der, 0.4), z = arka + d / 2;
    k.tornala('porselen', [[0, -0.13], [0.45, -0.12], [0.78, -0.07], [0.97, 0], [1, 0.02], [0.97, 0.026], [0.86, 0.018], [0.72, -0.05], [0.4, -0.095], [0, -0.1]], 0, 0.83, z, en / 2, d / 2);
    k.kutu('porselen', en * 0.8, 0.12, 0.1, 0, 0.735, arka + 0.05, 0.02);
    k.silindir('porselen', 0.085, 0.72, 0, 0, arka + 0.12, 0.07);
    k.silindir('krom', 0.02, 0.1, 0, 0.85, arka + 0.06, 0.018);
    k.boru('krom', 0.011, [[0, 0.93, arka + 0.06], [0, 0.955, arka + 0.1], [0, 0.93, arka + 0.17]]);
    const w = Math.max(0.5, en);
    k.kutu('koyu', w + 0.02, 0.77, 0.012, 0, 1.09, arka + 0.012, 0.003);
    k.kutu('ayna', w, 0.75, 0.004, 0, 1.1, arka + 0.0215);
  },
  dus(k, { en, der, acik = [] }) {
    k.kutu('porselen', en, 0.035, der, 0, 0, 0, 0.008);
    for (const s of [-1, 1]) { k.kutu('porselen', en, 0.07, 0.04, 0, 0, s * (der / 2 - 0.02), 0.012); k.kutu('porselen', 0.04, 0.07, der, s * (en / 2 - 0.02), 0, 0, 0.012); }
    k.silindir('krom', 0.045, 0.006, 0, 0.035, 0);
    const a = -der / 2;
    k.boru('krom', 0.011, [[0, 0.98, a + 0.05], [0, 1.6, a + 0.05], [0, 2.08, a + 0.05], [0, 2.14, a + 0.12], [0, 2.14, a + 0.36]]);
    k.silindir('krom', 0.11, 0.012, 0, 2.115, a + 0.36);
    k.kutu('krom', 0.24, 0.04, 0.045, 0, 0.98, a + 0.045, 0.012);
    // Duşakabin: duvara dayanmayan yanlara 2 m'lik cam, üstünde ve altında ince profil
    for (const y of acik) {
      const yan = y === 'z' ? 0 : y === 'x' ? 1 : -1, boy = yan ? der : en, yer = (yan ? en : der) / 2 - 0.02;
      const parca = (m, uz, h, kal, u, t) => (yan ? k.kutu(m, kal, h, uz, yan * yer, t, u) : k.kutu(m, uz, h, kal, u, t, yer));
      k.cam(boy - 0.02, 1.9, yan * yer, 1.02, yan ? 0 : yer, yan ? 'x' : 'z');
      parca('krom', boy, 0.025, 0.025, 0, 1.97); parca('krom', boy, 0.015, 0.02, 0, 0.066);
      for (const u of [-1, 1]) parca('krom', 0.02, 1.92, 0.022, u * (boy / 2 - 0.01), 0.07);
      if (!yan || !acik.includes('z')) for (const u of [-1, 1]) k.kutu('krom', yan ? 0.012 : 0.02, 0.4, yan ? 0.02 : 0.012, yan ? yan * (yer + u * 0.03) : boy * 0.3, 0.9, yan ? boy * 0.3 : yer + u * 0.03, 0.004);
    }
  },
  kuvet(k, { en, der }) {
    k.kutu('porselen', en, 0.12, der, 0, 0, 0, 0.01);
    for (const s of [-1, 1]) { k.kutu('porselen', en, 0.56, 0.08, 0, 0, s * (der / 2 - 0.04), 0.025); k.kutu('porselen', 0.1, 0.56, der, s * (en / 2 - 0.05), 0, 0, 0.025); }
    k.boru('krom', 0.012, [[0, 0.72, -der / 2 + 0.03], [0, 0.74, -der / 2 + 0.1], [0, 0.7, -der / 2 + 0.17]]);
  },
  hali(k, { en, der }) { k.kutu('hali', en, 0.012, der, 0, 0.001, 0, 0.005); },
  televizyon(k, { en, der }) { // önü z: alçak ünite, üstünde ekran
    ESYA.konsol(k, { en, der });
    const w = Math.min(1.45, en * 0.85), h = w * 0.565;
    k.kutu('koyu', w * 0.3, 0.02, Math.min(0.22, der - 0.04), 0, 0.46, 0, 0.004);
    k.kutu('koyu', 0.05, 0.08, 0.03, 0, 0.47, -0.02);
    k.kutu('koyu', w, h, 0.035, 0, 0.54, -0.02, 0.006);
    k.kutu('cam_siyah', w - 0.02, h - 0.02, 0.004, 0, 0.55, -0.0005);
  },
  kitaplik(k, { en, der, tavan }) {
    const boy = Math.min(2, tavan - 0.1), raf = 5, adet = Math.max(1, Math.round(en / 0.8)), w = en / adet;
    k.kutu('ahsap', en, boy, 0.015, 0, 0, -der / 2 + 0.0075);
    for (let i = 0; i <= adet; i++) k.kutu('ahsap', 0.022, boy, der, Math.max(-en / 2 + 0.011, Math.min(en / 2 - 0.011, -en / 2 + i * w)), 0, 0);
    for (let j = 0; j <= raf; j++) k.kutu('ahsap', en, 0.022, der, 0, Math.min(boy - 0.022, 0.05 + j * (boy - 0.07) / raf), 0);
    const renk = ['kumas', 'dolap', 'ortu', 'carsaf', 'koyu', 'ahsap'];
    let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; // her çizimde aynı kitaplar
    for (let j = 0; j < raf; j++) for (let i = 0; i < adet; i++) {
      const son = -en / 2 + (i + 1) * w - 0.03, dol = 0.45 + 0.5 * r(), alt = 0.072 + j * (boy - 0.07) / raf, h = (boy - 0.07) / raf - 0.05;
      for (let x = -en / 2 + i * w + 0.03; x < son - (1 - dol) * w;) {
        const kal = 0.018 + 0.03 * r(), b = h * (0.62 + 0.33 * r()), d = der * (0.55 + 0.2 * r());
        if (x + kal > son) break;
        k.kutu(renk[Math.floor(r() * renk.length)], kal - 0.002, b, d, x + kal / 2, alt, -der / 2 + 0.02 + d / 2);
        x += kal;
      }
    }
  },
  bitki(k, { en, der }) {
    const c = Math.min(en, der), r = c * 0.3;
    k.silindir('porselen', r * 0.75, 0.32, 0, 0, 0, r);
    k.silindir('koyu', r * 0.92, 0.01, 0, 0.315, 0);
    let s = 11; const q = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 26; i++) {
      const a = i * 2.4, boy = 0.45 + 0.65 * q(), ac = 0.25 + 0.75 * q(), u = c / 2 * ac;
      const g = new THREE.SphereGeometry(1, 8, 6).scale(0.045 + 0.03 * q(), 0.006, 0.15).rotateX(-0.5 + 1.1 * ac).rotateY(-a + Math.PI / 2);
      const x = Math.cos(a) * u * 0.75, z = Math.sin(a) * u * 0.75;
      k.ekle('yaprak', g, x, 0.32 + boy, z);
      k.boru('yaprak', 0.005, [[Math.cos(a) * 0.02, 0.32, Math.sin(a) * 0.02], [x * 0.5, 0.32 + boy * 0.65, z * 0.5], [x * 0.95, 0.32 + boy, z * 0.95]]);
    }
  },
  cam_sehpa(k, { en, der }) { camMasa(k, en, der, 0.4); k.cam(en - 0.14, der - 0.14, 0, 0.13, 0, 'y'); },
  cam_masa(k, { en, der }) { camMasa(k, en, der, 0.74); },
  // Kornişten yere pencerenin iki yanında toplanmış perde, arada tül; önü z
  perde(k, { en, tavan }) {
    const ust = tavan - 0.05, yan = Math.max(0.2, Math.min(0.48, en * 0.17));
    k.kutu('dolap', en, 0.045, 0.13, 0, ust, 0, 0.004);
    for (const s of [-1, 1]) k.ekle('perde', pileli(yan, ust - 0.01, 0.034, 0.075, true), s * (en - yan) / 2, 0.012, 0.024);
    k.ekle('tul', pileli(en - 0.06, ust - 0.01, 0.014, 0.09), 0, 0.012, -0.034);
  },
  // Duvara asılı tablo; geniş olan üç parçadır
  tablo(k, { en, der }) {
    const adet = en >= 1.3 ? 3 : 1, w = (en - (adet - 1) * 0.06) / adet, h = adet > 1 ? Math.min(0.95, w * 1.45) : Math.min(1, en * 0.72), alt = 1.55 - h / 2, z = -der / 2;
    for (let i = 0; i < adet; i++) {
      const x = (i - (adet - 1) / 2) * (w + 0.06), c = 0.016, p = Math.min(0.07, w * 0.12);
      for (const s of [-1, 1]) { k.kutu('koyu', c, h, 0.03, x + s * (w - c) / 2, alt, z + 0.016); k.kutu('koyu', w, c, 0.03, x, s < 0 ? alt : alt + h - c, z + 0.016); }
      k.kutu('carsaf', w - 2 * c, h - 2 * c, 0.012, x, alt + c, z + 0.008);
      k.kutu('tablo', w - 2 * (c + p), h - 2 * (c + p), 0.004, x, alt + c + p, z + 0.0155);
    }
  },
  // Üç ayaklı ayaklı lamba
  lambader(k, { en, der }) {
    const r = Math.min(en, der) / 2, ust = 1.32;
    for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.5; k.boru('ceviz', 0.012, [[Math.cos(a) * r * 0.95, 0.005, Math.sin(a) * r * 0.95], [Math.cos(a) * r * 0.5, 0.65, Math.sin(a) * r * 0.5], [Math.cos(a) * 0.02, ust, Math.sin(a) * 0.02]]); }
    k.silindir('pirinc', 0.03, 0.05, 0, ust - 0.03, 0);
    abajur(k, 0, ust + 0.02, Math.min(0.23, r * 1.05), 0.3, 2.2);
  },
  // Üstünde durduğu eşyanın yüksekliğine konan lamba, vazo (ust: o yükseklik)
  abajur(k, { en, der, ust = 0 }) {
    const r = Math.min(en, der) / 2;
    k.tornala('porselen', [[0, 0], [0.055, 0], [0.06, 0.01], [0.075, 0.07], [0.06, 0.14], [0.022, 0.19], [0.012, 0.22], [0, 0.22]], 0, ust, 0);
    abajur(k, 0, ust + 0.2, Math.max(0.09, r), 0.19, 1.1);
  },
  vazo(k, { en, der, ust = 0 }) {
    const o = Math.min(en, der) / 0.3;
    k.tornala('porselen', [[0, 0], [0.045, 0], [0.07, 0.05], [0.075, 0.1], [0.05, 0.17], [0.028, 0.21], [0.034, 0.235], [0.027, 0.235], [0.021, 0.21], [0, 0.2]], 0, ust, 0, o, o);
    const q = rasgele(23);
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4, u = (0.05 + 0.09 * q()) * o, h = ust + 0.36 + 0.2 * q(), x = Math.cos(a) * u, z = Math.sin(a) * u;
      k.boru('yaprak', 0.0025, [[0, ust + 0.2, 0], [x * 0.4, ust + 0.3, z * 0.4], [x, h, z]]);
      for (let j = 0; j < 3; j++) k.ekle('yaprak', new THREE.SphereGeometry(1, 6, 4).scale(0.014, 0.004, 0.034).rotateX(-0.7 + 0.5 * j).rotateY(a + j * 2), x * (0.7 + 0.15 * j), h - 0.03 * (2 - j), z * (0.7 + 0.15 * j));
      if (i % 2) k.ekle('carsaf', new THREE.SphereGeometry(0.02, 8, 6), x, h + 0.012, z);
    }
  },
  // İki duvar rafı: kitap, vazo, kutu
  raf(k, { en, der }) {
    const q = rasgele(5), renk = ['kumas', 'dolap', 'ortu', 'carsaf', 'koyu', 'ahsap'];
    for (const [i, y] of [1.25, 1.62].entries()) {
      k.kutu('ceviz', en, 0.028, der, 0, y, 0, 0.003);
      const t = y + 0.028, yon = i ? 1 : -1;
      let x = yon * (en / 2 - 0.05);
      for (let j = 0; j < 8 && Math.abs(x) > en * 0.08; j++) { const w = 0.018 + 0.025 * q(); k.kutu(renk[Math.floor(q() * renk.length)], w - 0.002, 0.17 + 0.08 * q(), der * 0.72, x, t, 0); x -= yon * w; }
      k.tornala(i ? 'pirinc' : 'porselen', [[0, 0], [0.04, 0], [0.058, 0.04], [0.05, 0.1], [0.02, 0.14], [0.026, 0.16], [0, 0.155]], -yon * en * 0.3, t, 0);
      k.kutu('koyu', 0.13, 0.17, 0.012, -yon * en * 0.1, t, -der * 0.2, 0.002);
      k.kutu('tablo', 0.105, 0.145, 0.003, -yon * en * 0.1, t + 0.012, -der * 0.2 + 0.0065);
    }
  },
  aplik(k, { der }) {
    const a = -der / 2;
    k.kutu('pirinc', 0.07, 0.16, 0.015, 0, 1.68, a + 0.0075, 0.004);
    k.boru('pirinc', 0.007, [[0, 1.74, a + 0.01], [0, 1.74, a + 0.06], [0, 1.77, a + 0.085]]);
    k.silindir('opal', 0.042, 0.17, 0, 1.77, a + 0.085);
    k.isik(0, 1.855, a + 0.085, 0.09, 0.9);
  },
  sarkit(k, { en, der, tavan }) {
    const r = Math.min(en, der) / 2, h = Math.min(1.62, tavan - 0.6);
    k.silindir('koyu', 0.05, 0.02, 0, tavan - 0.022, 0);
    k.silindir('koyu', 0.0035, tavan - h - 0.24, 0, h + 0.22, 0, 0.0035, 8);
    k.tornala('koyu', [[r, 0], [r * 0.94, 0.07], [r * 0.6, 0.15], [0.03, 0.2], [0.02, 0.23], [0, 0.23], [0, 0.222], [0.018, 0.194], [r * 0.57, 0.144], [r * 0.9, 0.066], [r * 0.965, 0], [r, 0]], 0, h, 0);
    k.ekle('opal', new THREE.SphereGeometry(0.06, 24, 16), 0, h + 0.07, 0);
    k.isik(0, h + 0.07, 0, 0.065, 2);
  },
  camasir_makinesi(k, { en, der }) {
    k.kutu('porselen', en, 0.85, der, 0, 0, 0, 0.012);
    k.ekle('krom', new THREE.TorusGeometry(0.17, 0.018, 10, 40), 0, 0.42, der / 2);
    k.ekle('cam_siyah', new THREE.CylinderGeometry(0.16, 0.16, 0.02, 40).rotateX(Math.PI / 2), 0, 0.42, der / 2);
  },
};

// Döşemeli, pirinç ayaklı bar taburesi; sırtı +z yönünde, adaya bakar
function barTaburesi(k, x, z) {
  const boy = 0.6;
  for (const a of [-1, 1]) for (const b of [-1, 1]) k.boru('pirinc', 0.009, [[x + a * 0.19, 0.004, z + b * 0.18], [x + a * 0.165, boy / 2, z + b * 0.155], [x + a * 0.14, boy, z + b * 0.13]]);
  for (const s of [-1, 1]) { // ayaklık
    k.kutu('pirinc', 0.345, 0.012, 0.012, x, 0.22, z + s * 0.164, 0.004);
    k.kutu('pirinc', 0.012, 0.012, 0.325, x + s * 0.174, 0.22, z, 0.004);
  }
  k.kutu('koyu', 0.33, 0.02, 0.31, x, boy - 0.012, z, 0.006);
  k.kutu('kumas', 0.43, 0.09, 0.4, x, boy, z, 0.04);
  const yay = (r, y, kalinlik) => k.boru('kumas', kalinlik, Array.from({ length: 9 }, (_, i) => { const t = (0.08 + 0.84 * i / 8) * Math.PI; return [x + Math.cos(t) * r, y, z + 0.01 + Math.sin(t) * r * 0.88]; }));
  yay(0.2, boy + 0.115, 0.034); yay(0.205, boy + 0.17, 0.034); yay(0.21, boy + 0.225, 0.034);
}

// Her çizimde aynı diziyi veren rastgele sayı
function rasgele(s) { return () => (s = (s * 16807) % 2147483647) / 2147483647; }

// Dalgalı kumaş: en boyunca dalga (m) aralıklı pili, derinliği ±gen
// kalin: ışık geçirmeyen perde. Pileler piksel kadar sık olduğundan gölgesi ışıktan gelirse gren giderilemiyor, kumaş simli görünüyordu:
// normali neredeyse düz tutulur, kıvrımın koyuluğu (kivrim: dipte 0,4, tepede 1) yüzey rengine verilir
function pileli(en, boy, gen, dalga, kalin = false) {
  const tur = Math.max(2, Math.round(en / dalga)), n = tur * (kalin ? 12 : 8), g = new THREE.PlaneGeometry(en, boy, n, 1).translate(0, boy / 2, 0), p = g.attributes.position;
  const kivrim = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const u = (p.getX(i) / en + 0.5) * tur * 2 * Math.PI, s = Math.sin(u + 0.6 * Math.sin(u * 0.31));
    p.setZ(i, gen * s * (p.getY(i) < 0.01 ? 1.15 : 0.85));
    kivrim[i] = 0.7 + 0.3 * s;
  }
  g.computeVertexNormals();
  if (kalin) {
    const v = g.attributes.normal;
    for (let i = 0; i < v.count; i++) v.setXYZ(i, v.getX(i) * 0.06, 0, 1);
    g.normalizeNormals();
    g.setAttribute('kivrim', new THREE.BufferAttribute(kivrim, 1));
  }
  return g;
}

// Kumaş lamba başlığı: altı ve üstü açık koni, içinde ampul
function abajur(k, x, y, r, boy, guc) {
  k.ekle('abajur', new THREE.CylinderGeometry(r * 0.78, r, boy, 32, 1, true), x, y + boy / 2, 0);
  k.isik(x, y + boy / 2, 0, r * 1.06, guc);
}

function camMasa(k, en, der, boy) {
  k.cam(en, der, 0, boy, 0, 'y');
  for (const s of [-1, 1]) { k.kutu('cam_kenar', en, 0.01, 0.002, 0, boy - 0.01, s * der / 2); k.kutu('cam_kenar', 0.002, 0.01, der, s * en / 2, boy - 0.01, 0); }
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) k.kutu('pirinc', 0.022, boy - 0.012, 0.022, x * (en / 2 - 0.06), 0, z * (der / 2 - 0.06), 0.003);
    k.kutu('pirinc', 0.022, 0.022, der - 0.12, x * (en / 2 - 0.06), boy - 0.034, 0, 0.003);
  }
  for (const z of [-1, 1]) k.kutu('pirinc', en - 0.12, 0.022, 0.022, 0, boy - 0.034, z * (der / 2 - 0.06), 0.003);
}

function masa(k, en, der, boy, kalinlik, ayak) {
  k.kutu('ahsap', en, kalinlik, der, 0, boy - kalinlik, 0, 0.008);
  for (const x of [-1, 1]) for (const z of [-1, 1]) k.kutu('ahsap', ayak, boy - kalinlik, ayak, x * (en / 2 - ayak / 2 - 0.02), 0, z * (der / 2 - ayak / 2 - 0.02), 0.004);
}

// Görünen yüzler boyunca kapaklar; satirlar: [alt, üst] (kattan yükseklik)
function kapaklar(k, e, genislik, satirlar) {
  for (const [x0, y0, x1, y1, kapak] of e.yuzler) {
    const boy = Math.hypot(x1 - x0, y1 - y0), nx = (y1 - y0) / boy, ny = -(x1 - x0) / boy; // dışarısı
    k.yer({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: e.z, aci: Math.atan2(ny, nx) });
    const adet = kapak ? Math.max(1, Math.round(boy / genislik)) : 1, w = boy / adet;
    // kapak aralarından görünen koyu yüzey: derz çizgisi
    if (kapak) k.kutu('koyu', boy - 0.004, satirlar.at(-1)[1] - satirlar[0][0] - 0.004, 0.003, 0, satirlar[0][0] + 0.002, 0.0015);
    for (const [a, b] of kapak ? satirlar : [[satirlar[0][0], satirlar.at(-1)[1]]]) {
      for (let i = 0; i < adet; i++) k.kutu('dolap', w - (kapak ? 0.006 : 0.004), b - a, 0.018, (i - (adet - 1) / 2) * w, a, 0.009, 0.003);
    }
  }
}

function tezgah(k, e, evyeler) {
  const z = e.z, delikler = evyeler.map((v) => {
    const c = Math.cos(v.aci), s = Math.sin(v.aci), w = v.en / 2 - 0.02, d = v.der / 2 - 0.03;
    return [[d, w], [-d, w], [-d, -w], [d, -w]].map(([a, b]) => [v.x + c * a - s * b, v.y + s * a + c * b]);
  });
  k.plan('koyu', e.dis, z, z + 0.1);
  k.plan('dolap', e.dis, z + 0.1, z + 0.72);
  k.plan('dolap', e.dis, z + 0.72, z + 0.86, delikler);
  k.plan('tas', e.dis, z + 0.86, z + 0.9, delikler);
  kapaklar(k, e, 0.5, [[0.11, 0.699], [0.705, 0.85]]);
  for (const [x0, y0, x1, y1] of e.yuzler) { // tezgâh üstü kapaklardan 2,5 cm taşar
    const boy = Math.hypot(x1 - x0, y1 - y0);
    k.yer({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z, aci: Math.atan2(-(x1 - x0) / boy, (y1 - y0) / boy) });
    k.kutu('tas', boy, 0.04, 0.025, 0, 0.86, 0.0125);
  }
}

function icinde(halka, x, y) {
  let ic = false;
  halka.forEach((a, i) => { const b = halka[(i + 1) % halka.length]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) ic = !ic; });
  return ic;
}

// Üstüne abajur ve vazo konabilen eşyaların yüksekliği
const USTU = { komodin: 0.5, konsol: 0.46, televizyon: 0.46, sehpa: 0.41, cam_sehpa: 0.4, masa: 0.75, cam_masa: 0.74, tezgah: 0.9, ada: 0.93 };

function iz(e) {
  if (e.dis) return e.dis;
  const c = Math.cos(e.aci), s = Math.sin(e.aci);
  return [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([a, b]) => [e.x + (c * a * e.der - s * b * e.en) / 2, e.y + (s * a * e.der + c * b * e.en) / 2]);
}

// liste: model["mobilya"] kayıtları; tavan: oda yüksekliği (m); halkalar: odaların plan sınırları (duşun duvarsız yanları için).
// Dönen: [{m: malzeme adı, geo}], ayrıca isiklar: [{yer, yarim, r, guc}] (dünya ekseninde)
export function mobilyaParcalari(liste, tavan, halkalar = []) {
  const k = new Kurucu();
  const evyeler = liste.filter((e) => e.tur === 'evye');
  for (const e of liste) {
    if (e.tur === 'tezgah') {
      const ic = evyeler.filter((v) => { // evye bütünüyle tezgâhın içindeyse çukuru açılır
        const c = Math.cos(v.aci), s = Math.sin(v.aci);
        return [[1, 1], [1, -1], [-1, 1], [-1, -1]].every(([a, b]) => icinde(e.dis, v.x + (c * a * v.der - s * b * v.en) / 2, v.y + (s * a * v.der + c * b * v.en) / 2));
      });
      for (const v of ic) v.gomulu = true;
      tezgah(k, e, ic);
    } else if (e.tur === 'ust_dolap') {
      const ust = Math.min(2.2, tavan - 0.1);
      k.plan('dolap', e.dis, e.z + 1.5, e.z + ust);
      kapaklar(k, e, 0.45, [[1.495, ust]]);
      for (const [x0, y0, x1, y1, kapak] of e.yuzler) { // altında, kapağın gerisinde şerit ışık
        const boy = Math.hypot(x1 - x0, y1 - y0);
        if (!kapak || boy < 0.3) continue;
        k.yer({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: e.z, aci: Math.atan2(-(x1 - x0) / boy, (y1 - y0) / boy) });
        k.kutu('led', boy - 0.08, 0.008, 0.014, 0, 1.491, -0.05);
        k.isik(0, 1.486, -0.05, 0.012, 0.45 * boy, boy / 2 - 0.05, true);
      }
    }
  }
  for (const e of liste) {
    if (!ESYA[e.tur]) continue;
    k.yer(e);
    const ek = { tavan };
    if (e.tur === 'abajur' || e.tur === 'vazo') {
      ek.ust = Math.max(0, ...liste.filter((o) => USTU[o.tur] && o.kat === e.kat && Math.abs((o.z ?? 0) - (e.z ?? 0)) < 0.5 && icinde(iz(o), e.x, e.y)).map((o) => USTU[o.tur]));
    } else if (e.tur === 'dus') { // yanın 10 cm ötesi hâlâ odaysa orada duvar yoktur
      const c = Math.cos(e.aci), s = Math.sin(e.aci);
      ek.acik = ['z', 'x', '-x'].filter((y) => {
        const a = y === 'z' ? e.der / 2 + 0.1 : 0, b = y === 'z' ? 0 : (y === 'x' ? 1 : -1) * (e.en / 2 + 0.1); // eşyanın x ekseni planda (−s, c) yönüdür
        return halkalar.some((h) => icinde(h[0], e.x + c * a - s * b, e.y + s * a + c * b));
      });
    }
    ESYA[e.tur](k, { ...e, ...ek });
  }
  k.parcalar.isiklar = k.isiklar;
  return k.parcalar;
}
