// three.js tabanlı 3D bina görüntüleyici. Flutter web tarafından window.insaat3d üzerinden çağrılır.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { kesitGeometrisi, planGeometrisi } from './geometri3d.js';
import { komsuListesi } from './komsu3d.js?v=1';

const MALZEME = {
  duvar:   { renk: 0xe6dccb },
  kolon:   { renk: 0xc0533f },
  perde:   { renk: 0x9c3f30 },
  doseme:  { renk: 0xa7b0ba },
  radye:   { renk: 0x7d8288 },  // temel
  kiris:   { renk: 0xb8604c },  // döşemenin altına sarkan kiriş
  lento:   { renk: 0x8a96a3 },
  pencere: { renk: 0x7ec8e3, saydam: 0.35 },
  dograma: { renk: 0x3b4048 },  // pencere çerçevesi
  korkuluk: { renk: 0xc9ced6 }, // cam korkuluğun metal çerçevesi
  kapi:    { renk: 0x7a4a2a },  // kasa ve kanat
  cati:    { renk: 0x6b7f94 },
  alin:    { renk: 0xe6dccb },  // çatı altındaki ön/arka dış duvar: dış duvarla aynı
  basamak: { renk: 0x9e9a92 },  // giriş basamakları
  merdiven: { renk: 0xb9a78c }, // kat merdivenleri
};

const VURGU = 0xff8a1f; // tıklanan metraj kalemi
const KENAR = 0.55; // kenar çizgisi opaklığı

// Duvar bloğunun ve derzinin rengi
const ORGU = {
  'tuğla': { renk: new THREE.Color(0xd08a5c), derz: new THREE.Color(0xe9e4da) },
  bims: { renk: new THREE.Color(0xb3b0a8), derz: new THREE.Color(0x6f6e6a) },
};

// Duvar yüzüne şaşırtmalı tuğla örgüsü boyar. Geometri dünya koordinatındadır: iki yüzdeki derzler karşılıklı gelir,
// kesit alınınca da örgü yerinde kalır. Uzaktan bakınca derz soluklaşır (titreşmesin).
function tuglaMalzemesi(malzeme, t, taban, acik) {
  const orgu = ORGU[t.malzeme] ?? ORGU['tuğla'];
  malzeme.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      tuglaAcik: acik, tuglaRenk: { value: orgu.renk }, derzRenk: { value: orgu.derz },
      tuglaOlcu: { value: new THREE.Vector3(t.boy + t.derz, t.yukseklik + t.derz, t.derz) },
      tuglaBas: { value: taban },
    });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 tuglaP;\nvarying vec3 tuglaN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntuglaP = position;\ntuglaN = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 tuglaP; varying vec3 tuglaN;
      uniform float tuglaAcik; uniform vec3 tuglaRenk; uniform vec3 derzRenk; uniform vec3 tuglaOlcu; uniform vec3 tuglaBas;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      if (tuglaAcik > 0.5) {
        diffuseColor.rgb = tuglaRenk;
        vec3 n = normalize(tuglaN);
        if (abs(n.y) < 0.5) {
          vec2 yon = normalize(vec2(-n.z, n.x));
          if (yon.x < -0.001 || (abs(yon.x) <= 0.001 && yon.y < 0.0)) yon = -yon;  // duvarın iki yüzünde aynı yön
          vec3 p = tuglaP - tuglaBas;
          vec2 k = vec2(dot(p.xz, yon), p.y);
          vec2 fw = max(fwidth(k), vec2(1e-5));
          float sira = floor(k.y / tuglaOlcu.y + 1e-4);
          vec2 h = vec2(k.x / tuglaOlcu.x + 0.5 * mod(sira, 2.0), k.y / tuglaOlcu.y);
          vec2 uz = (0.5 - abs(fract(h) - 0.5)) * tuglaOlcu.xy;
          vec2 cizgi = (1.0 - smoothstep(0.5 * tuglaOlcu.z - fw, 0.5 * tuglaOlcu.z + fw, uz)) * min(vec2(1.0), 1.6 * tuglaOlcu.z / fw);
          float ton = fract(sin(dot(vec2(floor(h.x), sira), vec2(12.9898, 78.233))) * 43758.5453);
          diffuseColor.rgb *= 0.9 + 0.2 * ton;
          diffuseColor.rgb = mix(diffuseColor.rgb, derzRenk, max(cizgi.x, cizgi.y));
        }
      }`);
  };
}

class Goruntuleyici {
  constructor(kap) {
    this.kap = kap;
    this.sahne = new THREE.Scene();
    this.sahne.background = new THREE.Color(0x1e2127);

    this.kamera = new THREE.PerspectiveCamera(45, 1, 0.1, 5000);
    this.kamera.position.set(20, 18, 20);

    this.ciz = new THREE.WebGLRenderer({ antialias: true });
    this.ciz.setPixelRatio(window.devicePixelRatio);
    this.ciz.shadowMap.enabled = true;
    this.ciz.domElement.style.display = 'block';
    this.ciz.domElement.style.width = '100%';
    this.ciz.domElement.style.height = '100%';
    kap.appendChild(this.ciz.domElement);

    this.kontrol = new OrbitControls(this.kamera, this.ciz.domElement);
    this.kontrol.enableDamping = true;

    this.sahne.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.6));
    const gunes = new THREE.DirectionalLight(0xffffff, 1.8);
    gunes.position.set(30, 50, 20);
    gunes.castShadow = true;
    gunes.shadow.mapSize.set(2048, 2048);
    this.gunes = gunes;
    this.sahne.add(gunes);

    this.izgara = new THREE.GridHelper(200, 200, 0x3a3f48, 0x2a2e35);
    this.sahne.add(this.izgara);

    this.grup = new THREE.Group();
    this.sahne.add(this.grup);
    this.vurguGrubu = new THREE.Group();
    this.sahne.add(this.vurguGrubu);
    this.eksenler = new THREE.Group();
    this.sahne.add(this.eksenler);
    this.arsa = new THREE.Group();
    this.sahne.add(this.arsa);
    this.gizliKatlar = new Set();
    this.tuglaAcik = { value: 0 }; // bütün duvar malzemeleri paylaşır

    this.gozlem = new ResizeObserver(() => this.boyutla());
    this.gozlem.observe(kap);
    this.calisiyor = true;
    const dongu = () => {
      if (!this.calisiyor) return;
      requestAnimationFrame(dongu);
      if (!this.kap.isConnected || !this.kap.clientWidth) return; // başka sekmede: ekran kartı rendera kalsın
      this.kontrol.update();
      this.ciz.render(this.sahne, this.kamera);
    };
    dongu();
  }

  boyutla() {
    const w = this.kap.clientWidth, h = this.kap.clientHeight;
    if (!w || !h) return;
    this.ciz.setSize(w, h, false);
    this.kamera.aspect = w / h;
    this.kamera.updateProjectionMatrix();
    if (this.sigdirBekliyor) this.sigdir(); // model, panel boyutlanmadan gelmişti
  }

  temizle(grup = this.grup) {
    for (const c of [...grup.children]) {
      grup.remove(c);
      c.traverse((o) => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose?.(); });
    }
  }

  // yeniModel: false ise yalnız kesit değişti; kamera ve eksenler yerinde kalır
  goster(jsonMetni, yeniModel = true) {
    this.temizle();
    const veri = JSON.parse(jsonMetni);
    if (yeniModel) {
      this.tuglalar = veri.tuglalar ?? {};
      this.tuglaBas = [veri.koordinat?.x0 ?? 0, -(veri.koordinat?.y0 ?? 0)];
    }
    const kenarMalzeme = new THREE.LineBasicMaterial({ color: 0x2b2f36, transparent: true, opacity: KENAR });

    for (const e of veri.elemanlar) {
      const m = MALZEME[e.tip] ?? { renk: 0xcccccc };
      const geo = e.kesit ? kesitGeometrisi(e) : planGeometrisi(e);
      const malzeme = new THREE.MeshStandardMaterial({
        color: m.renk, roughness: 0.85, metalness: 0.0,
        transparent: !!m.saydam, opacity: m.saydam ?? 1, depthWrite: !m.saydam,
      });
      const tugla = this.tuglalar?.[e.tugla];
      if (tugla) tuglaMalzemesi(malzeme, tugla, new THREE.Vector3(this.tuglaBas[0], e.tugla_z, this.tuglaBas[1]), this.tuglaAcik);
      const mesh = new THREE.Mesh(geo, malzeme);
      mesh.castShadow = !m.saydam;
      mesh.receiveShadow = true;
      mesh.userData = { kat: e.kat, tip: e.tip, saydam: m.saydam };
      const kenar = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 20), kenarMalzeme);
      kenar.userData = { kat: e.kat, tip: e.tip };
      this.grup.add(mesh, kenar);
    }
    this.soldur();
    this.katGorunurlugu();
    if (!yeniModel) return;
    this.eksenleriKur(veri.koordinat ?? { x0: 0, y0: 0, z0: 0 });
    this.arsayiKur(veri.arsa, veri.koordinat?.z0 ?? 0);
    this.sigdir();
  }

  // Metraj kaleminde sayılan parçalar parlak renkle çizilir, bina soluklaşır. jsonMetni: eleman dizisi | null. solsun: false ise (inşaat aşaması) bina olduğu gibi kalır
  vurgula(jsonMetni, solsun = true) {
    this.temizle(this.vurguGrubu);
    this.vurguVar = jsonMetni != null;
    this.solsun = solsun;
    const kenarMalzeme = new THREE.LineBasicMaterial({ color: 0x7a3b00, transparent: true, opacity: 0.6 });
    for (const e of this.vurguVar ? JSON.parse(jsonMetni) : []) {
      const geo = e.kesit ? kesitGeometrisi(e) : planGeometrisi(e);
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: VURGU, emissive: VURGU, emissiveIntensity: 0.25, roughness: 0.9 }));
      const kenar = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 20), kenarMalzeme);
      mesh.userData = kenar.userData = { kat: e.kat };
      this.vurguGrubu.add(mesh, kenar);
    }
    this.soldur();
    this.katGorunurlugu();
  }

  soldur() {
    const soluk = !!this.vurguVar && this.solsun;
    for (const c of this.grup.children) {
      const m = c.material;
      if (!c.isMesh) {
        m.opacity = soluk ? 0.14 : KENAR;
        continue;
      }
      const s = c.userData.saydam;
      m.transparent = soluk || !!s;
      m.opacity = soluk ? (s ? 0.05 : 0.1) : s ?? 1;
      m.depthWrite = !soluk && !s;
      m.needsUpdate = true;
      c.castShadow = !soluk && !s;
    }
  }

  katlariGizle(jsonDizi) {
    this.gizliKatlar = new Set(JSON.parse(jsonDizi));
    this.katGorunurlugu();
  }

  tipleriGizle(jsonDizi) {
    this.gizliTipler = new Set(JSON.parse(jsonDizi));
    this.katGorunurlugu();
  }

  katGorunurlugu() {
    const tipler = this.gizliTipler ?? new Set();
    for (const c of [...this.grup.children, ...this.vurguGrubu.children]) {
      c.visible = !this.gizliKatlar.has(c.userData.kat) && !tipler.has(c.userData.tip);
    }
  }

  // X sağa (kırmızı), Y derinliğe (yeşil), Z yukarı (mavi); çentik ve ızgara aralığı 1 m, yazılar cm.
  eksenleriKur(k) {
    this.temizle(this.eksenler);
    const bas = new THREE.Vector3(k.x0, k.z0, -k.y0);
    this.eksenler.position.copy(bas);
    this.izgara.position.set(bas.x, bas.y - 0.01, bas.z);
    const son = (a) => Math.max(Math.ceil((k.aralik?.[a]?.[1] ?? 500) / 100), 1) + 1; // m
    const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 0, -1), Z = new THREE.Vector3(0, 1, 0);
    const boy = { x: son('x'), y: son('y'), z: son('z') };

    // Koordinat düzlemleri: XY tabandaki ızgaradır, XZ ve YZ soluk çizilir
    const duzlem = (u, v, nu, nv) => {
      const n = [];
      for (let i = 0; i <= nu; i++) n.push(u.clone().multiplyScalar(i), u.clone().multiplyScalar(i).addScaledVector(v, nv));
      for (let i = 0; i <= nv; i++) n.push(v.clone().multiplyScalar(i), v.clone().multiplyScalar(i).addScaledVector(u, nu));
      const m = new THREE.LineBasicMaterial({ color: 0x8fa3bf, transparent: true, opacity: 0.16, depthWrite: false });
      this.eksenler.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(n), m));
    };
    duzlem(X, Z, boy.x, boy.z);
    duzlem(Y, Z, boy.y, boy.z);

    // Eksen çizgisi binanın içinde de görünsün diye derinlik sınaması yapılmaz
    const ustte = { depthTest: false, depthWrite: false, transparent: true };
    for (const [ad, yon, centik, n, renk] of [['X', X, Y, boy.x, 0xff6b6b], ['Y', Y, X, boy.y, 0x69db7c], ['Z', Z, X, boy.z, 0x74a9ff]]) {
      const p = [new THREE.Vector3(), yon.clone().multiplyScalar(n)];
      for (let i = 1; i < n; i++) {
        const o = yon.clone().multiplyScalar(i);
        p.push(o, o.clone().addScaledVector(centik, -0.2));
      }
      const cizgi = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(p), new THREE.LineBasicMaterial({ color: renk, ...ustte }));
      const uc = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.45, 12), new THREE.MeshBasicMaterial({ color: renk, ...ustte }));
      uc.position.copy(yon).multiplyScalar(n);
      uc.quaternion.setFromUnitVectors(Z, yon);
      cizgi.renderOrder = uc.renderOrder = 10;
      this.eksenler.add(cizgi, uc);
      const adim = [1, 2, 5, 10, 20, 50].find((a) => n / a <= 6.5) ?? 100;
      for (let i = adim; i < n - 0.4 * adim; i += adim) {
        this.yazi(`${i * 100}`, renk, yon.clone().multiplyScalar(i).addScaledVector(centik, -0.65), 0.028);
      }
      this.yazi(ad, renk, yon.clone().multiplyScalar(n + 0.7), 0.045);
    }
    this.yazi('0', 0xffffff, new THREE.Vector3(-0.4, -0.2, 0.4), 0.028);
  }

  // Ekranda hep aynı boyda duran yazı
  yazi(metin, renk, konum, boy, grup = this.eksenler) {
    const t = document.createElement('canvas');
    const c = t.getContext('2d');
    const yaziTipi = '600 48px Arial, sans-serif';
    c.font = yaziTipi;
    t.width = Math.ceil(c.measureText(metin).width) + 16;
    t.height = 64;
    c.font = yaziTipi;
    c.textBaseline = 'middle';
    c.lineWidth = 8;
    c.strokeStyle = '#1e2127';
    c.strokeText(metin, 8, 34);
    c.fillStyle = `#${renk.toString(16).padStart(6, '0')}`;
    c.fillText(metin, 8, 34);
    const doku = new THREE.CanvasTexture(t);
    doku.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: doku, sizeAttenuation: false, depthTest: false, depthWrite: false }));
    s.scale.set(boy * t.width / t.height, boy, 1);
    s.position.copy(konum);
    s.renderOrder = 11;
    grup.add(s);
  }

  tuglaGoster(acik) {
    this.tuglaAcik.value = acik ? 1 : 0;
  }

  // Vaziyet planından okunan parsel, yol, kenar boyları (m) ve kuzey oku; kesitten ve sığdırmadan etkilenmez
  arsayiKur(a, z) {
    this.temizle(this.arsa);
    this.komsu = null;
    if (!a) return;
    const yer = ([x, y], h = 0) => new THREE.Vector3(x, z + h, -y);
    const alan = (halka, renk, opaklik, h) => {
      const geo = new THREE.ShapeGeometry(new THREE.Shape(halka.map(([x, y]) => new THREE.Vector2(x, y)))).rotateX(-Math.PI / 2).translate(0, z + h, 0);
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: renk, transparent: true, opacity: opaklik, side: THREE.DoubleSide, depthWrite: false }));
      this.arsa.add(m);
    };
    alan(a.sinir, 0x5f8f4e, 0.28, 0.004);
    if (a.cevre) this.cevreyiKur(a.cevre, z);
    this.arsa.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(a.sinir.map((n) => yer(n, 0.02))), new THREE.LineBasicMaterial({ color: 0xffd43b })));
    a.sinir.forEach((p, i) => {
      const q = a.sinir[(i + 1) % a.sinir.length], b = Math.hypot(q[0] - p[0], q[1] - p[1]), n = [(q[1] - p[1]) / b, (p[0] - q[0]) / b]; // n: dışarı
      this.yazi(`${b.toFixed(2).replace('.', ',')} m`, 0xffd43b, yer([(p[0] + q[0]) / 2 + n[0] * 0.7, (p[1] + q[1]) / 2 + n[1] * 0.7]), 0.026, this.arsa);
      if (a.yol?.kenar !== i) return;
      const u = [(q[0] - p[0]) / b, (q[1] - p[1]) / b], k = (s, t) => [p[0] + u[0] * s + n[0] * t, p[1] + u[1] * s + n[1] * t], w = a.yol.genislik;
      alan([k(-15, 0), k(b + 15, 0), k(b + 15, w), k(-15, w)], 0x6c7077, 0.45, 0.002);
      this.yazi('YOL', 0xd5d9df, yer(k(b / 2, w / 2)), 0.032, this.arsa);
    });
    const r = a.kuzey * Math.PI / 180, yon = [Math.cos(r), Math.sin(r)], xs = a.sinir.map((n) => n[0]), ys = a.sinir.map((n) => n[1]);
    const o = [Math.max(...xs) + 4, Math.max(...ys) + 2], uc = [o[0] + yon[0] * 3, o[1] + yon[1] * 3];
    this.arsa.add(new THREE.ArrowHelper(new THREE.Vector3(yon[0], 0, -yon[1]), yer(o, 0.05), 3, 0xff6b6b, 0.9, 0.5));
    this.yazi('K', 0xff6b6b, yer([uc[0] + yon[0] * 0.7, uc[1] + yon[1] * 0.7], 0.05), 0.045, this.arsa);
  }

  // Komşu binalar, yollar ve deniz (OpenStreetMap)
  cevreyiKur(c, z) {
    const sekil = (p) => { const s = new THREE.Shape(p.dis.map(([x, y]) => new THREE.Vector2(x, y))); for (const d of p.delikler) s.holes.push(new THREE.Path(d.map(([x, y]) => new THREE.Vector2(x, y)))); return s; };
    const duz = (liste, renk, opaklik, h) => {
      if (liste.length) this.arsa.add(new THREE.Mesh(new THREE.ShapeGeometry(liste.map(sekil)).rotateX(-Math.PI / 2).translate(0, z + h, 0), new THREE.MeshBasicMaterial({ color: renk, transparent: true, opacity: opaklik, side: THREE.DoubleSide, depthWrite: false })));
    };
    duz(c.deniz, 0x2f7fb8, 0.55, 0.01);
    duz(c.yollar, 0x8b9097, 0.35, 0.03);
    this.komsu = { grup: new THREE.Group(), binalar: c.binalar, z };
    this.arsa.add(this.komsu.grup);
    this.komsulariKur();
  }

  // Komşu binaların yükseklikleri ve elle eklenenler (komsu3d.js)
  komsuBoylari(boylar) {
    if (boylar === this.komsuBoy) return;
    this.komsuBoy = boylar;
    if (this.komsu) this.komsulariKur();
  }

  komsulariKur() {
    const { grup, binalar, z } = this.komsu;
    this.temizle(grup);
    const parcalar = komsuListesi(binalar, this.komsuBoy).map((b) => planGeometrisi({ ...b, z0: z, z1: z + b.h }));
    if (!parcalar.length) return;
    const geo = mergeGeometries(parcalar);
    grup.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xaab0b8, transparent: true, opacity: 0.45, roughness: 1, depthWrite: false })),
      new THREE.LineSegments(new THREE.EdgesGeometry(geo, 20), new THREE.LineBasicMaterial({ color: 0x59606a, transparent: true, opacity: 0.5 })));
  }

  arsayiGoster(gorunur) {
    this.arsa.visible = gorunur;
  }

  eksenleriGoster(gorunur) {
    this.eksenler.visible = gorunur;
  }

  // Görünen (kesilmiş, gizlenmemiş) kısmı ekrana sığdırır. ust: X sağa Y yukarı; on: X sağa Z yukarı; yan: Y sağa Z yukarı;
  // arka: Y sınırının kestiği yüz
  bakis(ad) {
    const kutu = new THREE.Box3();
    for (const c of this.grup.children) if (c.visible) kutu.expandByObject(c);
    if (kutu.isEmpty()) return;
    const yon = new THREE.Vector3(...({ ust: [0, 1, 0.0001], on: [0, 0, 1], yan: [1, 0, 0], arka: [0, 0, -1] }[ad] ?? [0.45, 0.5, 1])).normalize();
    const merkez = kutu.getCenter(new THREE.Vector3());
    const goz = new THREE.Matrix4().lookAt(yon, new THREE.Vector3(), new THREE.Vector3(0, 1, 0)).invert();
    const tan = Math.tan(THREE.MathUtils.degToRad(this.kamera.fov / 2));
    let uzaklik = 1;
    for (const x of [kutu.min.x, kutu.max.x]) for (const y of [kutu.min.y, kutu.max.y]) for (const z of [kutu.min.z, kutu.max.z]) {
      const p = new THREE.Vector3(x, y, z).sub(merkez).applyMatrix4(goz);
      uzaklik = Math.max(uzaklik, p.z + 1.12 * Math.max(Math.abs(p.y) / tan, Math.abs(p.x) / (tan * this.kamera.aspect)));
    }
    this.kontrol.target.copy(merkez);
    this.kamera.position.copy(merkez).addScaledVector(yon, uzaklik);
    this.kontrol.update();
  }

  sigdir() {
    const kutu = new THREE.Box3().setFromObject(this.grup);
    if (kutu.isEmpty()) return;
    this.sigdirBekliyor = !this.kap.clientWidth || !this.kap.clientHeight;
    const merkez = kutu.getCenter(new THREE.Vector3());
    const boyut = kutu.getSize(new THREE.Vector3()).length();
    this.bakis('3b');
    this.kamera.near = boyut / 500;
    this.kamera.far = boyut * 50;
    this.kamera.updateProjectionMatrix();
    const g = this.gunes;
    g.position.set(merkez.x + boyut, boyut * 1.5, merkez.z + boyut * 0.6);
    g.target.position.copy(merkez);
    g.target.updateMatrixWorld();
    const c = g.shadow.camera;
    c.left = c.bottom = -boyut; c.right = c.top = boyut; c.far = boyut * 5;
    c.updateProjectionMatrix();
  }

  yokEt() {
    this.calisiyor = false;
    this.gozlem.disconnect();
    this.temizle();
    this.temizle(this.vurguGrubu);
    this.temizle(this.eksenler);
    this.temizle(this.arsa);
    this.ciz.dispose();
    this.ciz.domElement.remove();
  }
}

window.insaat3d = {
  olustur: (kap) => new Goruntuleyici(kap),
};
