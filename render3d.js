// Oda içi ve dış cephe gerçekçi görüntüsü: ekran kartında ışın izleme (WebGL2). Flutter web window.insaatRender üzerinden çağırır.
// Görüntü örnek örnek birikir, gösterilirken grenden arındırılır. Bütün hesap bu bilgisayarda yapılır.
import * as THREE from 'three';
import { BVHShaderGLSL, FloatVertexAttributeTexture, MeshBVH, MeshBVHUniformStruct, SAH } from 'three-mesh-bvh';
import { kesitGeometrisi, planGeometrisi } from './geometri3d.js';
import { mobilyaParcalari } from './mobilya3d.js?v=6';
import { cevreParcalari, komsuParcalari } from './cevre3d.js?v=5';
import { gezintiSayfasi, indir, muzikOku, videoYazici, zipYap } from './dosya3d.js?v=4';

const MALZEME = ['duvar', 'tavan', 'parke', 'yer_fayansi', 'duvar_fayansi', 'tezgah_fayansi', 'supurgelik', 'kapi', 'dograma', 'metal', 'mermer', 'sap',
  // mobilya (mobilya3d.js)
  'kumas', 'carsaf', 'ortu', 'ahsap', 'dolap', 'koyu', 'tas', 'celik', 'krom', 'porselen', 'ayna', 'cam_siyah',
  // dış cephe
  'cephe', 'cati', 'cam', 'cevre', 'subasman', 'isik',
  'hali', 'yaprak',
  // mutfak adası
  'opal', 'calacatta', 'pirinc', 'ceviz',
  // süsler, lambalar ve cam eşya
  'abajur', 'led', 'cam_esya', 'tul', 'perde', 'tablo',
  // dış çevre (cevre3d.js)
  'yol', 'araba', 'asfalt', 'cam_kenar', 'komsu'];
const PENCERE = 8; // gökyüzü ışığı doğrudan örneklenen en çok cam sayısı
const LAMBA = 48; // yanan en çok lamba: tavan panelleri ve eşya lambaları birlikte
const ONIZLEME_ORNEK = 160;
const DURAN_PIKSEL = 620e3, HAREKET_PIKSEL = [60e3, 90e3, 150e3, 250e3]; // kamera oynarken izlenen ışığın boyu: ekran kartının yetiştiği en büyüğü seçilir
const SEVIYE = { 1: { piksel: 900e3, kat: 1 }, 2: { piksel: DURAN_PIKSEL, kat: 1, hareket: 1, ornek: ONIZLEME_ORNEK }, 3: { piksel: 1.6e6, kat: 2, hareket: 2.5, ornek: 400 } }; // ön izlemenin grafik seviyesi; kat: ekranın piksel yoğunluğundan en çok ne kadarı kullanılır
const GOLGE_BOY = 2048, SADE_KARE = 32; // sade çizimde güneşin gölge haritası; kamera durunca kenarlar bu kadar karede yumuşar
const DURMA = 180; // ms: kamera bu kadar oynamazsa durmuş sayılır
const YETER = 8; // duran karede bu kadar örnek birikince hızlı kareden ona geçilir
const KAPI = 24; // kesintisiz gezide açılan en çok kapı
const VIDEO_HIZ = 24; // saniyedeki kare; render_oda.dart geziHizi ile aynı olmalı
// Hızlı ön izlemenin düz renkleri; duvar, parke, fayans, kumaş ve dolap kullanıcının seçiminden gelir
const DUZ_RENK = { tavan: '#f2f1ee', duvar_fayansi: '#e4e6e3', tezgah_fayansi: '#e6e8e4', supurgelik: '#f0efec', kapi: '#a9805a', dograma: '#33363a', metal: '#b9bcc0', mermer: '#e2ded8', sap: '#aaa69e',
  carsaf: '#f3f1ec', ortu: '#a9a59c', ahsap: '#9b7450', koyu: '#3a3a3c', tas: '#cfcac2', celik: '#a9adb0', krom: '#c6cacd', porselen: '#f6f6f4', ayna: '#b9cdd6', cam_siyah: '#1d1f22', cephe: '#ecebe6', cati: '#5a5e62',
  subasman: '#a5a49f', hali: '#b7aa98', yaprak: '#5f7d4a', opal: '#f4efe4', calacatta: '#ece9e4', pirinc: '#b8955a', ceviz: '#6d4a32', isik: '#ffffff',
  abajur: '#e8dcc4', led: '#ffffff', tul: '#f3f2ee', perde: '#cfc6b6', tablo: '#a8917c', yol: '#b4aea4', araba: '#39424d', asfalt: '#55565a', cam_kenar: '#7fae9f', komsu: '#d3cfc6' };
const GIRIS_SURESI = 3.5, KAPANIS_SURESI = 4; // videonun yazıları (sn); sunum_duzenleyici.dart'ta da yazar
const KAYNAK = '© OpenStreetMap katkıcıları'; // gerçek çevre görünen görüntülere yazılır (ODbL)
const GECMIS = 96; // videoda bir pikselin önceki karelerden taşıdığı en çok örnek

const TEPE = /* glsl */`
out vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// Açılan kapı kanadı. Kendi eksenleri: x menteşeden dışarı, y yukarı, z kalınlık
const KAPI_ORTAK = /* glsl */`
uniform int kapiSayisi;
uniform vec4 kapiYer[${KAPI}], kapiOlcu[${KAPI}]; // menteşenin altı + genişlik; yükseklik, kalınlık
uniform vec4 kapiAci[${KAPI}], kapiEski[${KAPI}]; // cos, sin: şimdiki açı ve kapalı açı; eski: önceki karedeki açı
vec3 kapiya(vec3 v, vec2 a) { return vec3(v.x * a.x - v.z * a.y, v.y, -v.x * a.y - v.z * a.x); }
vec3 kapidan(vec3 v, vec2 a) { return vec3(v.x * a.x - v.z * a.y, v.y, -v.x * a.y - v.z * a.x); }
`;
// Yüzeyin önceki karedeki yeri: kapı kanadındaysa kanatla birlikte döner
const KAPI_ESKI = /* glsl */`
void eskiYer(inout vec3 P, inout vec3 n) {
  for (int i = 0; i < kapiSayisi; i++) {
    vec3 q = kapiya(P - kapiYer[i].xyz, kapiAci[i].xy);
    if (q.x < -0.012 || q.x > kapiYer[i].w + 0.012 || q.y < -0.012 || q.y > kapiOlcu[i].x + 0.012 || abs(q.z) > 0.08) continue; // kol dahil
    n = kapidan(kapiya(n, kapiAci[i].xy), kapiEski[i].xy);
    P = kapiYer[i].xyz + kapidan(q, kapiEski[i].xy);
    return;
  }
}
`;

// Yüzeyler, gökyüzü ve lamba: ışın izleyici ile hareketteki hızlı çizim (HIZLI) aynısını kullanır
const YUZEYLER = /* glsl */`
precision highp float; precision highp int; precision highp sampler2D; precision highp usampler2D; precision highp isampler2D;
${BVHShaderGLSL.common_functions}
${BVHShaderGLSL.bvh_struct_definitions}
${BVHShaderGLSL.bvh_ray_functions}
layout(location = 0) out vec4 oIsik;   // yüzey rengine bölünmüş ışık
layout(location = 1) out vec4 oRenk;   // yüzey rengi, uzaklık
layout(location = 2) out vec4 oNormal; // gökyüzü ve lamba: 0

uniform BVH bvh;
uniform sampler2D malzemeler, normaller, eskiIsik, eskiRenk, eskiNormal;
uniform vec2 boyut, tanGoz;
uniform float kayma; // dış cephede düşey çizgiler eğilmesin: kamera yatay kalır, görüntü kaydırılır
uniform mat3 kameraYon;
uniform vec3 kameraYer;
uniform int ornek, tohum, pencereSayisi, sekme, sade; // sade: kamera oynuyor; ince derz ve piksel içi kayma küçük karede leke olur
uniform vec3 pKose[${PENCERE}], pU[${PENCERE}], pV[${PENCERE}];
uniform vec3 lKose, lU, lV, lIsik;
uniform vec3 gunesYon, gunesIsik, gokUst, gokUfuk;
uniform float disZemin;
uniform sampler2D deniz; // plandaki deniz payı: 0,5 kıyı çizgisi; kenarın dışında son değer sürer
uniform vec3 denizYer;   // haritanın ortası (x, z) ve yarı boyu; 0: deniz yok
uniform int panorama;
// Oda oda malzeme: noktanın odası plan haritasından (katlar alt alta), malzemesi veri dokusunun satırından okunur; 0: odasız yer, bütün evin seçimi
uniform sampler2D odaHarita, odaVeri, yuzVeri;
uniform usampler2D yuzHarita; // göz başına dört yöne (+x, −x, +y, −y) bakan duvar yüzünün yuzVeri'deki sırası; 0: kendi rengi yok
uniform vec3 haritaYer; // sol alt köşe, göz boyu
uniform int haritaBoy, haritaKat;
uniform float katKot[8];
#ifdef DIS
uniform vec3 cepheRenk, catiRenk, lambaIsik, kaplamaRenk;
uniform vec2 kaplamaKot; // kaplamanın başladığı ve bittiği kot
uniform int kiremit, tasZemin, catiEksen, kaplama; // kaplama: yüz deseni + 1 (yuzVeri gibi), 0: boya
#endif
// Satır başına bir lamba: (0) yeri, a: ağırlığı, eksiyse aşağı bakan 60 × 60 cm tavan paneli; (1) ışık şiddeti, a: eşya lambasının yarıçapı; (2) çizgi lambanın yarı boyu
uniform sampler2D lambalar;
uniform int lambaSayisi, isikli; // isikli: 1 eşya lambaları, 2 dolap altı şeritleri yanıyor
#ifdef GEZI
${KAPI_ORTAK}
uniform int icerde;
#endif

const float PI_ = 3.14159265;
float kivrim = 1.0; // perdede pilenin dibi koyu: köşe normalinin boyunda taşınır
uint durum;
float rast() {
  durum = durum * 747796405u + 2891336453u;
  uint k = ((durum >> ((durum >> 28u) + 4u)) ^ durum) * 277803737u;
  return float((k >> 22u) ^ k) / 4294967296.0;
}
vec2 rast2() { float a = rast(); return vec2(a, rast()); }

float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float gurultu(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
float bulut(vec2 p) { return 0.5 * gurultu(p) + 0.25 * gurultu(p * 2.03 + 7.1) + 0.15 * gurultu(p * 4.1 + 3.7) + 0.1 * gurultu(p * 8.3); }

// Derzli karo: a = karo ölçüsü (m), derz genişliği; dönen x: derz mi, yzw kullanılmaz
float derz(vec2 k, vec2 a, float g) { if (sade == 1) return 0.0; vec2 u = min(fract(k / a), 1.0 - fract(k / a)) * a; return step(min(u.x, u.y), g * 0.5); }

int odaNo(vec3 p) {
  ivec2 g = ivec2(floor((vec2(p.x, -p.z) - haritaYer.xy) / haritaYer.z));
  if (g.x < 0 || g.y < 0 || g.x >= textureSize(odaHarita, 0).x || g.y >= haritaBoy) return 0;
  int kat = 0;
  for (int i = 1; i < haritaKat; i++) if (p.y > katKot[i] - 0.3) kat = i;
  return int(texelFetch(odaHarita, ivec2(g.x, g.y + kat * haritaBoy), 0).r * 255.0 + 0.5);
}
// Yüzün rengi ve deseni. Yüzler burada döngüyle aranmaz: sürücünün derlemesi dakikalar sürüyordu
vec4 yuzNo(vec3 p, vec3 n) {
  ivec2 g = ivec2(floor((vec2(p.x, -p.z) - haritaYer.xy) / haritaYer.z)), b = textureSize(yuzHarita, 0);
  if (g.x < 0 || g.y < 0 || g.x >= b.x || g.y >= haritaBoy) return vec4(0.0);
  int kat = 0;
  for (int i = 1; i < haritaKat; i++) if (p.y > katKot[i] - 0.3) kat = i;
  uvec4 y = texelFetch(yuzHarita, ivec2(g.x, g.y + kat * haritaBoy), 0);
  uint i = abs(n.x) > abs(n.z) ? (n.x > 0.0 ? y.x : y.y) : (n.z < 0.0 ? y.z : y.w);
  return texelFetch(yuzVeri, ivec2(0, int(i)), 0);
}

// Karo kaplama. a: karo ölçüsü, desen 0 taş, 1 mermer, 2 ahşap görünümlü, 3 beton
void karo(vec2 k, vec3 taban, vec2 a, int desen, float g, out vec3 renk, out float f0, out float puruz) {
  if (desen == 2) k.x += a.x * h21(vec2(floor(k.y / a.y), 3.0));
  else if (a.y < 0.11) k.x += 0.5 * a.x * mod(floor(k.y / a.y), 2.0);
  float ton = h21(floor(k / a) + 5.0);
  vec2 q = desen == 2 ? vec2(k.x * 1.6 + ton * 31.0, k.y * 26.0 + ton * 17.0) : k * 2.2 + ton * 40.0;
  float b = bulut(q), dm = abs(bulut(k * 1.3 + ton * 23.0 + 2.0 * b) - 0.5);
  f0 = 0.045; puruz = 0.07;
  if (desen == 0) renk = taban * (0.93 + 0.05 * ton + 0.08 * b) * mix(0.90, 1.0, smoothstep(0.0, 0.05, dm));
  else if (desen == 1) { renk = taban * (0.97 + 0.06 * b) * mix(vec3(0.50, 0.48, 0.46), vec3(1.0), smoothstep(0.0, 0.035, dm) * 0.8 + 0.2); puruz = 0.05; }
  else if (desen == 2) { renk = taban * (0.80 + 0.24 * ton) * (0.72 + 0.46 * b); f0 = 0.04; puruz = 0.24; }
  else { renk = taban * (0.80 + 0.03 * ton + 0.34 * b) * mix(0.94, 1.0, smoothstep(0.0, 0.12, dm)); f0 = 0.04; puruz = 0.4; }
  if (derz(k, a, g) > 0.5) { renk = taban * 0.62; f0 = 0.0; }
}

// Kıyıdan ne kadar içeride: 0 kara, 0–1 kumsal, 1 su
float denizPay(vec2 xz) {
  if (denizYer.z <= 0.0) return 0.0;
  return smoothstep(0.22, 0.5, texture(deniz, (xz - denizYer.xy) / denizYer.z * 0.5 + 0.5).r);
}
const vec3 SU = vec3(0.022, 0.085, 0.115), KUM = vec3(0.50, 0.43, 0.32);

// Yüzey rengi, parlaklık (dik yansıma) ve pürüz
void yuzey(int m, vec3 p, vec3 n, out vec3 renk, out float f0, out float puruz) {
  f0 = 0.0; puruz = 1.0; renk = vec3(0.8);
  bool yatay = abs(n.y) > 0.5;
  int oda = m == 0 || (m > 1 && m < 6) || m == 12 || m == 14 || m == 16 || m == 30 || m == 40 ? odaNo(p + n * 0.08) : 0;
#define V(i) texelFetch(odaVeri, ivec2(i, oda), 0)
  vec4 dv = V(0);
  vec3 kumasRenk = m == 12 || m == 14 || m == 30 ? V(7).rgb : vec3(0.0);
  vec2 k = yatay ? vec2(p.x, -p.z) : vec2(dot(p.xz, normalize(vec2(-n.z, n.x) + 1e-6)), p.y - dv.a);
  if (m == 2 || m == 3) { float a = V(3).a; k = vec2(k.x * cos(a) + k.y * sin(a), k.y * cos(a) - k.x * sin(a)); } // odanın uzun kenarı boyunca
#ifdef DIS
  if (m == 0 || m == 24) {
#else
  if (m == 0) {
#endif
    renk = dv.rgb;
    vec4 vr = vec4(0.0);
    if (m == 0) vr = yuzNo(p + n * 0.025, n); // kendi rengi verilen yüz; a: desen + 1
#ifdef DIS
    else {
      renk = cepheRenk * (0.965 + 0.05 * gurultu(k * 55.0) + 0.03 * bulut(k * 0.9));
      if (kaplama > 0 && !yatay && p.y > kaplamaKot.x && p.y < kaplamaKot.y) vr = vec4(kaplamaRenk, float(kaplama));
    }
#endif
    if (vr.a > 0.5) {
      renk = vr.rgb;
      if (vr.a > 4.5) { // ahşap panel: 60 cm'lik düşey levhalar, ince fuga
        float s = floor(k.x / 0.6), t = h21(vec2(s, 9.0));
        vec2 q = vec2(k.y * 0.9 + t * 31.0, k.x * 17.0 + t * 7.0);
        renk *= (0.86 + 0.16 * t) * (0.66 + 0.58 * bulut(q + vec2(0.0, 1.8 * bulut(vec2(k.y * 1.3 + t * 5.0, k.x * 3.0)))));
        f0 = 0.035; puruz = 0.3;
        if (sade == 0 && abs(fract(k.x / 0.6 + 0.5) - 0.5) * 0.6 < 0.002) { renk = vr.rgb * 0.15; f0 = 0.0; }
      } else
      if (vr.a > 3.5) { // taş kaplama: boyları değişen sıralar
        float s = floor(k.y / 0.15), u = 0.32 + 0.25 * h21(vec2(s, 1.0));
        vec2 q = vec2(k.x + h21(vec2(s, 7.0)), k.y), c = vec2(u, 0.15);
        renk *= (0.66 + 0.45 * h21(floor(q / c) + 3.0)) * (0.80 + 0.4 * bulut(q * 9.0));
        if (derz(q, c, 0.006) > 0.5) renk = vr.rgb * 0.3;
      } else if (vr.a > 2.5) { // tuğla
        vec2 c = vec2(0.22, 0.072), q = vec2(k.x + 0.11 * mod(floor(k.y / 0.072), 2.0), k.y);
        renk *= (0.72 + 0.42 * h21(floor(q / c) + 3.0)) * (0.86 + 0.28 * bulut(q * 26.0));
        if (derz(q, c, 0.011) > 0.5) renk = vec3(0.60, 0.58, 0.54);
      } else if (vr.a > 1.5) { // düşey ahşap çıta
        float s = floor(k.x / 0.045), u = fract(k.x / 0.045);
        renk *= (0.78 + 0.22 * h21(vec2(s, 5.0))) * (0.70 + 0.55 * bulut(vec2(k.y * 1.6 + s * 7.0, k.x * 60.0)));
        renk *= u < 0.27 ? 0.10 : 0.86 + 0.14 * smoothstep(0.27, 0.36, u);
        if (u >= 0.27) { f0 = 0.035; puruz = 0.32; }
      }
    }
  }
  else if (m == 1) renk = vec3(0.86);
  else if (m == 2) {
    vec2 q = k;
    float sira = floor(q.y / 0.19);
    q.x += h21(vec2(sira, 3.0)) * 1.3;
    float tahta = floor(q.x / 1.3);
    vec2 kim = vec2(tahta, sira);
    float ton = h21(kim + 11.0);
    vec2 d = vec2(q.x * 1.6 + ton * 31.0, q.y * 26.0 + ton * 17.0);
    float damar = bulut(d + vec2(0.0, 1.5 * bulut(vec2(q.x * 2.2 + ton * 9.0, q.y * 5.0))));
    float ince = gurultu(vec2(q.x * 9.0, q.y * 260.0));
    renk = V(3).rgb * (0.80 + 0.26 * ton) * (0.72 + 0.44 * damar) * (0.95 + 0.08 * ince);
    if (derz(q, vec2(1.3, 0.19), 0.0022) > 0.5) renk *= 0.35;
    f0 = 0.04; puruz = 0.22 + 0.10 * damar;
  } else if (m == 3 || m == 4) {
    vec4 c = V(m == 3 ? 4 : 6), a = V(5);
    karo(k, c.rgb, m == 3 ? a.xy : a.zw, int(c.a + 0.5), m == 3 ? 0.003 : 0.0025, renk, f0, puruz);
  } else if (m == 5) { // tezgâh arası şaşırtmalı
    vec2 a = vec2(0.2, 0.1);
    k.y -= 0.9;
    k.x += 0.1 * mod(floor(k.y / 0.1), 2.0);
    renk = vec3(0.84, 0.85, 0.83) * (0.95 + 0.05 * h21(floor(k / a) + 9.0));
    f0 = 0.045; puruz = 0.05;
    if (derz(k, a, 0.0025) > 0.5) { renk = vec3(0.58); f0 = 0.0; }
  } else if (m == 6) { renk = vec3(0.84); f0 = 0.03; puruz = 0.3; }
  else if (m == 7) {
    float d = bulut(vec2(k.x * 22.0, k.y * 1.4)) * (yatay ? 0.0 : 1.0);
    renk = vec3(0.50, 0.34, 0.21) * (0.80 + 0.40 * d); f0 = 0.035; puruz = 0.3;
  } else if (m == 8) { renk = vec3(0.07, 0.075, 0.08); f0 = 0.04; puruz = 0.3; }
  else if (m == 9) { renk = vec3(0.45); f0 = 0.35; puruz = 0.25; }
  else if (m == 10) {
    float b = bulut(p.xz * 3.0 + p.y), dm = abs(bulut(p.xz * 2.0 + 3.0 * b + p.y) - 0.5);
    renk = vec3(0.78, 0.76, 0.72) * mix(0.84, 1.0, smoothstep(0.0, 0.06, dm)); f0 = 0.04; puruz = 0.12;
  } else if (m == 11) renk = vec3(0.45) * (0.9 + 0.2 * bulut(k * 4.0));
  else if (m == 12) { // dokuma kumaş
    vec2 q = k * 420.0;
    renk = kumasRenk * (0.86 + 0.10 * sin(q.x) * sin(q.y) + 0.16 * bulut(k * 60.0));
  } else if (m == 13) renk = vec3(0.86, 0.85, 0.82);
  else if (m == 14) renk = mix(kumasRenk, vec3(0.75, 0.72, 0.67), 0.55) * (0.94 + 0.1 * bulut(k * 40.0));
  else if (m == 15) {
    vec2 q = yatay ? k : k.yx;
    float a = bulut(vec2(q.x * 2.0, q.y * 34.0) + 2.0 * bulut(q * 3.0));
    renk = vec3(0.55, 0.39, 0.25) * (0.72 + 0.5 * a); f0 = 0.035; puruz = 0.32;
  } else if (m == 16) { renk = V(8).rgb; f0 = 0.04; puruz = 0.25; }
  else if (m == 17) { renk = vec3(0.045); f0 = 0.035; puruz = 0.4; }
  else if (m == 18) {
    float a = bulut(p.xz * 5.0 + p.y), c = gurultu(p.xz * 260.0 + p.y * 200.0);
    renk = vec3(0.60, 0.59, 0.56) * (0.86 + 0.2 * a) * (0.88 + 0.2 * c); f0 = 0.045; puruz = 0.12;
  } else if (m == 19) { renk = vec3(0.42, 0.43, 0.44); f0 = 0.5; puruz = 0.28; }
  else if (m == 20) { renk = vec3(0.5); f0 = 0.72; puruz = 0.08; }
  else if (m == 21) { renk = vec3(0.86, 0.86, 0.85); f0 = 0.05; puruz = 0.05; }
  else if (m == 22) { renk = vec3(0.6); f0 = 0.93; puruz = 0.0; }
  else if (m == 23) { renk = vec3(0.012); f0 = 0.05; puruz = 0.04; }
  else if (m == 30) renk = mix(kumasRenk, vec3(0.80, 0.77, 0.70), step(0.5, fract((p.x - p.z) * 2.2)) * 0.5 + 0.25) * (0.82 + 0.3 * gurultu(k * 160.0));
  else if (m == 31) { renk = vec3(0.15, 0.27, 0.07) * (0.7 + 0.6 * bulut(p.xz * 14.0 + p.y * 9.0)); f0 = 0.03; puruz = 0.4; }
  else if (m == 32) { renk = vec3(0.86, 0.84, 0.79); f0 = 0.04; puruz = 0.1; }
  else if (m == 33) { // beyaz damarlı mermer: damarlar üç boyutta sürer, tabladan yan yüze kırılmadan iner
    vec2 q = vec2(0.92 * (p.x - p.y), 0.53 * (p.x + p.y) - 1.06 * p.z); // üç yüzde de aynı oranda: damar uzamaz
    float b = bulut(q * 1.7), kalin = abs(bulut(q * 1.1 + 2.2 * b) - 0.5), ince = abs(bulut(q * 2.9 + 3.0 * b + 7.0) - 0.5);
    renk = vec3(0.87, 0.86, 0.84) * (0.95 + 0.07 * b);
    renk = mix(vec3(0.46, 0.44, 0.42), renk, smoothstep(0.0, 0.045, kalin) * 0.75 + 0.25);
    renk = mix(vec3(0.62, 0.50, 0.34), renk, smoothstep(0.0, 0.014, ince) * 0.55 + 0.45);
    f0 = 0.045; puruz = 0.05;
  } else if (m == 34) { renk = vec3(0.50, 0.35, 0.15); f0 = 0.72; puruz = 0.2; }
  else if (m == 35) { // ceviz: damar düşey
    vec2 q = yatay ? k : k.yx;
    float a = bulut(vec2(q.x * 1.6, q.y * 30.0) + 2.0 * bulut(q * 2.5));
    renk = vec3(0.27, 0.155, 0.085) * (0.68 + 0.62 * a); f0 = 0.035; puruz = 0.3;
  }
  else if (m == 36) renk = vec3(0.84, 0.77, 0.66) * (0.93 + 0.07 * sin(k.x * 700.0) * sin(k.y * 700.0));
  else if (m == 37) renk = vec3(0.9);
  else if (m == 39) renk = vec3(0.93);
  else if (m == 40) renk = mix(V(7).rgb, vec3(0.80, 0.77, 0.71), 0.75) * (0.97 + 0.05 * gurultu(vec2((p.x + p.z) * 40.0, k.y * 3.0))) * clamp(kivrim, 0.0, 1.0); // dokunun yönü pileyle dönmez
  else if (m == 41) { // soyut resim: üst üste binen boya alanları
    vec2 q = k * 2.3 + vec2(0.0, 0.7 * bulut(k * 1.7));
    float a = bulut(q + 3.0), b = bulut(q * 1.6 + 19.0), c = gurultu(vec2(k.x * 6.0, k.y * 160.0));
    renk = mix(vec3(0.80, 0.74, 0.64), vec3(0.10, 0.19, 0.27), smoothstep(0.50, 0.54, a));
    renk = mix(renk, vec3(0.62, 0.30, 0.16), smoothstep(0.55, 0.58, b));
    renk = mix(renk, vec3(0.70, 0.52, 0.24), smoothstep(0.018, 0.008, abs(a - 0.47)));
    renk *= 0.90 + 0.14 * c;
  } else if (m == 45) { renk = vec3(0.20, 0.42, 0.34); f0 = 0.05; puruz = 0.1; }
  else if (m == 44) renk = vec3(0.105, 0.105, 0.11) * (0.85 + 0.3 * gurultu(p.xz * 90.0)) * (0.92 + 0.16 * bulut(p.xz * 0.6));
  else if (m == 46) { // komşu bina: sade kütle, kat kat örnek pencere
    renk = yatay ? vec3(0.27, 0.175, 0.13) : vec3(0.60, 0.585, 0.55);
    if (!yatay) {
      vec2 c = vec2(fract(k.x / 3.4) * 3.4, fract((p.y - disZemin) / 3.0) * 3.0);
      if (c.x > 1.0 && c.x < 2.4 && c.y > 0.95 && c.y < 2.25) renk = vec3(0.20, 0.23, 0.26);
    }
  }
#ifdef DIS
  else if (m == 42) {
    vec2 a = vec2(0.6, 0.4), q = vec2(p.x + 0.3 * mod(floor(-p.z / a.y), 2.0), -p.z);
    renk = vec3(0.50, 0.47, 0.43) * (0.84 + 0.18 * h21(floor(q / a)) + 0.10 * bulut(q * 5.0)) * (1.0 - 0.5 * derz(q, a, 0.010));
  } else if (m == 43) { renk = vec3(0.035, 0.05, 0.075); f0 = 0.06; puruz = 0.05; }
  else if (m == 25) {
    vec2 c = catiEksen == 0 ? vec2(-p.z, p.x) : vec2(p.x, -p.z); // x: mahya boyunca, y: eğim boyunca
    if (kiremit == 1) {
      float s = floor(c.y / 0.33), u = fract(c.y / 0.33), v = abs(fract(c.x / 0.21 + 0.5 * mod(s, 2.0)) - 0.5);
      renk = catiRenk * (0.80 + 0.34 * h21(vec2(floor(c.x / 0.21 + 0.5 * mod(s, 2.0)), s))) * (0.62 + 0.38 * smoothstep(0.0, 0.18, min(u, 1.0 - u))) * (0.70 + 0.6 * v);
    } else {
      float v = min(fract(c.x / 0.45), 1.0 - fract(c.x / 0.45)) * 0.45;
      renk = catiRenk * (0.95 + 0.06 * bulut(c * 1.5)) * (v < 0.014 ? 1.5 : v < 0.035 ? 0.62 : 1.0); f0 = 0.05; puruz = 0.38;
    }
  } else if (m == 27) {
    float u = length(p.xz - kameraYer.xz), ince = 1.0 - smoothstep(6.0, 45.0, u);
    if (tasZemin == 1) {
      vec2 a = vec2(0.6, 0.3), q = vec2(p.x + 0.3 * mod(floor(-p.z / a.y), 2.0), -p.z);
      renk = vec3(0.46, 0.44, 0.41) * (0.86 + 0.16 * h21(floor(q / a)) + 0.10 * (gurultu(q * 70.0) - 0.5) * ince) * (1.0 - 0.45 * derz(q, a, 0.008) * ince);
    } else {
      renk = mix(vec3(0.10, 0.17, 0.045), vec3(0.20, 0.25, 0.075), bulut(p.xz * 0.45)) * (0.88 + 0.24 * bulut(p.xz * 3.1));
      renk *= 1.0 + ince * 0.8 * (gurultu(vec2(p.x * 95.0 + 9.0 * gurultu(p.xz * 12.0), p.z * 38.0)) - 0.5);
    }
    float su = denizPay(p.xz);
    if (su > 0.0) {
      renk = mix(renk, su < 0.98 ? KUM : SU * (0.85 + 0.3 * bulut(p.xz * 0.03)), smoothstep(0.0, 0.15, su));
      if (su >= 0.98) { f0 = 0.025; puruz = 0.42; }
    }
    if (su < 0.98) renk = mix(renk, 0.72 * gokUfuk / max(gokUfuk.x, max(gokUfuk.y, gokUfuk.z)), 1.0 - exp(-u / (denizYer.z > 0.0 ? 900.0 : 260.0)));
    if (tasZemin == 2) renk = vec3(0.70); // kesik evin altındaki düz zemin
  } else if (m == 28) renk = vec3(0.36, 0.355, 0.34) * (0.90 + 0.12 * gurultu(k * 40.0) + 0.08 * bulut(k * 1.3));
  if (tasZemin == 2 && n.y > 0.5 && (m == 0 || m == 24)) renk = vec3(0.86); // duvarların kesik üstü
#endif
}

// Gökyüzü; ufkun altı çevre zemini
vec3 gok(vec3 o, vec3 d) {
#ifdef DIS
  // Uzakta ağaç hattı, üstünde seyrek bulut
  float a = atan(d.z, d.x);
  if (d.y < 0.012 + 0.030 * bulut(vec2(a * 16.0, 3.0)) + 0.008 * gurultu(vec2(a * 160.0, 1.0)) && denizPay(o.xz + normalize(d.xz + 1e-6) * 3000.0) < 0.5) // denizin üstünde ufuk açıktır
    return mix(vec3(0.10, 0.14, 0.09) * (gunesIsik.x > 0.0 ? 3.2 : 0.25), gokUfuk, 0.38);
  vec3 g = mix(gokUfuk, gokUst, pow(max(d.y, 0.012), 0.45));
  vec2 b = d.xz / (d.y + 0.12) * 1.1;
  return mix(g, gokUfuk * 1.15, 0.65 * smoothstep(0.50, 0.78, bulut(b + 0.6 * bulut(b * 2.3) + 4.0)) * smoothstep(0.0, 0.2, d.y));
#endif
  if (d.y >= 0.0) return mix(gokUfuk, gokUst, pow(d.y, 0.45));
  float t = max(o.y - disZemin, 0.0) / max(-d.y, 1e-4);
  vec2 q = o.xz + d.xz * t;
  vec3 z = mix(vec3(0.20, 0.24, 0.12), vec3(0.28, 0.27, 0.20), bulut(q * 0.35)) * (0.85 + 0.3 * gurultu(q * 5.0));
  float su = denizPay(q);
  if (su > 0.0) z = mix(z, KUM, smoothstep(0.0, 0.15, su));
  vec3 e = z * (gunesIsik * max(gunesYon.y, 0.0) + gokUfuk * 2.6) / PI_;
  if (su >= 0.98) { // su yüzeyi gökyüzünü yansıtır
    float F = 0.03 + 0.72 * pow(1.0 + d.y, 5.0);
    e = mix(SU * 2.2 * gokUst, mix(gokUfuk, gokUst, 0.35), F);
  }
  return mix(e, gokUfuk * 0.8, 1.0 - exp(-t / 90.0));
}

// Dolaylı ışıkta bulut ve ağaç aranmaz: hesabı pahalı, ışığa etkisi görünmez
vec3 gokIsik(vec3 d) { return mix(gokUfuk, gokUst, pow(max(d.y, 0.0), 0.45)); }

// Yanan eşya lambasının görünen parlaklığı; değilse 0
vec3 parilti(int m) {
  if ((isikli & (m == 37 ? 2 : 1)) == 0) return vec3(0.0);
  return m == 32 ? vec3(5.0, 4.1, 3.0) : m == 36 ? vec3(2.9, 2.1, 1.25) : m == 37 ? vec3(8.0, 6.8, 5.0) : vec3(0.0);
}

float lamba(vec3 o, vec3 d) { // lambaya uzaklık; görünmüyorsa -1
  if (d.y <= 0.0 || lIsik.x <= 0.0) return -1.0;
  float t = (lKose.y - o.y) / d.y; if (t <= 0.0) return -1.0;
  vec3 q = o + d * t - lKose;
  float u = dot(q, lU) / dot(lU, lU), v = dot(q, lV) / dot(lV, lV);
  return u >= 0.0 && u <= 1.0 && v >= 0.0 && v <= 1.0 ? t : -1.0;
}
`;

const IZLE = /* glsl */`
${YUZEYLER}
// n: üçgenin düzlemi (ışın başlangıcı bundan kaydırılır); ns: köşelerden yumuşatılmış normal (gölgeleme)
bool kesis(vec3 o, vec3 d, out vec3 n, out vec3 ns, out int m, out float t) {
  uvec4 yuz = uvec4(0u); vec3 bar = vec3(0.0); float yan = 1.0;
  n = ns = vec3(0.0); t = 0.0; m = 0;
  if (!bvhIntersectFirstHit(bvh, o, d, yuz, n, bar, yan, t)) return false;
  m = int(texelFetch1D(malzemeler, yuz.x).r + 0.5);
  n = normalize(n);
  if (dot(n, d) > 0.0) n = -n;
  ns = textureSampleBarycoord(normaller, bar, yuz.xyz).xyz;
  kivrim = length(ns);
  ns = dot(ns, ns) > 0.01 ? normalize(ns) : n;
  if (dot(ns, n) < 0.0) ns = -ns;
  if (dot(ns, d) > -0.01) ns = n;
  return true;
}
// [uzak] mesafeye kadar engel var mı: en yakını aranmaz, ilk çarpmada durur
bool acik(vec3 o, vec3 d, float uzak) {
  uint yigin[BVH_STACK_DEPTH]; int ust = 0; yigin[0] = 0u;
  while (ust > -1 && ust < BVH_STACK_DEPTH) {
    uint i = yigin[ust--]; float b;
    if (!intersectsBVHNodeBounds(o, d, bvh.bvhBounds, i, b) || b > uzak) continue;
    uvec2 k = uTexelFetch1D(bvh.bvhContents, i).xy;
    if (bool(k.x & 0xffff0000u)) {
      for (uint j = k.y, son = k.y + (k.x & 0xffffu); j < son; j++) {
        uvec3 u = uTexelFetch1D(bvh.index, j).xyz;
        vec3 br, n; float t, yan;
        if (intersectsTriangle(o, d, texelFetch1D(bvh.position, u.x).rgb, texelFetch1D(bvh.position, u.y).rgb,
            texelFetch1D(bvh.position, u.z).rgb, br, n, t, yan) && t < uzak) {
          float m = texelFetch1D(malzemeler, u.x).r;
          if (m != 26.0 && m != 38.0 && m != 39.0) return false; // cam ve tül gölge yapmaz
        }
      }
    } else {
      bool sol = d[k.x & 0xffffu] >= 0.0;
      yigin[++ust] = sol ? k.y : i + 1u;
      yigin[++ust] = sol ? i + 1u : k.y;
    }
  }
  return true;
}

// d yönünün camlardan örneklenme olasılığı (katı açı)
float pencereOlasiligi(vec3 o, vec3 d) {
  float top = 0.0;
  for (int i = 0; i < pencereSayisi; i++) {
    vec3 c = cross(pU[i], pV[i]); float a = length(c); c /= a;
    float dn = dot(d, c); if (abs(dn) < 1e-4) continue;
    float t = dot(pKose[i] - o, c) / dn; if (t <= 0.0) continue;
    vec3 q = o + d * t - pKose[i];
    float u = dot(q, pU[i]) / dot(pU[i], pU[i]), v = dot(q, pV[i]) / dot(pV[i], pV[i]);
    if (u >= 0.0 && u <= 1.0 && v >= 0.0 && v <= 1.0) top += t * t / (abs(dn) * a);
  }
  return top / float(max(pencereSayisi, 1));
}

vec3 yarimKure(vec3 n) {
  vec2 r = rast2(); float f = 2.0 * PI_ * r.x, z = 1.0 - 2.0 * r.y, s = sqrt(max(0.0, 1.0 - z * z));
  return normalize(n + vec3(s * cos(f), s * sin(f), z) * 0.9999);
}

vec3 izle(vec3 o, vec3 d, out vec3 ilkRenk, out vec3 ilkNormal, out float ilkUzak) {
  vec3 L = vec3(0.0), T = vec3(1.0);
  ilkRenk = vec3(1.0); ilkNormal = vec3(0.0); ilkUzak = 1e4;
  bool ayna = true, ilk = true; float olas = 0.0, yol = 0.0;
  vec3 aynaN = vec3(0.0);
  int cam = 0;
  bool geri = false; vec3 gO = vec3(0.0), gD = vec3(0.0), gT = vec3(0.0); // camdaki yansıma: önce arkasındaki yüzey kaydedilir, sonra yansıyan yola dönülür
  for (int b = 0; b < sekme; b++) {
    vec3 duz, n; int m; float t;
    bool var = kesis(o, d, duz, n, m, t);
#ifdef DIS
    float tz = d.y < -1e-5 ? (disZemin - o.y) / d.y : -1.0; // sonsuz çevre zemini
    if (tz > 0.0 && (!var || tz < t)) { var = true; t = tz; m = 27; duz = n = vec3(0.0, 1.0, 0.0); }
    if (var && m == 29) { if (ayna) L += T * (ilk ? min(lambaIsik, vec3(8.0)) : lambaIsik); break; }
#ifdef GEZI
    // İçeriden bakınca cam yok sayılır, dışarısı kısılır: ışık odadaki göze göredir
    if (var && m == 26 && ilk && icerde == 1) { yol += t; o = o + d * t - duz * 0.0015; if (cam == 0) T *= 0.35; if (cam++ < 4) b--; continue; } // camın iki yüzü sekmeden sayılmaz
#endif
    if (var && m == 26) { // ince cam: bir kısmı yansır, kalanı geçer
      float F = 0.055 + 0.945 * pow(1.0 - max(dot(-d, n), 0.0), 5.0);
      yol += t;
      if (ilk) { ilk = false; ilkRenk = vec3(1.0); ilkNormal = n; ilkUzak = yol; }
      vec3 p = o + d * t;
      if (rast() < F) { d = reflect(d, n); o = p + duz * 0.0015; } else { o = p - duz * 0.0015; T *= vec3(0.93, 0.96, 0.95); }
      continue;
    }
#endif
    if (var && m == 38) { // cam eşya: arkası net kalsın diye gren giderme camı değil arkasındaki yüzeyi görür
      float F = 0.08 + 0.92 * pow(1.0 - abs(dot(d, duz)), 5.0);
      vec3 p = o + d * t;
      yol += t;
      bool yans = rast() < F;
      if (yans && !ilk) { o = p + duz * 0.0015; d = reflect(d, duz); continue; }
      if (yans && !geri) { geri = true; gO = p + duz * 0.0015; gD = reflect(d, duz); gT = T; }
      o = p - duz * 0.0015; T *= vec3(0.94, 0.97, 0.955);
      if (cam++ < 6) b--;
      continue;
    }
    vec3 par = var ? parilti(m) : vec3(0.0);
    float tl = lamba(o, d);
    if (geri && (!var || par.x > 0.0 || tl > 0.0 && tl < t + 0.02)) { geri = false; ilk = false; o = gO; d = gD; T = gT; continue; }
    if (par.x > 0.0) { if (ayna) L += T * par; break; } // yanan lamba: çevresini lambaYer'den aydınlatır
    if (tl > 0.0 && (!var || tl < t + 0.02)) { if (ayna) L += T * lIsik; break; }
    if (!var) {
      float w = 1.0;
      if (!ayna) { float p = pencereOlasiligi(o, d); w = olas * olas / (olas * olas + p * p); }
      // Pencereden doğrudan görünen dışarısı kısılır: gözün gördüğü gibi, bembeyaz patlamasın
#ifdef DIS
#ifdef GEZI
      L += T * (ayna ? gok(o, d) : gokIsik(d)) * w;
#else
      L += T * gok(o, d) * w;
#endif
#else
      L += T * gok(o, d) * w * (ilk ? 0.3 : 1.0);
#endif
      break;
    }
    vec3 p = o + d * t, renk; float f0, puruz;
#ifdef GEZI
    vec3 dp = p, dn = duz; // doku kanatla birlikte döner: kanat noktası kapalı konumuna taşınır
    if (m == 7) for (int i = 0; i < kapiSayisi; i++) {
      vec3 q = kapiya(p - kapiYer[i].xyz, kapiAci[i].xy);
      if (all(greaterThan(q, vec3(-0.01, -0.01, -0.03))) && all(lessThan(q, vec3(kapiYer[i].w + 0.01, kapiOlcu[i].x + 0.01, 0.03)))) {
        dp = kapiYer[i].xyz + kapidan(q, kapiAci[i].zw); dn = kapidan(kapiya(duz, kapiAci[i].xy), kapiAci[i].zw);
      }
    }
    yuzey(m, dp, dn, renk, f0, puruz);
#else
    yuzey(m, p, duz, renk, f0, puruz);
#endif
#ifndef DIS
    if (ilk && (m == 44 || m == 46)) T *= 0.3; // pencereden görünen komşu, gökyüzü gibi kısılır
#endif
    if (m == 40) duz = n; // perde ışığı pilelerinin önünden, düz bir yüzey gibi alır
    o = p + duz * (m == 40 ? 0.07 : 0.0015);
    yol += t;
    // Aynada görünen yer, aynanın arkasındaymış gibi kaydedilir: gren giderme aynadaki görüntüyü bulandırmaz
    if (m == 22 && ilk && aynaN == vec3(0.0)) { aynaN = n; d = reflect(d, n); T *= 0.92; continue; }
    if (ilk) { ilk = false; ilkRenk = renk; ilkNormal = aynaN == vec3(0.0) ? n : reflect(n, aynaN); ilkUzak = yol; }
    if (geri) { geri = false; o = gO; d = gD; T = gT; continue; }
    if (m == 39) { // tül: bir kısmı doğru geçer, kalanı iki yana dağılır
      if (rast() < 0.38) { o = p - duz * 0.0015; continue; }
      if (rast() < 0.5) { n = -n; duz = -duz; o = p + duz * 0.0015; }
    }
    float F = f0 > 0.0 ? f0 + (1.0 - f0) * pow(1.0 - max(dot(-d, n), 0.0), 5.0) * (1.0 - puruz) : 0.0;
    if (rast() < F) {
      vec3 gelen = d, r = reflect(d, n);
      d = normalize(r + yarimKure(r) * puruz * puruz * 1.2 - r * puruz * puruz * 0.6);
      if (dot(d, duz) <= 0.0) d = reflect(gelen, duz);
      if (m == 34) T *= vec3(1.0, 0.76, 0.42); // pirinç yansımayı da boyar
      ayna = true;
      continue;
    }
    T *= renk;
    bool gunesVar = gunesIsik.x > 0.0, camVar = pencereSayisi > 0;
    float agir = 1.0;
    bool lambaVar = lambaSayisi > 0;
#ifdef GEZI
    if (b > 0) { // dolaylı ışıkta kaynaklardan yalnız biri sorulur, sayılarıyla ağırlıklanır: ortalaması aynı, ışını yarı
      agir = max(float(gunesVar) + float(camVar) + float(lambaVar), 1.0);
      float r = rast() * agir;
      bool g = gunesVar && r < 1.0; r -= float(gunesVar);
      bool c = camVar && !g && r < 1.0;
      lambaVar = lambaVar && !g && !c; gunesVar = g; camVar = c;
    }
#endif
    if (gunesVar) {
      vec2 r = rast2() - 0.5;
      vec3 s = normalize(gunesYon + 0.012 * (r.x * normalize(cross(gunesYon, vec3(0.0, 1.0, 0.0))) + r.y * vec3(0.0, 1.0, 0.0)));
      float c = dot(n, s);
      if (c > 0.0 && acik(o, s, 1e4)) L += agir * T * gunesIsik * c / PI_;
    }
    if (camVar) {
      int i = min(int(rast() * float(pencereSayisi)), pencereSayisi - 1);
      vec2 r = rast2();
      vec3 s = normalize(pKose[i] + pU[i] * r.x + pV[i] * r.y - o);
      float c = dot(n, s);
#ifdef DIS
      if (s.y < 0.002) c = 0.0; // aşağıda gökyüzü değil bahçe var, onu sekme bulur
#endif
      if (c > 0.0 && acik(o, s, 1e4)) {
        float q = pencereOlasiligi(o, s), k = c / PI_;
        #ifdef GEZI
        if (q > 0.0) L += agir * T * k * gokIsik(s) * q / (q * q + k * k);
#else
        if (q > 0.0) L += T * k * gok(o, s) * q / (q * q + k * k);
#endif
      }
    }
    if (lambaVar) { // tavan panelleri ve eşya lambaları: yakın ve güçlü olan daha sık seçilir
      float top = 0.0, ag = 0.0, r = rast(); vec3 ly = vec3(0.0); int s = 0;
      for (int i = 0; i < lambaSayisi; i++) { // tek geçişte ağırlıklı seçim
        vec4 y = texelFetch(lambalar, ivec2(0, i), 0); vec3 v = y.xyz - o;
        float w = y.w / max(dot(v, v), 0.02) * (y.w > 0.0 ? 1.0 : -step(0.05, v.y)); // eksi: aşağı bakan panel
        top += w;
        float a = w / max(top, 1e-9);
        if (r < a) { s = i; ag = w; ly = y.xyz; r /= a; } else r = (r - a) / max(1.0 - a, 1e-6);
      }
      if (ag > 0.0) {
        vec4 g = texelFetch(lambalar, ivec2(1, s), 0);
        vec3 q = vec3(rast2(), rast()) - 0.5;
        vec3 v = ly + (g.a > 0.0 ? texelFetch(lambalar, ivec2(2, s), 0).xyz * q.x * 2.0 + q * g.a : vec3(q.x, 0.0, q.y) * 0.6) - o;
        float u = length(v); v /= u;
        float c = dot(n, v) * (g.a > 0.0 ? 1.0 : max(v.y, 0.0));
        if (c > 0.0 && acik(o, v, u - (g.a > 0.0 ? g.a * 1.6 : 0.04))) L += agir * T * g.rgb * c / (PI_ * max(u * u, 0.02)) * top / ag;
      }
    }
    if (b > 1) { float q = clamp(max(T.x, max(T.y, T.z)), 0.1, 0.95); if (rast() > q) break; T /= q; }
    d = yarimKure(n); if (dot(d, duz) <= 0.0) break; olas = max(dot(d, n), 1e-4) / PI_; ayna = false;
  }
  return L;
}

void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  durum = uint(px.x) * 1973u + uint(px.y) * 9277u + uint(ornek + tohum * 4096) * 26699u + 1u;
  rast(); durum ^= uint(px.y) * 7919u; rast();
  vec2 kay = rast2() - 0.5;
  if (sade == 1 && ornek == 0) kay = vec2(0.0);
  vec2 nk = (gl_FragCoord.xy + kay) / boyut * 2.0 - 1.0;
  vec2 kure = nk * vec2(PI_, 0.5 * PI_);
  vec3 d = normalize(kameraYon * (panorama == 1 ? vec3(cos(kure.y) * sin(kure.x), sin(kure.y), -cos(kure.y) * cos(kure.x)) : vec3(nk * tanGoz + vec2(0.0, kayma), -1.0)));
  vec3 renk, n; float uzak;
  vec3 L = izle(kameraYer, d, renk, n, uzak);
  L = min(L / max(renk, vec3(0.03)), vec3(dot(n, n) > 0.0 ? 40.0 : 1e3));
  if (any(isnan(L)) || any(isinf(L))) L = vec3(0.0);
  float a = 1.0 / float(ornek + 1);
  oIsik = mix(texelFetch(eskiIsik, px, 0), vec4(L, 1.0), a);
  oRenk = mix(texelFetch(eskiRenk, px, 0), vec4(renk, uzak), a);
  oNormal = mix(texelFetch(eskiNormal, px, 0), vec4(n, 1.0), a);
}`;

// Kenarları koruyan gren giderme (à-trous): komşu piksel aynı düzlemde ve benzer ışıktaysa ortalamaya girer
const ARIT = /* glsl */`
precision highp float; precision highp sampler2D;
layout(location = 0) out vec4 o;
uniform sampler2D isik, renk, normal_;
uniform int adim, kenar, zamanli; uniform float gren, kayma; uniform vec2 tanGoz, boyut;
float par(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
uniform int panorama;
vec3 yer(ivec2 p, float u) {
  vec2 k = (vec2(p) + 0.5) / boyut * 2.0 - 1.0;
  if (panorama == 1) { k *= vec2(3.14159265, 1.57079633); return vec3(cos(k.y) * sin(k.x), sin(k.y), -cos(k.y) * cos(k.x)) * u; }
  return normalize(vec3(k * tanGoz + vec2(0.0, kayma), -1.0)) * u; }
uniform mat3 kameraYon;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), son = ivec2(boyut) - 1;
  vec4 m = texelFetch(isik, p, 0); vec3 n = texelFetch(normal_, p, 0).xyz;
  float boyN = length(n);
  if (boyN < 0.05) { o = m; return; }
  float grn = zamanli == 1 ? max(0.05, 3.2 / sqrt(max(m.a, 1.0))) * gren : gren; // videoda örnek sayısı pikselden piksele değişir (m.a)
  // Köşeye denk gelen pikselin normali iki yüzün ortalamasıdır: iki yandan da ışık alır, yoksa grenli kalır
  // Son geçiş: gökyüzüne değmeyen kenar pikseli, çevresinin ortalamasını alır;
  // düz pikseller ağır basar, ince ve kıvrık parçada (boru, musluk) hepsi kenar olsa da gren kalmaz
  if (kenar == 1 && boyN <= 0.97 && texelFetch(renk, p, 0).a < 200.0) {
    vec4 t = vec4(0.0);
    for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
      ivec2 r = clamp(p + ivec2(x, y), ivec2(0), son);
      vec3 nr = texelFetch(normal_, r, 0).xyz;
      float b = length(nr);
      if (b > 0.05) t += vec4(texelFetch(isik, r, 0).rgb, 1.0) * (pow(b, 16.0) + 0.002) * max(dot(nr, n), 0.0) / float(1 + x * x + y * y);
    }
    if (t.a > 0.0) { o = vec4(t.rgb / t.a, m.a); return; }
  }
  float us = boyN > 0.995 ? 48.0 : boyN > 0.97 ? 10.0 : 3.0, pay = boyN > 0.97 ? 1.0 : 6.0;
  n /= boyN;
  float u = texelFetch(renk, p, 0).a, lm = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) lm += par(texelFetch(isik, clamp(p + ivec2(x, y), ivec2(0), son), 0).rgb) / 9.0;
  // Kıvrık yüzeydeki tek tük parlak / kara noktalar çevresine yaklaştırılır
  if (adim == 1 && boyN < 0.995) {
    float pm = par(m.rgb), cevre = (lm * 9.0 - pm) / 8.0;
    m.rgb *= clamp(pm, cevre * 0.7, cevre * 1.4) / max(pm, 1e-4);
  }
  vec3 q = yer(p, u), nk = transpose(kameraYon) * n;
  float ag = 1.0; vec3 top = m.rgb;
  const float K[3] = float[3](0.375, 0.25, 0.0625);
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    if (x == 0 && y == 0) continue;
    ivec2 r = p + ivec2(x, y) * adim;
    if (boyN <= 0.97 && adim > 2) continue;
    if (r.x < 0 || r.y < 0 || r.x > son.x || r.y > son.y) continue;
    vec3 c = texelFetch(isik, r, 0).rgb, nr = texelFetch(normal_, r, 0).xyz;
    float w = K[abs(x)] * K[abs(y)] / (K[0] * K[0]);
    w *= pow(max(dot(n, nr), 0.0), us);
    w *= exp(-abs(dot(nk, yer(r, texelFetch(renk, r, 0).a) - q)) / (pay * (0.01 + 0.004 * u)));
    w *= exp(-abs(par(c) - lm) / (grn * (0.05 + lm)));
    top += c * w; ag += w;
  }
  o = vec4(top / ag, m.a);
}`;

// Video: önceki karelerde biriken ışık yeni kameraya taşınır; böylece kare başına birkaç örnek yeter ve görüntü titremez
const ZAMAN = /* glsl */`
precision highp float; precision highp sampler2D;
layout(location = 0) out vec4 oIsik; // a: birikmiş örnek
layout(location = 1) out vec4 oRenk;
layout(location = 2) out vec4 oNormal;
uniform sampler2D isik, renk, normal_, gIsik, gRenk, gNormal;
uniform vec2 boyut, tanGoz, eTan; uniform float kayma, eKayma, ornek; uniform int gecmis;
uniform mat3 kameraYon, eYon; uniform vec3 kameraYer, eYer; uniform float gecmisTavan;
${KAPI_ORTAK}${KAPI_ESKI}
float par(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 isin(vec2 p, vec2 tg, float ky) { return normalize(vec3((p / boyut * 2.0 - 1.0) * tg + vec2(0.0, ky), -1.0)); }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), son = ivec2(boyut) - 1;
  vec4 c = texelFetch(isik, p, 0), r = texelFetch(renk, p, 0), nn = texelFetch(normal_, p, 0);
  oIsik = vec4(c.rgb, ornek); oRenk = r; oNormal = nn;
  float boy = length(nn.xyz);
  if (gecmis == 0 || boy < 0.05) return;
  vec3 n = nn.xyz / boy, P = kameraYer + kameraYon * isin(gl_FragCoord.xy, tanGoz, kayma) * r.a;
  eskiYer(P, n);
  vec3 v = transpose(eYon) * (P - eYer);
  if (v.z > -1e-3) return;
  vec2 k = ((v.xy / -v.z - vec2(0.0, eKayma)) / eTan * 0.5 + 0.5) * boyut - 0.5;
  ivec2 t = ivec2(floor(k)); vec2 f = k - vec2(t);
  vec4 hI = vec4(0.0); vec3 hR = vec3(0.0); float ag = 0.0;
  for (int i = 0; i < 4; i++) {
    ivec2 q = t + ivec2(i & 1, i >> 1);
    if (q.x < 0 || q.y < 0 || q.x > son.x || q.y > son.y) continue;
    vec4 gr = texelFetch(gRenk, q, 0); vec3 gn = texelFetch(gNormal, q, 0).xyz;
    // aynı yüzey mi: normali benzer ve aynı düzlemde
    if (dot(gn, n) < 0.85 * length(gn) || length(gn) < 0.05) continue;
    if (abs(dot(n, eYer + eYon * isin(vec2(q) + 0.5, eTan, eKayma) * gr.a - P)) > 0.01 + 0.004 * r.a) continue;
    float w = ((i & 1) == 1 ? f.x : 1.0 - f.x) * ((i >> 1) == 1 ? f.y : 1.0 - f.y);
    hI += texelFetch(gIsik, q, 0) * w; hR += gr.rgb * w; ag += w;
  }
  if (ag < 0.02) return;
  hI /= ag; hR /= ag;
  // Bakışla değişen parıltı geride kalmasın: geçmiş, çevrenin şimdiki aydınlığından çok uzaksa ona yaklaştırılır
  float o1 = 0.0, o2 = 0.0, on = 0.0; vec3 az = r.rgb, cok = r.rgb;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    ivec2 q = clamp(p + ivec2(x, y), ivec2(0), son);
    if (abs(x) < 2 && abs(y) < 2) { vec3 a = texelFetch(renk, q, 0).rgb; az = min(az, a); cok = max(cok, a); }
    if (dot(texelFetch(normal_, q, 0).xyz, nn.xyz / boy) < 0.85) continue;
    float l = par(texelFetch(isik, q, 0).rgb); o1 += l; o2 += l * l; on += 1.0;
  }
  if (on > 6.0) {
    o1 /= on; float s = sqrt(max(o2 / on - o1 * o1, 0.0)), h = par(hI.rgb);
    hI.rgb *= clamp(h, o1 - 2.0 * s, o1 + 2.0 * s) / max(h, 1e-4);
  }
  float N = min(hI.a, gecmisTavan - ornek), w = ornek / (N + ornek);
  oIsik = vec4(mix(hI.rgb, c.rgb, w), N + ornek);
  oRenk.rgb = mix(clamp(hR, az, cok), r.rgb, max(w, 0.2)); // kenar ve dokular da yumuşar
}`;

// Video: bitmiş kare önceki karelerle karıştırılır; ince kenarlar tırtıklanmaz ve titremez. adim 1: yalnız kopyalar
const YUMUSAT = /* glsl */`
precision highp float; precision highp sampler2D;
layout(location = 0) out vec4 o;
uniform sampler2D simdi, eski, renk; uniform int gecmis, adim;
uniform vec2 boyut, tanGoz, eTan; uniform float kayma, eKayma;
uniform mat3 kameraYon, eYon; uniform vec3 kameraYer, eYer;
${KAPI_ORTAK}${KAPI_ESKI}
vec3 kubik(vec2 k) { // Catmull-Rom: geçmiş her karede biraz daha bulanmasın
  vec2 m = floor(k - 0.5) + 0.5, f = k - m;
  vec2 a = f * (-0.5 + f * (1.0 - 0.5 * f)), b = 1.0 + f * f * (-2.5 + 1.5 * f), c = f * (0.5 + f * (2.0 - 1.5 * f)), e = f * f * (-0.5 + 0.5 * f), bc = b + c;
  vec2 p0 = (m - 1.0) / boyut, p1 = (m + c / bc) / boyut, p2 = (m + 2.0) / boyut;
  vec4 t = vec4(texture(eski, p1).rgb, 1.0) * bc.x * bc.y;
  t += vec4(texture(eski, vec2(p0.x, p1.y)).rgb, 1.0) * a.x * bc.y + vec4(texture(eski, vec2(p2.x, p1.y)).rgb, 1.0) * e.x * bc.y;
  t += vec4(texture(eski, vec2(p1.x, p0.y)).rgb, 1.0) * bc.x * a.y + vec4(texture(eski, vec2(p1.x, p2.y)).rgb, 1.0) * bc.x * e.y;
  return max(t.rgb / t.a, 0.0);
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), son = ivec2(boyut) - 1;
  vec3 c = texelFetch(simdi, p, 0).rgb; o = vec4(c, 1.0);
  if (adim == 1 || gecmis == 0) return;
  float u = 1e5; vec2 yer = gl_FragCoord.xy; vec3 t1 = vec3(0.0), t2 = vec3(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec2 q = clamp(p + ivec2(x, y), ivec2(0), son);
    float a = texelFetch(renk, q, 0).a; if (a < u) { u = a; yer = vec2(q) + 0.5; } // kenarda öndeki yüzeyin hareketi
    vec3 r = texelFetch(simdi, q, 0).rgb; t1 += r; t2 += r * r;
  }
  vec3 P = kameraYer + kameraYon * normalize(vec3((yer / boyut * 2.0 - 1.0) * tanGoz + vec2(0.0, kayma), -1.0)) * u, bos = vec3(0.0);
  eskiYer(P, bos);
  vec3 v = transpose(eYon) * (P - eYer);
  if (v.z > -1e-3) return;
  vec2 k = ((v.xy / -v.z - vec2(0.0, eKayma)) / eTan * 0.5 + 0.5) * boyut + gl_FragCoord.xy - yer;
  if (any(lessThan(k, vec2(0.0))) || any(greaterThan(k, boyut))) return;
  t1 /= 9.0; vec3 s = sqrt(max(t2 / 9.0 - t1 * t1, 0.0)) * 1.25;
  o.rgb = mix(clamp(kubik(k), t1 - s, t1 + s), c, 0.1);
}`;

// Kamera oynarken yapı ekran kartının kendi yöntemiyle, durandaki çözünürlükte çizilir: kenar ve doku nettir, ışığı TASI verir.
const HIZLI_TEPE = /* glsl */`
in vec3 kose; in float tur; // yumuşatılmış normal, malzeme
uniform mat3 kameraYon; uniform vec3 kameraYer; uniform vec2 tanGoz, boyut, kay; uniform float kayma;
out vec3 vYer, vKose; flat out int vTur;
void main() {
  vec3 v = transpose(kameraYon) * (position - kameraYer);
  vYer = position; vKose = kose; vTur = int(tur + 0.5);
  float w = -v.z; // yakın 0,03 m, uzak 600 m
  gl_Position = vec4(v.x / tanGoz.x, (v.y - kayma * w) / tanGoz.y, (600.03 * w - 36.0) / 599.97, w);
  gl_Position.xy -= kay * 2.0 / boyut * w;
}`;
// oIsik.a 0: ışığı taşınacak yüzey, 1: ışığı belli (gökyüzü, lamba), 2: ayna ve cam (görüntüsü olduğu gibi taşınır). ARKA: gökyüzü ve sonsuz zemin
const HIZLI = /* glsl */`
${YUZEYLER}
uniform vec2 kay;
#ifndef ARKA
in vec3 vYer, vKose; flat in int vTur;
#endif
void main() {
  vec3 renk; float f0, puruz;
#ifdef ARKA
  vec2 nk = (gl_FragCoord.xy + kay) / boyut * 2.0 - 1.0;
  vec3 d = normalize(kameraYon * vec3(nk * tanGoz + vec2(0.0, kayma), -1.0));
#ifdef DIS
  float t = d.y < -1e-5 ? (disZemin - kameraYer.y) / d.y : -1.0;
  if (t > 0.0) {
    yuzey(27, kameraYer + d * t, vec3(0.0, 1.0, 0.0), renk, f0, puruz);
    oIsik = vec4(0.0); oRenk = vec4(renk, t); oNormal = vec4(0.0, 1.0, 0.0, 1.0);
    return;
  }
  oIsik = vec4(gok(kameraYer, d), 1.0);
#else
  oIsik = vec4(gok(kameraYer, d) * 0.3, 1.0);
#endif
  oRenk = vec4(1.0, 1.0, 1.0, 1e4); oNormal = vec4(0.0);
#else
  vec3 d = vYer - kameraYer, duz = normalize(cross(dFdx(vYer), dFdy(vYer))), n;
  float t = length(d); d /= t;
#ifdef DIS
  if (vYer.y < disZemin) discard;
#endif
  if (vTur == 38) discard; // cam eşyanın yansıması, arkasındaki yüzeyin taşınan ışığındadır
  if (dot(duz, d) > 0.0) duz = -duz;
  kivrim = length(vKose);
  n = dot(vKose, vKose) > 0.01 ? normalize(vKose) : duz;
  if (dot(n, duz) < 0.0) n = -n;
  if (dot(n, d) > -0.01) n = duz;
  float tl = lamba(kameraYer, d);
  vec3 par = parilti(vTur);
  if ((tl > 0.0 && tl < t + 0.02) || par.x > 0.0) {
    oIsik = vec4(par.x > 0.0 ? par : lIsik, 1.0); oRenk = vec4(1.0, 1.0, 1.0, t); oNormal = vec4(0.0);
    return;
  }
#ifdef DIS
  if (vTur == 29) { oIsik = vec4(min(lambaIsik, vec3(8.0)), 1.0); oRenk = vec4(1.0, 1.0, 1.0, t); oNormal = vec4(0.0); return; }
#endif
  bool gecen = vTur == 22 || vTur == 26;
  if (gecen) renk = vec3(1.0); else yuzey(vTur, vYer, duz, renk, f0, puruz);
  oIsik = vec4(0.0, 0.0, 0.0, gecen ? 2.0 : 0.0); oRenk = vec4(renk, t); oNormal = vec4(n, vTur == 44 || vTur == 46 ? 2.0 : 1.0); // a 2: pencereden görünen dış çevre
#endif
}`;

// Hızlı karenin ışığı, izlenmiş iki kareden taşınır: (0) kamera durunca biriken temiz kare, (1) kamera oynarken izlenen küçük kare.
// İkisinde de görünmeyen yer çevresindeki benzer yüzeyden alır.
const TASI = /* glsl */`
precision highp float; precision highp sampler2D;
layout(location = 0) out vec4 o;
uniform sampler2D gIsik, gRenk, gNormal, isik0, renk0, normal0, isik1, renk1, normal1;
uniform int var0, var1; uniform vec2 boyut, tanGoz, kay, tan0, tan1; uniform float kayma, kayma0, kayma1;
uniform mat3 kameraYon, yon0, yon1; uniform vec3 kameraYer, yer0, yer1;
vec3 isin(vec2 k, vec2 tg, float ky) { return normalize(vec3((k * 2.0 - 1.0) * tg + vec2(0.0, ky), -1.0)); }
// a: bulunan ağırlık (0: o karede bu yüzey yok). genis: çevredeki 9 × 9 göz, düzlem ve yön gevşek
vec4 al(sampler2D sI, sampler2D sR, sampler2D sN, mat3 yon, vec3 yer, vec2 tg, float ky, vec3 P, vec3 n, float uzak, bool gecen, bool genis) {
  vec3 v = transpose(yon) * (P - yer);
  if (v.z > -1e-3) { if (!genis) return vec4(0.0); v.z = -1e-3; }
  ivec2 son = textureSize(sR, 0) - 1; vec2 b = vec2(son + 1), k = ((v.xy / -v.z - vec2(0.0, ky)) / tg * 0.5 + 0.5) * b - 0.5;
  if (genis) k = clamp(k, vec2(0.0), b - 1.0); // kadrajın dışında kalan yer kenardaki benzer yüzeyden alır
  else if (any(lessThan(k, vec2(-0.5))) || any(greaterThan(k, b - 0.5))) return vec4(0.0);
  ivec2 t = ivec2(floor(k)); vec2 f = k - vec2(t); vec4 top = vec4(0.0);
  int r0 = genis ? -8 : 0, r1 = genis ? 8 : 1, ad = genis ? 2 : 1;
  for (int y = r0; y <= r1; y += ad) for (int x = r0; x <= r1; x += ad) {
    ivec2 q = clamp(t + ivec2(x, y), ivec2(0), son);
    vec4 r = texelFetch(sR, q, 0); vec3 nr = texelFetch(sN, q, 0).xyz, L = texelFetch(sI, q, 0).rgb;
    float w = genis ? 1.0 / (0.5 + dot(vec2(x, y) - f, vec2(x, y) - f)) : (x == 1 ? f.x : 1.0 - f.x) * (y == 1 ? f.y : 1.0 - f.y);
    if (gecen) L *= max(r.rgb, vec3(0.03));
    else {
      float ln = length(nr), dn = dot(nr, n), dz = abs(dot(n, yer + yon * isin((vec2(q) + 0.5) / b, tg, ky) * r.a - P));
      if (ln < 0.05) continue;
      if (genis) w *= (0.0005 + pow(max(dn / ln, 0.0), 4.0)) * (0.01 + exp(-dz / (0.04 + 0.01 * uzak)));
      else if (dn < 0.85 * ln || dz > 0.012 + 0.005 * uzak) continue;
    }
    top += vec4(L, 1.0) * w;
  }
  if (top.a < 1e-4) return vec4(0.0);
  vec2 kenar = min(k, b - 1.0 - k) / b; // kadrajın kenarına doğru azalır: iki kaynağın ışığı çizgiyle ayrılmaz
  return vec4(top.rgb / top.a, genis ? top.a : top.a * smoothstep(-0.005, 0.12, min(kenar.x, kenar.y)));
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 g = texelFetch(gIsik, p, 0);
  if (g.a == 1.0) { o = g; return; }
  float u = texelFetch(gRenk, p, 0).a; vec3 n = texelFetch(gNormal, p, 0).xyz;
  vec3 P = kameraYer + kameraYon * isin((gl_FragCoord.xy + kay) / boyut, tanGoz, kayma) * u;
  bool gecen = g.a > 1.5;
#define A0(gn) al(isik0, renk0, normal0, yon0, yer0, tan0, kayma0, P, n, u, gecen, gn)
#define A1(gn) al(isik1, renk1, normal1, yon1, yer1, tan1, kayma1, P, n, u, gecen, gn)
  vec4 a = var0 == 1 ? A0(false) : vec4(0.0);
  float w = smoothstep(0.0, 0.5, a.a);
  if (gecen && var1 == 1) w *= 1.0 - smoothstep(0.03, 0.2, length(normalize(P - yer0) - normalize(P - kameraYer))); // yansıma bakışla değişir
  if (w < 1.0) {
    vec4 b = var1 == 1 ? A1(false) : vec4(0.0);
    if (b.a <= 0.0 && a.a <= 0.0) { b = var1 == 1 ? A1(true) : A0(true); w = 0.0; }
    if (b.a > 0.0) a.rgb = mix(b.rgb, a.rgb, a.a > 0.0 ? w : 0.0);
    else if (a.a <= 0.0) a.rgb = vec3(gecen ? 0.3 : 0.8);
  }
  o = vec4(a.rgb, 1.0);
}`;

// Sade çizim (Seviye 1 ve ışın izleyici hazır olana kadar hepsi): ışık izlenmez, yüzeyin yerinden hesaplanır. Güneşin gölgesi haritadan, köşelerin koyuluğu ekrandaki uzaklıklardan gelir
const GOLGE_TEPE = /* glsl */`
in float tur; uniform mat4 golgeM; flat out int vTur;
void main() { vTur = int(tur + 0.5); gl_Position = golgeM * vec4(position, 1.0); }`;
const GOLGE = /* glsl */`
precision highp float;
flat in int vTur; out vec4 o;
void main() { if (vTur == 26 || vTur == 38 || vTur == 39 || vTur == 22) discard; o = vec4(1.0); }`;
const SADE = /* glsl */`
precision highp float; precision highp sampler2D;
layout(location = 0) out vec4 o;
uniform sampler2D gIsik, gRenk, gNormal, golge, lambalar;
uniform mat4 golgeM; uniform float golgeGoz; // harita gözünün boyu (m); 0: gölge yok
uniform mat3 kameraYon; uniform vec3 kameraYer; uniform vec2 boyut, tanGoz, kay; uniform float kayma;
uniform int dis, pencereSayisi, lambaSayisi;
uniform vec3 pKose[${PENCERE}], pU[${PENCERE}], pV[${PENCERE}];
uniform vec3 gunesYon, gunesIsik, gokUst, gokUfuk, ortam, camIsik;
const float PI_ = 3.14159265;
float gunesPayi(vec3 P, vec3 n) {
  if (golgeGoz <= 0.0) return 1.0;
  vec3 k = (golgeM * vec4(P + n * golgeGoz * 2.0, 1.0)).xyz * 0.5 + 0.5;
  if (any(lessThan(k, vec3(0.002))) || any(greaterThan(k, vec3(0.998)))) return 1.0;
  vec2 b = vec2(textureSize(golge, 0)), q = k.xy * b - 0.5, f = fract(q); ivec2 t = ivec2(floor(q));
  float s = 0.0;
  for (int y = -1; y <= 2; y++) for (int x = -1; x <= 2; x++) {
    float w = (x == -1 ? 1.0 - f.x : x == 2 ? f.x : 1.0) * (y == -1 ? 1.0 - f.y : y == 2 ? f.y : 1.0);
    s += w * step(k.z - 2e-5, texelFetch(golge, t + ivec2(x, y), 0).r);
  }
  return s / 9.0;
}
// Çevredeki 8 nokta başka yüzeylerin arkasında mı; 4 × 4 pikselde bir yinelenen dönüşü BULANIK siler
float acikPay(vec3 P, vec3 n, float u) {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float R = dis == 1 ? 0.9 : 0.5, a = float((p.x & 3) * 4 + ((p.y * 3 + p.x) & 3)) * PI_ / 8.0, kapali = 0.0;
  vec3 x = normalize(cross(n, abs(n.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0))), y = cross(n, x);
  for (int i = 0; i < 8; i++) {
    float h = (float(i) + 0.5) / 8.0, r = R * (0.15 + 0.85 * fract(h * 3.0 + 0.1)), z = 1.0 - 0.85 * h, s = sqrt(1.0 - z * z), w = a + float(i) * 2.4;
    vec3 c = transpose(kameraYon) * (P + n * 0.01 + (x * cos(w) * s + y * sin(w) * s + n * z) * r - kameraYer);
    if (c.z > -0.05) continue;
    vec2 k = ((c.xy / -c.z - vec2(0.0, kayma)) / tanGoz * 0.5 + 0.5) * boyut - kay;
    if (any(lessThan(k, vec2(0.0))) || any(greaterThanEqual(k, boyut))) continue;
    float fark = length(c) - texelFetch(gRenk, ivec2(k), 0).a;
    if (fark > 0.012 + 0.004 * u) kapali += 1.0 - smoothstep(R, R * 2.0, fark);
  }
  return 1.0 - 0.75 * kapali / 8.0;
}
vec3 disari(vec3 n, float pay) { // açık havadaki yüzeyin ışığı
  float yuk = n.y * 0.5 + 0.5; vec3 gok = mix(gokUfuk, gokUst, 0.45);
  return gok * yuk + 0.2 * (1.0 - yuk) * (gok + gunesIsik * max(gunesYon.y, 0.0) / PI_) + gunesIsik * max(dot(n, gunesYon), 0.0) / PI_ * pay;
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 g = texelFetch(gIsik, p, 0);
  if (g.a == 1.0) { o = g; return; }
  float u = texelFetch(gRenk, p, 0).a; vec4 nn = texelFetch(gNormal, p, 0); vec3 n = nn.xyz;
  vec3 d = kameraYon * normalize(vec3(((gl_FragCoord.xy + kay) / boyut * 2.0 - 1.0) * tanGoz + vec2(0.0, kayma), -1.0)), P = kameraYer + d * u;
  if (g.a > 1.5) { // ayna ve cam: yalnız gökyüzü ya da odanın ortalama rengi yansır
    vec3 r = reflect(d, n);
    o = vec4(dis == 1 ? mix(gokUfuk, gokUst, pow(max(r.y, 0.0), 0.45)) * (0.16 + 0.5 * pow(1.0 - max(dot(-d, n), 0.0), 3.0)) + camIsik : ortam * (0.75 + 0.35 * r.y), 2.0);
    return;
  }
  float c = dot(n, gunesYon), pay = gunesIsik.x > 0.0 && c > 0.0 ? gunesPayi(P, n) : 0.0;
  vec3 L;
  if (dis == 1) {
    float a = u < 90.0 ? acikPay(P, n, u) : 1.0;
    L = disari(n, pay) * a;
  } else if (nn.a > 1.5) L = disari(n, 1.0) * 0.3;
  else {
    L = ortam * (0.88 + 0.12 * n.y);
    for (int i = 0; i < pencereSayisi; i++) {
      vec3 e = cross(pU[i], pV[i]), v = pKose[i] + 0.5 * (pU[i] + pV[i]) - P; float A = length(e), r2 = dot(v, v);
      v /= sqrt(r2);
      L += mix(gokUfuk, gokUst, 0.3) * max(dot(n, v) * 0.85 + 0.15, 0.0) * abs(dot(v, e)) / (PI_ * max(r2, A * 0.5));
    }
    for (int i = 0; i < lambaSayisi; i++) {
      vec4 y = texelFetch(lambalar, ivec2(0, i), 0), s = texelFetch(lambalar, ivec2(1, i), 0); vec3 v = y.xyz - P; float r2 = dot(v, v);
      v /= sqrt(r2);
      L += s.rgb * max(dot(n, v), 0.0) * (y.w < 0.0 ? max(v.y, 0.0) : 1.0) / (PI_ * max(r2, 0.06));
    }
    L = L * acikPay(P, n, u) + gunesIsik * max(c, 0.0) / PI_ * pay;
  }
  o = vec4(L, 0.0);
}`;
const BULANIK = /* glsl */`
precision highp float; precision highp sampler2D;
layout(location = 0) out vec4 o;
uniform sampler2D isik, gRenk, gNormal;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), son = textureSize(isik, 0) - 1;
  vec4 m = texelFetch(isik, p, 0); o = m;
  if (m.a > 0.5) return;
  float u = texelFetch(gRenk, p, 0).a, ag = 1.0; vec3 n = texelFetch(gNormal, p, 0).xyz, t = m.rgb;
  for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) {
    ivec2 q = clamp(p + ivec2(x, y), ivec2(0), son); vec4 c = texelFetch(isik, q, 0);
    if (c.a > 0.5 || abs(texelFetch(gRenk, q, 0).a - u) > 0.02 + 0.03 * u || dot(texelFetch(gNormal, q, 0).xyz, n) < 0.9) continue;
    t += c.rgb; ag += 1.0;
  }
  o = vec4(t / ag, m.a);
}`;

// Arındırılmış ışığı ve yüzeylerini, sonraki kareler bozmasın diye ayrı yere alır
const SAKLA = /* glsl */`
precision highp float; precision highp sampler2D;
layout(location = 0) out vec4 a; layout(location = 1) out vec4 b; layout(location = 2) out vec4 c;
uniform sampler2D isik, renk, normal_;
void main() { ivec2 p = ivec2(gl_FragCoord.xy); a = texelFetch(isik, p, 0); b = texelFetch(renk, p, 0); c = texelFetch(normal_, p, 0); }`;

const GOSTER = /* glsl */`
precision highp float; precision highp sampler2D;
in vec2 vUv; layout(location = 0) out vec4 o;
uniform sampler2D isik, renk; uniform float poz; uniform int olcum;
float par(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 egri(vec3 x) { // ACES yaklaşığı (Hill)
  x = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * x;
  x = (x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.4329510) + 0.238081);
  return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * x, 0.0, 1.0);
}
void main() {
  if (olcum == 2) { o = vec4(texture(isik, vUv).rgb, 1.0); return; } // bitmiş kareyi olduğu gibi verir
  vec4 r = texture(renk, vUv);
  if (olcum == 0) { // hareketteki küçük kare büyütülürken kenarlar merdiven olmasın (doku yumuşatmasız okunur)
    vec2 b = vec2(textureSize(renk, 0)), k = vUv * b - 0.5, f = fract(k); ivec2 p = ivec2(floor(k)), son = ivec2(b) - 1;
#define R(x, y) texelFetch(renk, clamp(p + ivec2(x, y), ivec2(0), son), 0)
    r = mix(mix(R(0, 0), R(1, 0), f.x), mix(R(0, 1), R(1, 1), f.x), f.y);
  }
  vec3 c = texture(isik, vUv).rgb * max(r.rgb, vec3(0.03));
  if (olcum == 1) { o = vec4(log(par(c) + 1e-4), r.a < 9e3 ? 1.0 : 0.0, 0.0, 1.0); return; }
  c = egri(c * poz);
  c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  o = vec4(c + (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0, 1.0);
}`;

const vektor = (r) => { const c = new THREE.Color(r); return new THREE.Vector3(c.r, c.g, c.b); };

class OdaRenderi {
  constructor(kap, bildir) {
    this.kap = kap;
    this.bildir = (d) => {
      if ((this.is || this.kip === 'render' || this.paketleniyor) && (d.durum === 'onizleme' || d.durum === 'hazirlaniyor')) return; // iş sürerken ara durumlar bildirilmez
      if (d.durum === 'hata') this.isBirak();
      bildir(JSON.stringify(d));
    };
    const tuval = document.createElement('canvas');
    tuval.tabIndex = 0;
    Object.assign(tuval.style, { width: '100%', height: '100%', display: 'block', objectFit: 'contain', background: '#111', outline: 'none', cursor: 'grab', touchAction: 'none' });
    kap.appendChild(tuval);
    this.tuval = tuval;
    this.ciz = new THREE.WebGLRenderer({ canvas: tuval, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    this.ciz.autoClear = false;
    this.ciz.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.gl = this.ciz.getContext();
    if (!this.gl.getExtension('EXT_color_buffer_float')) throw new Error('Ekran kartı bu render için gereken özelliği (float doku) desteklemiyor.');
    tuval.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.calisiyor = false;
      this.bildir({ durum: 'hata', mesaj: 'Ekran kartı işlemi yarıda kesti. Sayfayı yenileyip daha küçük bir boyut deneyin.' });
    });

    const ucgen = new THREE.BufferGeometry();
    ucgen.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    ucgen.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.levha = new THREE.Mesh(ucgen);
    this.levha.frustumCulled = false;
    this.sahne = new THREE.Scene().add(this.levha);
    this.kamera = new THREE.Camera();
    const program = (kod, u) => new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: TEPE, fragmentShader: kod, depthTest: false, depthWrite: false,
      uniforms: Object.fromEntries(Object.entries(u).map(([a, d]) => [a, { value: d }])),
    });
    const V = () => new THREE.Vector3(), V2 = () => new THREE.Vector2(), dizi = () => Array.from({ length: PENCERE }, V);
    this.izle = program(IZLE, {
      bvh: new MeshBVHUniformStruct(), malzemeler: new FloatVertexAttributeTexture(), normaller: new FloatVertexAttributeTexture(), eskiIsik: null, eskiRenk: null, eskiNormal: null,
      boyut: V2(), tanGoz: V2(), kameraYon: new THREE.Matrix3(), kameraYer: V(), ornek: 0, tohum: 0, pencereSayisi: 0, sekme: 6, sade: 0,
      pKose: dizi(), pU: dizi(), pV: dizi(), lKose: V(), lU: V(), lV: V(), lIsik: V(), gunesYon: V(), gunesIsik: V(), gokUst: V(), gokUfuk: V(),
      disZemin: 0, deniz: null, denizYer: V(), panorama: 0, lambalar: new THREE.DataTexture(new Float32Array(LAMBA * 12), 3, LAMBA, THREE.RGBAFormat, THREE.FloatType), lambaSayisi: 0, isikli: 0, odaHarita: null, odaVeri: null, yuzVeri: null, yuzHarita: null, haritaYer: V(), haritaBoy: 1, haritaKat: 1, katKot: new Array(8).fill(0),
    });
    // Dış cephe sürümü ancak kullanılınca derlenir; değişkenleri ortaktır
    Object.assign(this.izle.uniforms, Object.fromEntries(Object.entries({
      kayma: 0, cepheRenk: V(), catiRenk: V(), lambaIsik: V(), kiremit: 0, tasZemin: 0, catiEksen: 0, kaplama: 0, kaplamaRenk: V(), kaplamaKot: V2(),
    }).map(([a, v]) => [a, { value: v }])));
    this.izleDis = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: TEPE, fragmentShader: IZLE, depthTest: false, depthWrite: false, defines: { DIS: 1 }, uniforms: this.izle.uniforms,
    });
    // Kesintisiz gezi: dış sürüm + camlardan ışık örnekleme + açılan kapılar
    const D4 = () => Array.from({ length: KAPI }, () => new THREE.Vector4());
    Object.assign(this.izle.uniforms, { kapiSayisi: { value: 0 }, kapiYer: { value: D4() }, kapiOlcu: { value: D4() }, kapiAci: { value: D4() }, kapiEski: { value: D4() }, icerde: { value: 0 } });
    this.izleGezi = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: TEPE, fragmentShader: IZLE, depthTest: false, depthWrite: false, defines: { DIS: 1, GEZI: 1 }, uniforms: this.izle.uniforms,
    });
    this.izleyici = this.izle;
    this.arit = program(ARIT, { isik: null, renk: null, normal_: null, adim: 1, kenar: 0, gren: 1, zamanli: 0, kayma: 0, panorama: 0, tanGoz: V2(), boyut: V2(), kameraYon: new THREE.Matrix3() });
    this.zaman = program(ZAMAN, { isik: null, renk: null, normal_: null, gIsik: null, gRenk: null, gNormal: null, boyut: V2(), tanGoz: V2(), eTan: V2(), kayma: 0, eKayma: 0,
      ornek: 1, gecmis: 0, gecmisTavan: GECMIS, kameraYon: new THREE.Matrix3(), eYon: new THREE.Matrix3(), kameraYer: V(), eYer: V() });
    this.yumusat = program(YUMUSAT, { simdi: null, eski: null, renk: null, gecmis: 0, adim: 0, boyut: V2(), tanGoz: V2(), eTan: V2(), kayma: 0, eKayma: 0,
      kameraYon: new THREE.Matrix3(), eYon: new THREE.Matrix3(), kameraYer: V(), eYer: V() });
    for (const a of ['kapiSayisi', 'kapiYer', 'kapiOlcu', 'kapiAci', 'kapiEski']) this.zaman.uniforms[a] = this.yumusat.uniforms[a] = this.izle.uniforms[a];
    this.goster_ = program(GOSTER, { isik: null, renk: null, poz: 1, olcum: 0 });
    const hizli = (defines) => new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: defines.ARKA ? TEPE : HIZLI_TEPE, fragmentShader: HIZLI, side: THREE.DoubleSide, defines,
      depthTest: !defines.ARKA, depthWrite: !defines.ARKA, uniforms: this.hizliDeger,
    });
    // Yüzey ve ışık değişkenleri izleyiciyle ortak, kamera ayrı: küçük kare izlenirken ekrandaki kamera ilerler
    this.hizliDeger = { ...this.izle.uniforms, ...Object.fromEntries(Object.entries({
      boyut: V2(), tanGoz: V2(), kay: V2(), kayma: 0, sade: 0, kameraYon: new THREE.Matrix3(), kameraYer: V() }).map(([a, v]) => [a, { value: v }])) };
    this.hizliIc = { yapi: hizli({}), arka: hizli({ ARKA: 1 }) };
    this.hizliDis = { yapi: hizli({ DIS: 1 }), arka: hizli({ DIS: 1, ARKA: 1 }) };
    this.hizliAg = new THREE.Mesh(new THREE.BufferGeometry());
    this.hizliAg.frustumCulled = false;
    this.hizliSahne = new THREE.Scene().add(this.hizliAg);
    this.tasi = program(TASI, { gIsik: null, gRenk: null, gNormal: null, kay: V2(), kayma: 0, boyut: V2(), tanGoz: V2(), kameraYon: new THREE.Matrix3(), kameraYer: V(),
      ...Object.fromEntries([0, 1].flatMap((i) => [['isik', null], ['renk', null], ['normal', null], ['var', 0], ['tan', V2()], ['kayma', 0], ['yon', new THREE.Matrix3()], ['yer', V()]].map(([a, v]) => [a + i, v]))) });
    const g = this.izle.uniforms;
    this.sade = program(SADE, { gIsik: null, gRenk: null, gNormal: null, golge: null, golgeM: new THREE.Matrix4(), golgeGoz: 0, kay: V2(), kayma: 0, boyut: V2(), tanGoz: V2(), kameraYon: new THREE.Matrix3(), kameraYer: V(), dis: 0, ortam: V(), camIsik: V() });
    for (const a of ['lambalar', 'pencereSayisi', 'lambaSayisi', 'pKose', 'pU', 'pV', 'gunesYon', 'gunesIsik', 'gokUst', 'gokUfuk']) this.sade.uniforms[a] = g[a];
    this.bulanik = program(BULANIK, { isik: null, gRenk: null, gNormal: null });
    this.golgeBoya = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: GOLGE_TEPE, fragmentShader: GOLGE, side: THREE.DoubleSide, uniforms: { golgeM: this.sade.uniforms.golgeM } });
    this.kalite = 2;
    this.sakla_ = program(SAKLA, { isik: null, renk: null, normal_: null });
    this.kayitlar = [null, null]; // TASI'nın iki kaynağı
    this.dilim = 0.1; // kamera oynarken bir ekran yenilemesinde izlenen kare oranı
    this.olcumHedefi = new THREE.WebGLRenderTarget(64, 36, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });

    this.parlaklik = 1;
    this.poz = 1;
    this.citler = [];
    this.hareketBoyu = 0; // HAREKET_PIKSEL sırası
    this.karoOrani = 0.05; // bir seferde çizilen kare oranı; ekran kartının hızına göre ayarlanır
    this.goz = { x: 0, y: 0, z: 1.5, aci: 0, egim: 0, fov: 74 };
    this.kontrolleriBagla();
    this.gozlem = new ResizeObserver(() => { if (!this.is && this.kip !== 'render' && this.kip !== 'bitti') this.sifirla(); });
    this.gozlem.observe(kap);
    this.calisiyor = true;
    this.etkin = true;
    const dongu = () => {
      if (!this.calisiyor) return;
      requestAnimationFrame(dongu);
      this.guvenliAdim();
    };
    requestAnimationFrame(dongu);
  }

  guvenliAdim() {
    try { this.adim(); } catch (h) {
      this.calisiyor = false;
      this.bildir({ durum: 'hata', mesaj: `Render yapılamadı: ${h.message ?? h}` });
    }
  }

  // Yapının üçgenleri bir kez hazırlanır (iç ve dış ayrı); mobilya odayla birlikte eklenir
  sahneKur(metin) {
    this.veri = JSON.parse(metin);
    this.yapi = ucgenle(this.veri.parcalar.map((p) => ({ m: p.m, geo: geometri(p) })));
    this.disYapi = this.disLambalar = this.kesikYapi = null;
    this.izle.uniforms.disZemin.value = this.veri.zeminKotu;
    this.camlar = this.veri.camlar;
    this.mobilya = null;
    this.denizKur(this.veri.arsa?.cevre);
  }

  // Denizin plan haritası; kenarı ~8 m'de yumuşar ki kıyı pürüzsüz, kumsal dar olsun
  denizKur(c) {
    const u = this.izle.uniforms, n = c?.deniz.length ? 1024 : 1, t = document.createElement('canvas'), r = t.getContext('2d');
    t.width = t.height = n;
    r.fillStyle = '#000'; r.fillRect(0, 0, n, n);
    this.denizBoy = 0;
    if (n > 1) {
      const k = n / (2 * c.boy), yol = new Path2D();
      for (const p of c.deniz) for (const h of [p.dis, ...p.delikler]) { h.forEach(([x, y], i) => yol[i ? 'lineTo' : 'moveTo']((x - c.orta[0] + c.boy) * k, (c.orta[1] + c.boy - y) * k)); yol.closePath(); }
      r.filter = `blur(${8 * k}px)`;
      r.fillStyle = '#fff'; r.fill(yol, 'evenodd');
      // yumuşatma haritanın kenarını karartır: kenar gözleri düz çizilir
      r.filter = 'none';
      r.save(); const e = Math.ceil(24 * k); r.beginPath(); r.rect(0, 0, n, n); r.rect(e, e, n - 2 * e, n - 2 * e); r.clip('evenodd');
      r.fillStyle = '#000'; r.fillRect(0, 0, n, n); r.fillStyle = '#fff'; r.fill(yol, 'evenodd'); r.restore();
      this.denizBoy = c.boy;
    }
    u.deniz.value?.dispose();
    const d = u.deniz.value = new THREE.CanvasTexture(t);
    d.flipY = false; d.generateMipmaps = false; d.minFilter = d.magFilter = THREE.LinearFilter; d.colorSpace = THREE.NoColorSpace;
    if (c) u.denizYer.value.set(c.orta[0], -c.orta[1], 0);
  }

  // Gerçek çevre açık mı; denizi ona göre açar
  gercekMi(a) {
    const c = this.veri.arsa?.cevre;
    this.gercek = !!c && !this.oda.dis?.kesik && (a.cevre ?? '').split(',').includes('gercek');
    this.izle.uniforms.denizYer.value.z = this.gercek ? this.denizBoy : 0;
    return this.gercek ? c : null;
  }

  // Dış görüntünün yapısı: subasman, çatı örtüsü ve cam eklenir, odaya bakmayan duvar ve döşeme yüzleri cephe boyası olur
  // gezi: açılan kanatlar (kapilar) yapıdan çıkar, yerlerine eşik konur
  disYapiKur(odalar, kapilar = [], v = this.veri) {
    const anahtar = (p) => JSON.stringify([p.dis, p.z0]), cikan = new Set(kapilar.map(anahtar));
    const y = ucgenle([
      ...kapilar.map((k) => ({ m: 'mermer', geo: esik(k) })),
      ...v.parcalar.filter((p) => !(p.m === 'kapi' && cikan.has(anahtar(p)))).map((p) => ({ m: p.cati ? 'cati' : p.m, geo: geometri(p) })),
      ...v.temel.map((p) => ({ m: p.m, geo: geometri(p) })),
      ...v.camlar.map((p) => ({ m: 'cam', geo: planGeometrisi(p) })),
    ]);
    const [duvar, tavan, cephe, cati] = ['duvar', 'tavan', 'cephe', 'cati'].map((m) => MALZEME.indexOf(m));
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), o = new THREE.Vector3();
    for (let i = 0; i < y.malzeme.length; i += 3) {
      const m = y.malzeme[i];
      if (m !== duvar && m !== tavan && m !== cati) continue;
      a.fromArray(y.konum, 3 * i); b.fromArray(y.konum, 3 * i + 3); c.fromArray(y.konum, 3 * i + 6);
      o.copy(a).add(b).add(c).divideScalar(3);
      const n = b.sub(a).cross(c.sub(a)).normalize();
      let yeni = m;
      if (m === cati) { if (n.y < -0.05) yeni = tavan; } else if (Math.abs(n.y) < 0.5) {
        const ic = odalar.some((d) => o.y > d.zemin - 0.4 && o.y < d.tavan + 0.4
          && [0.15, 0.5, 0.9].some((u) => sinirda(d.halkalar, [o.x + n.x * u, -(o.z + n.z * u)]) > 0));
        yeni = ic ? m : cephe;
      }
      y.malzeme.fill(yeni, i, i + 3);
    }
    return y;
  }

  // Kesintisiz gezi bütün evi tek sahnede kurar: bütün odaların eşyası, penceresiz yerlerin (akşam hepsinin) tavan ışığı
  geziKur(i, ayar) {
    const g = i.gezi, dis = this.oda.dis, u = this.izle.uniforms, eskiYapi = this.disYapi;
    this.izleyici = this.izleGezi;
    this.karoOrani = Math.min(this.karoOrani, 0.03); // bütün ev tek odadan pahalıdır
    this.disYapi = this.disYapiKur(dis.odalar, g.kapilar);
    this.mobilya = null;
    this.agacKur(this.oda.mobilya ?? [], 2.7);
    this.icYuzler(this.disYapi);
    const yanan = this.esyaKur(this.oda.mobilya ?? [], 2.7, ayar.aksam, ayar.led).isiklar;
    const lambalar = dis.odalar.filter((o) => (ayar.aksam ? ayar.tavanIsigi !== false || !this.lambaliMi(o, yanan) : !this.odaCamlari(o).length)).slice(0, LAMBA).map((o) => {
      const [x, y] = this.lambaYeri(o.halkalar), v = this.tavanBul(x, o.zemin + 1.95, -y);
      return [x, (v && v.distance < 4 ? o.zemin + 1.95 + v.distance : o.tavan) - 0.03, -y];
    });
    this.mobilya = null;
    this.agacKur(this.oda.mobilya ?? [], 2.7, lambalar, g.kapilar, this.cevreKur(ayar, i.kareler.map((k) => [k[0], k[1]])));
    this.disYapi = eskiYapi; // dış cephe görüntüsünde kapılar kapalıdır
    this.mobilya = null;
    if (ayar.aksam) u.lambaIsik.value.set(24, 21, 17); else u.lambaIsik.value.set(14, 12.6, 10.6);
    this.lambalariYaz(lambalar, u.lambaIsik.value, yanan);
    u.sekme.value = 5;
    u.kapiSayisi.value = g.kapilar.length;
    g.kapilar.forEach((k, n) => {
      u.kapiYer.value[n].set(k.x, k.z0, -k.y, k.en);
      u.kapiOlcu.value[n].set(k.z1 - k.z0, k.kal, 0, 0);
      u.kapiAci.value[n].set(Math.cos(k.aci), Math.sin(k.aci), Math.cos(k.aci), Math.sin(k.aci));
      u.kapiEski.value[n].copy(u.kapiAci.value[n]);
    });
    this.evCamlari = this.camlar.map((c) => {
      let en = [c.dis[0], c.dis[1]], boy = 0;
      c.dis.forEach((p, k) => { const q = c.dis[(k + 1) % c.dis.length], b = Math.hypot(q[0] - p[0], q[1] - p[1]); if (b > boy) { boy = b; en = [p, q]; } });
      return { en, x: (en[0][0] + en[1][0]) / 2, y: (en[0][1] + en[1][1]) / 2, z0: c.z0, z1: c.z1, alan: boy * (c.z1 - c.z0) };
    });
    this.goz.fov = 76;
    this.kaydirma = false;
  }

  // Mobilyanın üçgenleri ve yanan lambaları; led: dolap altı şeritleri
  esyaKur(mobilya, tavan, yaniyor = true, led = yaniyor) {
    const o = this.oda, halkalar = o.dis ? o.dis.odalar.map((x) => x.halkalar) : [o.halkalar], metin = JSON.stringify([mobilya, tavan, halkalar]);
    if (metin !== this.esya?.metin) {
      const p = mobilyaParcalari(mobilya, tavan, halkalar);
      this.esya = { metin, ag: ucgenle(p), isiklar: p.isiklar };
    }
    return { ag: this.esya.ag, isiklar: this.esya.isiklar.filter((l) => (l.led ? led : yaniyor)) };
  }

  lambaliMi(o, isiklar) { return isiklar.some((i) => i.yarim[0] ** 2 + i.yarim[2] ** 2 < 1e-6 && i.yer[1] > o.zemin && i.yer[1] < o.tavan + 0.5 && sinirda(o.halkalar, [i.yer[0], -i.yer[2]]) > 0); }

  // Işık kaynakları: paneller ([x, y, z], parlaklık) ve eşya lambaları. Sığmayanın en zayıfı atılır
  lambalariYaz(paneller, parlaklik, isiklar) {
    const u = this.izle.uniforms, doku = u.lambalar.value, v = doku.image.data, bos = LAMBA - paneller.length;
    paneller.forEach((l, i) => { v.set([...l, -0.36 * parlaklik.x, 0.36 * parlaklik.x, 0.36 * parlaklik.y, 0.36 * parlaklik.z, 0, 0, 0, 0, 0], 12 * i); });
    const secilen = isiklar.length > bos ? [...isiklar].sort((a, b) => b.guc - a.guc).slice(0, bos) : isiklar;
    secilen.forEach((l, i) => { v.set([...l.yer, l.guc, l.guc, l.guc * 0.80, l.guc * 0.55, l.r, ...l.yarim, 0], 12 * (paneller.length + i)); });
    doku.needsUpdate = true;
    u.lambaSayisi.value = paneller.length + secilen.length;
    u.isikli.value = (secilen.some((l) => !l.led) ? 1 : 0) + (secilen.some((l) => l.led) ? 2 : 0);
  }

  // Merdiven kovası ve kapı aralığı gibi odalara değmeyen ama evin içinde kalan yüzler cephe boyası olmaz: dört yanı kapalıysa içeridedir
  icYuzler(y) {
    const cephe = MALZEME.indexOf('cephe'), duvar = MALZEME.indexOf('duvar');
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), o = new THREE.Vector3(), isin = new THREE.Ray();
    for (let i = 0; i < y.malzeme.length; i += 3) {
      if (y.malzeme[i] !== cephe) continue;
      a.fromArray(y.konum, 3 * i); b.fromArray(y.konum, 3 * i + 3); c.fromArray(y.konum, 3 * i + 6);
      o.copy(a).add(b).add(c).divideScalar(3);
      const n = b.sub(a).cross(c.sub(a)).normalize();
      isin.origin.copy(o).addScaledVector(n, 0.03);
      const kapali = (x, yy, z) => { isin.direction.set(x, yy, z).normalize(); return !!this.agac.raycastFirst(isin, THREE.DoubleSide); };
      let kacan = kapali(0.01, 1, 0.02) ? 0 : 3;
      for (let k = 0; k < 12 && kacan < 3; k++) if (!kapali(Math.cos(k * Math.PI / 6 + 0.1), 0.06, Math.sin(k * Math.PI / 6 + 0.1))) kacan++;
      if (kacan < 3) y.malzeme.fill(duvar, i, i + 3); // açık kapıdan bir iki ışın kaçabilir
    }
  }

  // Kesintisiz gezide kamera, açılan kapılar ve kameraya yakın camlar her karede yenilenir. k: [x, y, z, aci, egim, icerde]
  geziKaresi(k, acilar) {
    const u = this.izle.uniforms;
    Object.assign(this.goz, { x: k[0], y: k[1], z: k[2], aci: k[3], egim: k[4] });
    this.icerde = !!k[5]; u.icerde.value = k[5];
    let oynar = false;
    acilar.forEach((a, n) => {
      const v = u.kapiAci.value[n], c = Math.cos(a), s = Math.sin(a);
      if (Math.abs(v.x - c) + Math.abs(v.y - s) > 1e-5) oynar = true;
      v.x = c; v.y = s;
    });
    this.kanatlariDondur(acilar);
    this.kapiDurgun = oynar ? 0 : (this.kapiDurgun ?? 0) + 1; // açılan kapıdan giren ışık değişir: eski ışık çabuk unutulur
    this.zaman.uniforms.gecmisTavan.value = Math.min(GECMIS, 12 + 6 * this.kapiDurgun);
    const camlar = this.evCamlari.filter((c) => c.z1 > k[2] - 1.9 && c.z0 < k[2] + 1.3)
      .map((c) => [c.alan / (0.6 + (c.x - k[0]) ** 2 + (c.y - k[1]) ** 2), c]).sort((a, b) => b[0] - a[0]).slice(0, 6);
    u.pencereSayisi.value = camlar.length;
    camlar.forEach(([, c], i) => {
      const [p, q] = c.en;
      u.pKose.value[i].set(p[0], c.z0, -p[1]); u.pU.value[i].set(q[0] - p[0], 0, -(q[1] - p[1])); u.pV.value[i].set(0, c.z1 - c.z0, 0);
    });
  }

  // Dönen kanatların köşeleri taşınır; ağacın kutuları yeniden hesaplanır, dallanması değişmez
  kanatlariDondur(acilar) {
    const yer = this.agac.geometry.attributes.position;
    let oynadi = false;
    this.kanatlar.forEach((v, n) => {
      if (Math.abs(v.aci - acilar[n]) < 1e-5) return; // ilk karede NaN: hepsi yerine konur
      v.aci = acilar[n]; oynadi = true;
      const c = Math.cos(v.aci), s = Math.sin(v.aci);
      for (let i = 0; i < v.konum.length; i += 3) {
        const x = v.konum[i], z = v.konum[i + 2];
        yer.setXYZ(v.ilk + i / 3, v.k.x + x * c - z * s, v.k.z0 + v.konum[i + 1], -v.k.y - x * s - z * c);
      }
    });
    if (!oynadi) return;
    this.agac.refit();
    this.izle.uniforms.bvh.value.updateFrom(this.agac);
  }

  // Dış cephede kamera ile bina arasına giren (ya da kameranın içinde kaldığı) komşular gizlenir: gömülüp 1 cm'ye basılır.
  // kameralar: bütün çekimin kameraları verilirse yapılar çekim ortasında kaybolmaz. geriGetir: artık engel olmayanlar döner
  komsulariGizle(kameralar, geriGetir = true) {
    if (!this.komsular?.length || !this.oda?.dis) return;
    const h = this.oda.halkalar[0], xs = h.map((p) => p[0]), ys = h.map((p) => p[1]), z = this.veri.zeminKotu, hedefler = [];
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    for (const i of [0, 0.5, 1]) for (const j of [0, 0.5, 1]) hedefler.push([x0 + (x1 - x0) * i, y0 + (y1 - y0) * j]);
    const kapatir = (b, k) => {
      if (k.z < b.ust + 1 && icindeMi(b.dis, k.x, k.y, 1)) return true;
      return hedefler.some(([hx, hy]) => b.dis.some((p, i) => {
        const q = b.dis[(i + 1) % b.dis.length], dx = hx - k.x, dy = hy - k.y, ex = q[0] - p[0], ey = q[1] - p[1], c = dx * ey - dy * ex;
        if (Math.abs(c) < 1e-9) return false;
        const t = ((p[0] - k.x) * ey - (p[1] - k.y) * ex) / c, s = ((p[0] - k.x) * dy - (p[1] - k.y) * dx) / c;
        return t > 0 && t < 1 && s >= 0 && s <= 1 && k.z + (z + 0.3 - k.z) * t < b.ust;
      }));
    };
    const yer = this.agac.geometry.attributes.position, alt = z - 0.3;
    let oynadi = false;
    for (const b of this.komsular) {
      const gizli = kameralar.some((k) => kapatir(b, k)) || (b.gizli && !geriGetir);
      if (gizli === b.gizli) continue;
      b.gizli = gizli; oynadi = true;
      b.y ??= Float32Array.from({ length: b.n }, (_, i) => yer.getY(b.ilk + i));
      for (let i = 0; i < b.n; i++) yer.setY(b.ilk + i, gizli ? (b.y[i] > alt + 0.1 ? alt - 0.01 : alt - 0.02) : b.y[i]);
    }
    if (!oynadi) return;
    yer.needsUpdate = true;
    this.agacEski = this.golgeEski = true; // ağaç ancak ışın izlenecekse tazelenir (`basla`): sade çizimde kamera takılmasın
  }

  // Yapı + mobilyanın üçgenleri tek ışın ağacına dizilir
  agacKur(mobilya, tavan, lambalar = [], kapilar = [], cevre = null) {
    const dis = this.oda.dis, metin = JSON.stringify([!!dis, dis?.kesik?.anahtar, mobilya, lambalar, kapilar, cevre?.metin]);
    if (metin === this.mobilya) return;
    this.mobilya = metin;
    if (dis?.kesik) {
      if (this.kesikYapi?.anahtar !== dis.kesik.anahtar) this.kesikYapi = { anahtar: dis.kesik.anahtar, yapi: this.disYapiKur(dis.odalar, [], dis.kesik) };
    } else if (dis) this.disYapi ??= this.disYapiKur(dis.odalar);
    const yapi = dis?.kesik ? this.kesikYapi.yapi : dis ? this.disYapi : this.yapi;
    const kanatlar = kapilar.map((k) => ucgenle(kanat(k)));
    const cevreParca = cevre?.kur(), cevreBina = cevreParca?.map((p) => p.bina), cevreAg = cevreParca && ucgenle(cevreParca);
    const ekler = [ucgenle(lambalar.map(([x, y, z]) => ({ m: 'isik', geo: new THREE.BoxGeometry(0.6, 0.02, 0.6).translate(x, y + 0.012, z) }))), ...(cevreAg ? [cevreAg] : [])], esya = this.esyaKur(mobilya, tavan).ag;
    const e = Object.fromEntries(['konum', 'normal', 'malzeme'].map((a) => [a, [esya, ...ekler].map((x) => x[a])]));
    const eBoy = e.malzeme.reduce((t, x) => t + x.length, 0);
    kanatlar.forEach((k) => k.normal.fill(0)); // dönerken yenilenmesin: üçgenin kendi normali kullanılır
    const birlestir = (a) => {
      const l = [yapi[a], ...e[a], ...kanatlar.map((k) => k[a])], s = new Float32Array(l.reduce((t, x) => t + x.length, 0));
      l.reduce((t, x) => { s.set(x, t); return t + x.length; }, 0);
      return s;
    };
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(birlestir('konum'), 3));
    const u = this.izle.uniforms;
    this.agac = new MeshBVH(geo, { strategy: SAH, maxLeafTris: 2 });
    this.agacEski = false; this.golgeEski = true;
    u.bvh.value.updateFrom(this.agac);
    const kose = new THREE.BufferAttribute(birlestir('normal'), 3), tur = new THREE.BufferAttribute(birlestir('malzeme'), 1);
    u.normaller.value.updateFrom(kose);
    u.malzemeler.value.updateFrom(tur);
    geo.setAttribute('kose', kose); geo.setAttribute('tur', tur);
    this.hizliAg.geometry.dispose(); this.hizliAg.geometry = geo;
    let ilk = yapi.malzeme.length + eBoy;
    this.kanatlar = kapilar.map((k, i) => { const v = { k, konum: kanatlar[i].konum, ilk, aci: NaN }; ilk += kanatlar[i].malzeme.length; return v; });
    this.yapiKose = yapi.malzeme.length;
    // Komşu binaların köşeleri: görüşü kapatan yere gömülür (`komsulariGizle`)
    this.komsular = [];
    if (this.gercek && cevreAg) {
      let yer = yapi.malzeme.length + eBoy - cevreAg.malzeme.length;
      cevreBina.forEach((b, i) => {
        const n = cevreAg.adet[i];
        if (b) { let ust = -1e9; for (let k = 0; k < n; k++) ust = Math.max(ust, geo.attributes.position.getY(yer + k)); this.komsular.push({ dis: b.dis, ilk: yer, n, ust, gizli: false }); }
        yer += n;
      });
    }
    this.ucgenSayisi = geo.attributes.position.count / 3;
    this.hazir = true;
  }

  // oda: {halkalar, zemin, tavan, mobilya}; ayar: {duvar, parke, fayans, kumas, dolap, aksam, lamba}
  odaKur(odaMetni, ayarMetni) {
    const oda = JSON.parse(odaMetni), a = JSON.parse(ayarMetni), u = this.izle.uniforms;
    this.oda = oda;
    this.odaMetni = odaMetni; this.ayarMetni = ayarMetni;
    this.izleyici = oda.dis ? this.izleDis : this.izle;
    this.aksam = a.aksam; this.icerde = false; u.kapiSayisi.value = 0; this.zaman.uniforms.gecmisTavan.value = GECMIS;
    this.malzemeKur(a);
    u.disZemin.value = oda.dis?.kesik ? oda.dis.kesik.zemin : this.veri.zeminKotu;
    const komsu = this.gercekMi(a);
    if (oda.dis) return this.disKur(a);
    u.sekme.value = 6;
    const tavanBoy = oda.tavan - oda.zemin;
    this.agacKur(oda.mobilya ?? [], tavanBoy, [], [], komsu && { metin: `komsu ${a.komsuBoy}`, kur: () => komsuParcalari(komsu, this.veri.zeminKotu, a.komsuBoy) });
    // Tavan lambanın üstündeki gerçek yüzeydir (çatı arasında eğimlidir)
    const orta = this.lambaYeri();
    const vurus = this.tavanBul(orta[0], oda.zemin + 1.95, -orta[1]);
    if (vurus && vurus.distance < 5) oda.tavan = oda.zemin + 1.95 + vurus.distance;

    // Odanın camları: gökyüzü ışığı bunlardan örneklenir; güneş en büyüğünden girer
    const dis = oda.halkalar[0], camlar = this.odaCamlari(oda);
    camlar.sort((x, y) => y.alan - x.alan);
    u.pencereSayisi.value = Math.min(camlar.length, PENCERE);
    camlar.slice(0, PENCERE).forEach((c, i) => {
      const [p, q] = c.en;
      u.pKose.value[i].set(p[0], c.z0, -p[1]);
      u.pU.value[i].set(q[0] - p[0], 0, -(q[1] - p[1]));
      u.pV.value[i].set(0, c.z1 - c.z0, 0);
    });

    // Güneş: gerçek yön çizimden bilinmiyor; en büyük camdan odaya eğik girer
    let yon = [0.5, -0.8];
    if (camlar.length) {
      const [p, q] = camlar[0].en, b = camlar[0].boy;
      yon = [(q[1] - p[1]) / b, -(q[0] - p[0]) / b];
      if (yon[0] * (orta[0] - camlar[0].m[0]) + yon[1] * (orta[1] - camlar[0].m[1]) > 0) yon = [-yon[0], -yon[1]];
    }
    const s = 0.62, x = yon[0] * Math.cos(s) - yon[1] * Math.sin(s), y = yon[0] * Math.sin(s) + yon[1] * Math.cos(s);
    u.gunesYon.value.set(x, 0.72, -y).normalize();
    if (a.gercekGunes) this.gunesYaz(a);
    if (a.aksam) {
      u.gunesIsik.value.set(0, 0, 0); u.gokUst.value.set(0.004, 0.007, 0.02); u.gokUfuk.value.set(0.02, 0.022, 0.035);
    } else {
      u.gunesIsik.value.set(17, 15.2, 12.6); u.gokUst.value.set(0.75, 1.25, 2.3); u.gokUfuk.value.set(2.1, 2.35, 2.6);
      if (a.gercekGunes) this.gunesRengi(a);
    }
    // Tavanda 60 × 60 cm ışık paneli
    const [lx, ly] = orta, r = 0.3, g = a.aksam || a.lamba || !camlar.length ? (a.aksam ? 22 : 14) : 0;
    u.lKose.value.set(lx - r, oda.tavan - 0.025, -ly - r);
    u.lU.value.set(2 * r, 0, 0); u.lV.value.set(0, 0, 2 * r);
    const lambalar = this.esyaKur(oda.mobilya ?? [], tavanBoy, a.aksam || a.lamba, a.led).isiklar, panel = a.aksam && a.tavanIsigi === false && this.lambaliMi(oda, lambalar) ? 0 : g;
    u.lIsik.value.set(panel, panel * 0.9, panel * 0.76);
    this.lambalariYaz(panel ? [[lx, oda.tavan - 0.025, -ly]] : [], u.lIsik.value, lambalar);

    this.pozBekliyor = true;
    this.sifirla();
  }

  // Oda oda malzeme (malzeme.dart malzemeListesi): plan haritası (hangi göz hangi oda) ve odaların malzeme satırları
  malzemeKur(a) {
    const odalar = (a.odalar ?? []).slice(0, 255), u = this.izle.uniforms, yer = JSON.stringify(odalar.map((o) => [o.zemin, o.halkalar]));
    if (yer !== this.haritaMetni) {
      this.haritaMetni = yer;
      const xs = odalar.flatMap((o) => o.halkalar[0].map((p) => p[0])), ys = odalar.flatMap((o) => o.halkalar[0].map((p) => p[1]));
      const goz = 0.05, x0 = odalar.length ? Math.min(...xs) - 0.5 : 0, y0 = odalar.length ? Math.min(...ys) - 0.5 : 0;
      const en = odalar.length ? Math.ceil((Math.max(...xs) + 0.5 - x0) / goz) : 1, boy = odalar.length ? Math.ceil((Math.max(...ys) + 0.5 - y0) / goz) : 1;
      const katlar = [];
      for (const z of odalar.map((o) => o.zemin).sort((p, q) => p - q)) if (!katlar.length || z - katlar.at(-1) > 0.5) katlar.push(z);
      katlar.splice(8);
      let v = new Uint8Array(en * boy * Math.max(1, katlar.length));
      const katNo = (z) => katlar.findLastIndex((k) => z > k - 0.3);
      odalar.forEach((o, n) => {
        const kat = Math.max(0, katNo(o.zemin)) * boy;
        for (let j = 0; j < boy; j++) {
          const y = y0 + (j + 0.5) * goz, k = [];
          for (const h of o.halkalar) h.forEach((p, i) => { const q = h[(i + 1) % h.length]; if ((p[1] > y) !== (q[1] > y)) k.push(p[0] + (q[0] - p[0]) * (y - p[1]) / (q[1] - p[1])); });
          k.sort((p, q) => p - q);
          for (let i = 0; i + 1 < k.length; i += 2) for (let x = Math.max(0, Math.ceil((k[i] - x0) / goz - 0.5)); x < en && x0 + (x + 0.5) * goz <= k[i + 1]; x++) v[(kat + j) * en + x] = n + 1;
        }
      });
      // Kapı ve pencere boşluğunun yanakları da odanındır: sınır 25 cm taşar, iki oda ortada buluşur
      for (let tur = 0; tur < 5; tur++) {
        const e = v.slice();
        for (let i = 0; i < v.length; i++) {
          if (e[i]) continue;
          const x = i % en, j = Math.floor(i / en) % boy;
          v[i] = (x && e[i - 1]) || (x < en - 1 && e[i + 1]) || (j && e[i - en]) || (j < boy - 1 && e[i + en]) || 0;
        }
      }
      this.harita = { v, en, boy, x0, y0, goz, katlar, katNo };
      u.odaHarita.value?.dispose();
      const t = new THREE.DataTexture(v, en, v.length / en, THREE.RedFormat, THREE.UnsignedByteType);
      t.unpackAlignment = 1; t.needsUpdate = true;
      u.odaHarita.value = t;
      u.haritaYer.value.set(x0, y0, goz); u.haritaBoy.value = boy; u.haritaKat.value = Math.max(1, katlar.length);
      u.katKot.value = Array.from({ length: 8 }, (_, i) => katlar[i] ?? 0);
    }
    const olcu = (m, yedek) => { const [p, q] = (m ?? yedek).split('x').map((v) => v / 100); return [Math.max(p, q), Math.min(p, q)]; };
    const desen = (m) => Math.max(0, ['tas', 'mermer', 'ahsap', 'beton'].indexOf(m));
    const b = new Float32Array(36 * (odalar.length + 1));
    [a, ...odalar].forEach((o, n) => {
      const renk = (r) => vektor(r ?? '#cccccc').toArray();
      let uzun = 0, yon = 0;
      o.halkalar?.[0].forEach((p, i, h) => { const q = h[(i + 1) % h.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l > uzun + 0.01) { uzun = l; yon = Math.atan2(q[1] - p[1], q[0] - p[0]); } });
      b.set([
        ...renk(o.duvar), o.zemin ?? this.oda?.zemin ?? 0,
        0, 0, 0, 0, 0, 0, 0, 0, // boş
        ...renk(o.parke), yon,
        ...renk(o.fayans), desen(o.fayans_desen),
        ...olcu(o.fayans_boy, '60x60'), ...olcu(o.duvar_fayans_boy, '30x60'),
        ...renk(o.duvar_fayans), desen(o.duvar_fayans_desen),
        ...renk(o.kumas), 0,
        ...renk(o.dolap), 0,
      ], 36 * n);
    });
    u.odaVeri.value?.dispose();
    const t = new THREE.DataTexture(b, 9, odalar.length + 1, THREE.RGBAFormat, THREE.FloatType);
    t.needsUpdate = true;
    u.odaVeri.value = t;
    this.yuzHaritasi(odalar);
    this.odaRenkleri = [a, ...odalar];
  }

  // Kendi rengi verilen duvar ve kolon yüzleri plan haritasına yazılır. Aynı yöne bakan iki yüz (kolonun önü ile arkasındaki duvar)
  // yakınsa göz, düzlemi daha yakın olanındır; bunun için boyasız yüzler de yarışır
  yuzHaritasi(odalar) {
    const { en, boy, x0, y0, goz, katlar, katNo } = this.harita, u = this.izle.uniforms, var_ = odalar.some((o) => o.yuzler);
    const v = new Uint16Array(var_ ? 4 * en * boy * Math.max(1, katlar.length) : 4), uzak = new Float32Array(var_ ? v.length : 0).fill(9), renkler = [0, 0, 0, 0];
    for (const o of odalar) for (const [x, y, nx, ny, yarim, r, m] of o.yuzler ?? []) {
      let no = 0;
      if (r) { no = renkler.length / 4; renkler.push(...vektor(r).toArray(), 1 + Math.max(0, ['boya', 'cita', 'tugla', 'tas', 'panel'].indexOf(m))); }
      const yon = Math.abs(nx) > Math.abs(ny) ? (nx > 0 ? 0 : 1) : ny > 0 ? 2 : 3, kat = Math.max(0, katNo(o.zemin)) * boy;
      const gx = Math.abs(ny) * (yarim + 0.1) + Math.abs(nx) * 0.25, gy = Math.abs(nx) * (yarim + 0.1) + Math.abs(ny) * 0.25;
      for (let j = Math.max(0, Math.floor((y - gy - y0) / goz)); j <= Math.min(boy - 1, Math.floor((y + gy - y0) / goz)); j++) {
        for (let i = Math.max(0, Math.floor((x - gx - x0) / goz)); i <= Math.min(en - 1, Math.floor((x + gx - x0) / goz)); i++) {
          const dx = x0 + (i + 0.5) * goz - x, dy = y0 + (j + 0.5) * goz - y, d = Math.abs(dx * nx + dy * ny - 0.025) + Math.max(0, Math.abs(dy * nx - dx * ny) - yarim);
          const k = 4 * ((kat + j) * en + i) + yon;
          if (d < 0.2 && d < uzak[k]) { uzak[k] = d; v[k] = no; }
        }
      }
    }
    u.yuzHarita.value?.dispose(); u.yuzVeri.value?.dispose();
    const h = new THREE.DataTexture(v, var_ ? en : 1, var_ ? v.length / 4 / en : 1, THREE.RGBAIntegerFormat, THREE.UnsignedShortType);
    h.internalFormat = 'RGBA16UI'; h.needsUpdate = true;
    const t = new THREE.DataTexture(new Float32Array(renkler), 1, renkler.length / 4, THREE.RGBAFormat, THREE.FloatType);
    t.needsUpdate = true;
    u.yuzHarita.value = h; u.yuzVeri.value = t;
  }

  // Noktanın odası (malzeme satırı); gölgelendiricideki odaNo ile aynı
  odaSirasi(x, y, z) {
    const h = this.harita, i = Math.floor((x - h.x0) / h.goz), j = Math.floor((y - h.y0) / h.goz);
    return i < 0 || j < 0 || i >= h.en || j >= h.boy ? 0 : h.v[(Math.max(0, h.katNo(z)) * h.boy + j) * h.en + i];
  }

  // Noktanın üstünde durduğu yüzün kendi rengi; gölgelendiricideki aramayla aynı
  yuzRengi(o, x, y, nx, ny) {
    let en = 0.2, renk = null;
    for (const [a, b, p, q, yarim, r] of o.yuzler ?? []) {
      if (p * nx + q * ny < 0.9) continue;
      const u = Math.abs((x - a) * p + (y - b) * q) + Math.max(0, Math.abs((y - b) * p - (x - a) * q) - yarim);
      if (u < en) { en = u; renk = r; }
    }
    return renk;
  }

  odaCamlari(oda) {
    const dis = oda.halkalar[0];
    const camlar = [];
    for (const c of this.camlar) {
      if (c.z1 < oda.zemin || c.z0 > oda.tavan) continue;
      const m = c.dis.reduce((t, p) => [t[0] + p[0] / c.dis.length, t[1] + p[1] / c.dis.length], [0, 0]);
      const uzak = Math.min(...dis.map((p, i) => parcayaUzaklik(m, p, dis[(i + 1) % dis.length])));
      if (uzak > 0.6) continue;
      let en = [c.dis[0], c.dis[1]], boy = 0;
      c.dis.forEach((p, i) => { const q = c.dis[(i + 1) % c.dis.length], b = Math.hypot(q[0] - p[0], q[1] - p[1]); if (b > boy) { boy = b; en = [p, q]; } });
      camlar.push({ en, boy, m, z0: c.z0, z1: c.z1, alan: boy * (c.z1 - c.z0) });
    }
    return camlar;
  }

  // Dış cephe: güneş yönü kullanıcıdan gelir; akşam odaların tavan ışıkları yanar
  disKur(a) {
    const u = this.izle.uniforms, dis = this.oda.dis;
    let lambalar = [];
    if (a.aksam) {
      this.disYapi ??= this.disYapiKur(dis.odalar);
      if (!this.disLambalar) {
        this.agacKur(this.oda.mobilya ?? [], 2.7);
        this.disLambalar = dis.odalar.slice(0, LAMBA).map((o) => {
          const [x, y] = this.lambaYeri(o.halkalar), v = this.tavanBul(x, o.zemin + 1.95, -y);
          return [x, (v && v.distance < 4 ? o.zemin + 1.95 + v.distance : o.tavan) - 0.03, -y];
        });
      }
      lambalar = this.disLambalar;
    }
    const tavan = dis.kesik ? 2.2 : 2.7, yanan = this.esyaKur(this.oda.mobilya ?? [], tavan, a.aksam, a.aksam && a.led).isiklar.map((l) => ({ ...l, guc: l.guc * 1.9 })); // kesik evde tavan yok: sarkıt asılmaz
    if (a.tavanIsigi === false) lambalar = lambalar.filter((_, i) => !this.lambaliMi(dis.odalar[i], yanan));
    this.agacKur(this.oda.mobilya ?? [], tavan, lambalar, [], dis.kesik ? null : this.cevreKur(a));
    if (this.yorunge) this.komsulariGizle([this.goz]);
    u.lambaIsik.value.set(42, 31, 20);
    this.lambalariYaz(lambalar, u.lambaIsik.value, yanan);
    const [desen, kRenk, kYer] = dis.kesik ? [] : (a.kaplama ?? '').split(',');
    u.kaplama.value = { cita: 2, tugla: 3, tas: 4, panel: 5 }[desen] ?? 0;
    if (desen) { u.kaplamaRenk.value = vektor(kRenk); u.kaplamaKot.value.set(...this.kaplamaArasi(kYer)); }
    u.pencereSayisi.value = 0; u.lIsik.value.set(0, 0, 0); u.sekme.value = 8;
    u.cepheRenk.value = vektor(a.cephe); u.catiRenk.value = vektor(a.cati);
    u.kiremit.value = a.kiremit ? 1 : 0; u.tasZemin.value = dis.kesik ? 2 : a.tasZemin ? 1 : 0;
    u.catiEksen.value = this.veri.parcalar.some((p) => p.cati && p.eksen === 'y') ? 1 : 0;
    this.gunesYaz(a);
    if (a.aksam) {
      u.gunesIsik.value.set(0, 0, 0); u.gokUst.value.set(0.05, 0.10, 0.32); u.gokUfuk.value.set(0.36, 0.27, 0.27);
    } else {
      u.gunesIsik.value.set(17, 15.2, 12.6); u.gokUst.value.set(0.55, 1.05, 2.3); u.gokUfuk.value.set(2.0, 2.3, 2.6);
      if (a.gercekGunes) this.gunesRengi(a);
    }
    if (dis.kesik) { u.gunesIsik.value.set(10.5, 9.7, 8.6); u.gokUst.value.set(1.9, 2.2, 2.7); u.gokUfuk.value.set(2.4, 2.5, 2.6); } // gölgeler odaları karartmasın
    this.pozBekliyor = true;
    this.sifirla();
  }

  // Güneşin yönü: açı planda +x'ten, yükseklik ufuktan (derece)
  gunesYaz(a) {
    const y = a.gunesYuksek * Math.PI / 180, g = a.gunesAci * Math.PI / 180;
    this.izle.uniforms.gunesYon.value.set(Math.cos(g) * Math.cos(y), Math.sin(y), -Math.sin(g) * Math.cos(y));
  }

  // Alçak güneş zayıf ve sarıdır
  gunesRengi(a) {
    const k = Math.min(1, Math.max(0, a.gunesYuksek / 30)), ara = (d, y) => d + (y - d) * k;
    this.izle.uniforms.gunesIsik.value.set(ara(9, 17), ara(5.4, 15.2), ara(2.4, 12.6));
  }

  // Dış çevre: ağaç, çit, araba, yürüyüş yolu; seçim değişmedikçe yeniden kurulmaz
  cevreKur(a, yol = null) {
    const c = Object.fromEntries((a.cevre ?? '').split(',').filter(Boolean).map((x) => [x, true])), komsu = this.gercekMi(a);
    if (!a.cevre) return null;
    const kur = () => [...cevreParcalari(c, { halka: this.oda.halkalar[0], odalar: this.oda.dis.odalar, zemin: this.veri.zeminKotu, parcalar: this.veri.parcalar, arsa: this.veri.arsa }, yol), ...(komsu ? komsuParcalari(komsu, this.veri.zeminKotu, a.komsuBoy) : [])];
    return { metin: JSON.stringify([c, yol, this.oda.halkalar, a.komsuBoy]), kur };
  }

  // Kaplanan cephenin kot aralığı: yer 'zemin' ilk kat, 'ust' onun üstü, yoksa hepsi
  kaplamaArasi(yer) {
    const kotlar = this.oda.dis.odalar.map((o) => o.zemin), ilk = Math.min(...kotlar), ust = Math.min(...kotlar.filter((z) => z > ilk + 1.5));
    const ara = Number.isFinite(ust) ? ust - 0.32 : 1e3;
    return yer === 'zemin' ? [-1e3, ara] : yer === 'ust' ? [ara, 1e3] : [-1e3, 1e3];
  }

  // Noktanın üstündeki ilk yapı yüzü; tavandan sarkan eşya sayılmaz
  tavanBul(x, y, z) {
    return this.agac.raycast(new THREE.Ray(new THREE.Vector3(x, y, z), new THREE.Vector3(0, 1, 0)), THREE.DoubleSide)
      .filter((v) => v.face.a < this.yapiKose).sort((a, b) => a.distance - b.distance)[0];
  }

  // Oda sınırına en uzak nokta
  lambaYeri(halkalar) {
    const h = halkalar ?? this.oda.halkalar, xs = h[0].map((p) => p[0]), ys = h[0].map((p) => p[1]);
    let en = -1, yer = h[0][0];
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    for (let i = 1; i < 30; i++) for (let j = 1; j < 30; j++) {
      const p = [x0 + (x1 - x0) * i / 30, y0 + (y1 - y0) * j / 30], u = sinirda(h, p);
      if (u > en) { en = u; yer = p; }
    }
    return yer;
  }

  // Oda içinde (x, y) kameranın yeri, aci bakış yönü, yuk eğim (0: varsayılan). Dışarıda (x, y) bakılan nokta, aci kameranın o noktadan yönü, yuk yükselme açısı, uzak uzaklığı.
  bak(x, y, aci, yuk = 0, uzak = 0) {
    this.yerles(x, y, aci, yuk, uzak);
    this.pozBekliyor = true;
    this.sifirla();
  }

  yerles(x, y, aci, yuk = 0, uzak = 0) {
    if (this.oda.dis) {
      this.yorunge = { x, y, z: this.oda.dis.hedefZ, aci, yuk, uzak };
      return this.yorungeyeKoy();
    }
    this.goz = { ...this.goz, x, y, aci, egim: yuk || (this.oda.mobilya?.length ? -0.13 : 0), z: Math.min(1.5, (this.oda.tavan - this.oda.zemin) * 0.62) + this.oda.zemin };
  }

  // Bina çevresinde dönen kamera; yere ve binanın içine girmez
  yorungeyeKoy() {
    const y = this.yorunge;
    this.yorungeSinirla(y);
    Object.assign(this.goz, yorungeYeri(y), { aci: y.aci + Math.PI, egim: -y.yuk });
    if (this.is?.tur !== 'video') this.komsulariGizle([this.goz], !this.hedefKam);
  }

  yorungeSinirla(y) {
    const o = this.oda, kesik = o.dis?.kesik, enAz = kesik ? o.tavan + 0.8 : o.zemin + 0.5; // kesik evde kamera duvarların içine inmez
    y.uzak = Math.max(kesik ? 4 : 3, Math.min(150, y.uzak));
    y.yuk = Math.max(Math.asin(Math.max(-1, Math.min(1, (enAz - y.z) / y.uzak))), Math.min(1.45, y.yuk));
  }

  // Fare ve klavye kameranın gideceği yeri değiştirir; kamera oraya yumuşak akar (kameraAk)
  hedef() { return this.hedefKam ??= { ...(this.oda.dis ? this.yorunge : this.goz) }; }

  kameraAk() {
    const simdi = performance.now(), dt = Math.min(100, simdi - (this.akis ?? simdi)), h = this.hedefKam;
    this.akis = simdi;
    if (!h) return;
    const g = this.oda.dis ? this.yorunge : this.goz, k = 1 - Math.exp(-dt / 70);
    let kalan = 0;
    for (const a of this.oda.dis ? ['x', 'y', 'aci', 'yuk', 'uzak'] : ['x', 'y', 'aci', 'egim']) { kalan = Math.max(kalan, Math.abs(h[a] - g[a])); g[a] += (h[a] - g[a]) * k; }
    if (kalan < 5e-4) { Object.assign(g, h); this.hedefKam = null; }
    if (this.oda.dis) this.yorungeyeKoy();
    if (kalan > 0) { this.hareket = simdi; this.sifirla(true); }
  }

  // Görüntüde tıklanan duvar ya da kolon yüzü panele bildirilir (renk seçimi için)
  yuzSec(e) {
    if (this.oda.dis) return;
    const k = this.tuval.getBoundingClientRect(), u = this.hizliDeger;
    this.kamerayiYaz(u, k.width, k.height);
    const d = new THREE.Vector3(((e.clientX - k.left) / k.width * 2 - 1) * u.tanGoz.value.x, (1 - (e.clientY - k.top) / k.height * 2) * u.tanGoz.value.y + u.kayma.value, -1).applyMatrix3(u.kameraYon.value).normalize();
    const v = this.agac.raycastFirst(new THREE.Ray(u.kameraYer.value.clone(), d), THREE.DoubleSide);
    if (!v || MALZEME[this.agac.geometry.attributes.tur.getX(v.face.a)] !== 'duvar') return;
    const n = v.face.normal.clone();
    if (n.dot(d) > 0) n.negate();
    if (Math.abs(n.y) < 0.5) this.bildir({ durum: 'yuz', x: v.point.x, y: -v.point.z, nx: n.x, ny: -n.z });
  }

  gorusAcisi(derece) { this.goz.fov = derece; this.sifirla(); }

  parlaklikAyarla(v) { this.parlaklik = v; this.gosterilmeli = true; }

  etkinlestir(v) { this.etkin = v; }

  kontrolleriBagla() {
    const t = this.tuval;
    let son = null, basilan = null;
    const kilitli = () => this.kip === 'render' || this.is || !this.oda || this.gezi;
    // Hızlı ön izleme dururken sürüklemek çevreye baktırır; bırakınca panele bildirilir (seçili durağın bakışı olur)
    let geziSon = null;
    t.addEventListener('pointerdown', (e) => { if (this.gezi?.kareler?.length && !this.gezi.oynuyor) { geziSon = [e.clientX, e.clientY]; t.setPointerCapture(e.pointerId); t.style.cursor = 'grabbing'; } });
    t.addEventListener('pointermove', (e) => {
      const g = this.gezi;
      if (!geziSon || !g?.kareler?.length || g.oynuyor) return;
      const k = 76 * Math.PI / 180 / Math.max(t.clientWidth, 1), b = g.bakis ??= g.kareler[Math.round(g.kare)].slice(3, 5);
      b[0] += (e.clientX - geziSon[0]) * k;
      b[1] = Math.max(-1, Math.min(0.7, b[1] + (e.clientY - geziSon[1]) * k));
      geziSon = [e.clientX, e.clientY];
      g.ciz = true;
    });
    const geziBirak = () => { if (geziSon && this.gezi?.bakis) this.bildir({ durum: 'gezi_bakis', aci: this.gezi.bakis[0], egim: this.gezi.bakis[1] }); geziSon = null; };
    t.addEventListener('pointerup', geziBirak);
    t.addEventListener('pointercancel', geziBirak);
    t.addEventListener('pointerdown', (e) => { if (kilitli()) return; son = [e.clientX, e.clientY]; basilan = [...son]; t.setPointerCapture(e.pointerId); t.focus(); t.style.cursor = 'grabbing'; });
    t.addEventListener('pointermove', (e) => {
      if (!son || kilitli()) return;
      if (this.oda.dis) {
        const y = this.hedef();
        y.aci -= (e.clientX - son[0]) * 0.006;
        y.yuk += (e.clientY - son[1]) * 0.004;
        son = [e.clientX, e.clientY];
        return this.yorungeSinirla(y);
      }
      const k = (this.goz.fov * Math.PI / 180) / Math.max(t.clientWidth, 1);
      const g = this.hedef();
      g.aci += (e.clientX - son[0]) * k;
      g.egim = Math.max(-1.2, Math.min(1.2, g.egim + (e.clientY - son[1]) * k));
      son = [e.clientX, e.clientY];
    });
    const birak = () => { son = null; t.style.cursor = 'grab'; };
    t.addEventListener('pointerup', (e) => { if (son && basilan && Math.hypot(e.clientX - basilan[0], e.clientY - basilan[1]) < 4) this.yuzSec(e); birak(); });
    t.addEventListener('pointercancel', birak);
    const yuru = (ileri, yana) => {
      if (this.oda.dis) { // ileri: yaklaş, yana: bakılan yeri kaydır
        const y = this.hedef(), k = yana * y.uzak * 0.15;
        y.uzak *= Math.exp(-ileri * 0.5);
        y.x -= Math.sin(y.aci) * k; y.y += Math.cos(y.aci) * k;
        return this.yorungeSinirla(y);
      }
      const g = this.hedef(), c = Math.cos(g.aci), s = Math.sin(g.aci);
      const p = [g.x + c * ileri + s * yana, g.y + s * ileri - c * yana];
      if (sinirda(this.oda.halkalar, p) >= 0.12) [g.x, g.y] = p;
    };
    t.addEventListener('wheel', (e) => { e.preventDefault(); if (kilitli()) return;
      // Dokunmatik yüzey çok sayıda küçük adım gönderir: yol adımın boyuyla orantılıdır
      const adim = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 300 : 1);
      yuru(-Math.max(-300, Math.min(300, adim)) * 0.002, 0); }, { passive: false });
    t.addEventListener('keydown', (e) => {
      const y = { ArrowUp: [0.15, 0], ArrowDown: [-0.15, 0], ArrowLeft: [0, -0.15], ArrowRight: [0, 0.15], w: [0.15, 0], s: [-0.15, 0], a: [0, -0.15], d: [0, 0.15] }[e.key];
      if (y && !kilitli()) { e.preventDefault(); yuru(...y); }
    });
  }

  // Kamera yolunun hızlı ön izlemesi: ışın izlenmez, ev düz boyayla ekran kartının kendi yöntemiyle çizilir; gerçek hızında oynar.
  // metin: {oda: dış cephenin oda verisi, ayar: renkler, kapilar: evdeki bütün kanatlar}
  geziYukle(metin) {
    if (!this.veri || this.is) return;
    const { oda, ayar, kapilar } = JSON.parse(metin), onceki = this.gezi;
    this.geziTemizle();
    const sahne = new THREE.Scene(), renk = { ...DUZ_RENK, cephe: ayar.cephe, cati: ayar.cati };
    this.malzemeKur(ayar);
    const odaRengi = { duvar: 'duvar', parke: 'parke', yer_fayansi: 'fayans', duvar_fayansi: 'duvar_fayans', kumas: 'kumas', dolap: 'dolap' }, bellek = new Map();
    const cozulen = (r) => { if (!bellek.has(r)) bellek.set(r, new THREE.Color(r)); return bellek.get(r); };
    const renkler = MALZEME.map((m) => new THREE.Color(renk[m] ?? '#cccccc')), camlar = [MALZEME.indexOf('cam'), MALZEME.indexOf('cam_esya'), MALZEME.indexOf('tul')];
    const boya = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const camBoya = new THREE.MeshBasicMaterial({ color: 0x9cc4d8, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide });
    const ag = (u, sec, malzeme) => {
      const n = u.malzeme.reduce((t, m) => t + sec(m), 0), konum = new Float32Array(3 * n), normal = new Float32Array(3 * n), c = new Float32Array(3 * n);
      let j = 0;
      u.malzeme.forEach((m, i) => {
        if (!sec(m)) return;
        for (let a = 0; a < 3; a++) { konum[j + a] = u.konum[3 * i + a]; normal[j + a] = u.normal[3 * i + a]; }
        const ad = odaRengi[MALZEME[m]];
        if (!ad) renkler[m].toArray(c, j);
        else if (i % 3 === 0) { // üçgenin ortası hangi odadaysa onun rengi
          const t = 3 * i, orta = (e) => (u.konum[t + e] + u.konum[t + 3 + e] + u.konum[t + 6 + e]) / 3 + u.normal[t + e] * 0.08, x = orta(0), y = orta(1), z = orta(2);
          const o = this.odaRenkleri[this.odaSirasi(x, -z, y)] ?? ayar, n = [u.normal[t], -u.normal[t + 2]];
          const r = cozulen((ad === 'duvar' && this.yuzRengi(o, x - n[0] * 0.08, -z - n[1] * 0.08, ...n)) || o[ad]);
          for (let a = 0; a < 3; a++) r.toArray(c, j + 3 * a);
        }
        j += 3;
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(konum, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
      return new THREE.Mesh(geo, malzeme);
    };
    const esya = this.esyaKur(oda.mobilya ?? [], 2.7).ag, dolu = (m) => (camlar.includes(m) ? 0 : 1), yapi = this.disYapiKur(oda.dis.odalar, kapilar);
    sahne.add(ag(yapi, dolu, boya), ag(yapi, (m) => 1 - dolu(m), camBoya), ag(esya, dolu, boya), ag(esya, (m) => 1 - dolu(m), camBoya));
    const zemin = new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2).translate(0, this.veri.zeminKotu - 0.01, 0), new THREE.MeshBasicMaterial({ color: 0x9aa388 }));
    const gunes = new THREE.DirectionalLight(0xffffff, 1.1);
    gunes.position.set(0.5, 1, 0.8);
    sahne.add(zemin, new THREE.HemisphereLight(0xffffff, 0xb5aea2, 2.3), gunes);
    const kanatlar = new Map(kapilar.map((k) => {
      const m = ag(ucgenle(kanat(k)), dolu, boya);
      m.position.set(k.x, k.z0, -k.y);
      m.rotation.y = k.aci;
      sahne.add(m);
      return [JSON.stringify([k.dis, k.z0]), { m, k }];
    }));
    this.gezi = { sahne, boya, camBoya, kanatlar, kamera: new THREE.PerspectiveCamera(50, 1, 0.05, 500), kareler: [], kare: 0, ciz: true };
    if (onceki?.yol) { this.geziYol(onceki.yol); this.geziKare(onceki.kare); }
  }

  // metin: {kareler: [[x, y, z, aci, egim, icerde]], kapilar, acilar} (GeziPlani)
  geziYol(metin) {
    const g = this.gezi;
    if (!g) return;
    const y = JSON.parse(metin);
    // Yolda açılan kapının menteşesi öbür uçta olabilir: kanat yarım tur dönük başlar
    for (const { m, k } of g.kanatlar.values()) { m.position.set(k.x, k.z0, -k.y); m.rotation.y = k.aci; }
    Object.assign(g, { yol: metin, kareler: y.kareler, acilar: y.acilar, acilan: y.kapilar.map((k) => {
      const v = g.kanatlar.get(JSON.stringify([k.dis, k.z0]));
      v?.m.position.set(k.x, k.z0, -k.y);
      return v?.m;
    }), bakis: null, oynuyor: false, ciz: true });
    g.kare = Math.min(g.kare, Math.max(0, g.kareler.length - 1));
  }

  geziKare(n) {
    const g = this.gezi;
    if (g) Object.assign(g, { kare: Math.max(0, Math.min(g.kareler.length - 1, n)), bakis: null, oynuyor: false, ciz: true });
  }

  geziOynat(oynasin) {
    const g = this.gezi;
    if (!g?.kareler.length) return;
    if (oynasin && g.kare >= g.kareler.length - 1) g.kare = 0;
    Object.assign(g, { oynuyor: oynasin, bas: performance.now() - g.kare / VIDEO_HIZ * 1000, bakis: null, ciz: true });
    this.geziBildir();
  }

  geziBildir() { this.bildir({ durum: 'gezi', kare: Math.round(this.gezi.kare), oynuyor: !!this.gezi.oynuyor }); }

  geziKapat() {
    if (!this.gezi) return;
    this.geziTemizle();
    this.sifirla();
  }

  geziTemizle() {
    this.gezi?.sahne.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    this.gezi = null;
  }

  geziCiz() {
    const g = this.gezi, olcek = Math.min(2, devicePixelRatio * 1.5), w = Math.round(this.kap.clientWidth * olcek), h = Math.round(this.kap.clientHeight * olcek), simdi = performance.now();
    if (!w || !h || this.is) return;
    if (g.oynuyor) {
      g.kare = (simdi - g.bas) / 1000 * VIDEO_HIZ;
      if (g.kare >= g.kareler.length - 1) { g.kare = g.kareler.length - 1; g.oynuyor = false; this.geziBildir(); }
      else if (simdi - (g.bildirildi ?? 0) > 120) { g.bildirildi = simdi; this.geziBildir(); }
      g.ciz = true;
    }
    if (this.tuval.width !== w || this.tuval.height !== h) { this.ciz.setPixelRatio(1); this.ciz.setSize(w, h, false); g.ciz = true; }
    if (!g.ciz) return;
    g.ciz = false;
    // Çizilen kare videonunkidir, ekran daha sık yenilenir: iki karenin arası alınır
    const i = Math.floor(g.kare), t = g.kare - i, a = g.kareler[i], b = g.kareler[Math.min(i + 1, g.kareler.length - 1)], ara = (p, q) => p + (q - p) * t;
    const k = g.kamera;
    if (a) {
      const [aci, egim] = g.bakis ?? [ara(a[3], b[3]), ara(a[4], b[4])];
      k.position.set(ara(a[0], b[0]), ara(a[2], b[2]), -ara(a[1], b[1]));
      k.rotation.set(egim, aci - Math.PI / 2, 0, 'YXZ');
      const j = Math.min(i + 1, g.acilar.length - 1);
      g.acilan.forEach((m, n) => { if (m) m.rotation.y = ara(g.acilar[i][n], g.acilar[j][n]); });
    }
    // Videoyla aynı 16:9 kadraj; pencere başka orandaysa kenarları boş kalır
    const en = Math.min(w, h * 16 / 9), boy = en * 9 / 16, x = (w - en) / 2, y = (h - boy) / 2;
    k.aspect = 16 / 9;
    k.fov = 2 * Math.atan(Math.tan(76 * Math.PI / 360) * 9 / 16) * 180 / Math.PI;
    k.updateProjectionMatrix();
    const c = this.ciz, eski = c.outputColorSpace;
    c.setRenderTarget(null);
    c.setViewport(0, 0, w, h); c.setScissorTest(false);
    c.setClearColor(0x111111); c.clear();
    c.setViewport(x, y, en, boy); c.setScissor(x, y, en, boy); c.setScissorTest(true);
    c.setClearColor(0xc4d6e6); c.clear();
    c.outputColorSpace = THREE.SRGBColorSpace; // ışın izleyici kendi dönüşümünü yapar, burada kütüphane yapar
    c.render(g.sahne, k);
    c.outputColorSpace = eski;
    c.setScissorTest(false); c.setViewport(0, 0, w, h); c.setClearColor(0x000000);
  }

  // 1: ışın izlenmez, sade çizim (ekran kartı zayıf bilgisayar); 2, 3: ışın izlenir. "Render al"ı değiştirmez
  kaliteAyarla(v) {
    if (this.kalite === v || !SEVIYE[v]) return;
    this.kalite = v;
    this.hizliOlcek = this.sadeOlcek = undefined;
    if (!this.is && this.kip !== 'render' && this.oda) { this.pozBekliyor = true; this.sifirla(); }
  }

  // Ön izlemenin çözünürlüğü: ekran pikselinin katı
  duranOlcek(w, h) { const s = SEVIYE[this.kalite]; return Math.min(Math.max(1, Math.min(s.kat, devicePixelRatio)), Math.sqrt(s.piksel / (w * h))); }

  // Birikimi baştan başlatır (kamera, ayar ya da boyut değişti)
  sifirla(yalnizKamera = false) {
    this.kip = 'onizleme';
    this.bekleyen = true;
    this.yalnizKamera = yalnizKamera;
    if (yalnizKamera) return;
    this.hedefKam = null;
    this.hizliVar = this.sadeVar = this.izliVar = false;
    this.golgeEski = true;
    for (const k of this.kayitlar) if (k) k.gecerli = false; // sahne ya da bakış değişti: eski ışık taşınmaz
  }

  // Son görüntü: w × h, n örnek; bitince PNG iner
  al(w, h, n, ad) {
    this.geziKapat();
    if (!this.hazir || !this.oda || this.is) return;
    this.sonDosyalar = null;
    this.hedefKam = null; this.hizliVar = this.sadeVar = this.sadeBildi = false; // render bitip ön izlemeye dönülünce panele yeniden bildirilir
    if (!this.izliVar) this.pozBekliyor = true;
    this.kip = 'render';
    this.son = { w, h, n, ad };
    this.bekleyen = true;
    this.basladi = performance.now();
  }

  // Toplu iş: {tur: 'resim' | '360' | 'video', w, h, n, ad, yazi, odalar: [{oda, ayar, fov}], isler: [{no: odalar sırası, ad, kareler: [[x, y, aci, yuk, uzak]]}]}
  // ikili: {adlar, ayniPoz}: iki seçeneğin aynı yerden alınan resmi yan yana tek PNG olur. kart (video): {giris | kapanis: {baslik, satirlar}, kose, logo: veri adresi, renk, muzik}
  // Resimde her iş tek kare ve tek PNG'dir, hepsi bir ZIP'te iner; 360'ta hepsi tek gezinti sayfasındadır (burada: kameranın o anki yerinden); videoda her iş bir çekimdir.
  async seri(metin) {
    this.geziKapat();
    if (!this.hazir || !this.oda || this.is) return;
    const is = JSON.parse(metin);
    this.sonDosyalar = null;
    this.geri = { oda: this.odaMetni, ayar: this.ayarMetni, goz: { ...this.goz }, yorunge: this.yorunge && { ...this.yorunge } };
    Object.assign(is, { sira: -1, dosyalar: [], biten: 0, toplam: is.isler.reduce((t, i) => t + i.kareler.length, 0), kareNo: 0 });
    this.is = is;
    this.kip = 'bitti';
    // Sekme arkadayken tarayıcı çizim döngüsünü durdurur; iş ayrı bir saatle sürer
    const kod = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 12)'], { type: 'text/javascript' }));
    this.saat = new Worker(kod);
    URL.revokeObjectURL(kod);
    this.saat.onmessage = () => { if (document.hidden && this.calisiyor) this.guvenliAdim(); };
    navigator.wakeLock?.request('screen').then((k) => { if (this.is === is) this.uyanik = k; else k.release(); }, () => {});
    try {
      if (is.tur === 'video') {
        is.yazici = await videoYazici(is.w, is.h, VIDEO_HIZ, (h) => { if (this.is === is) this.bildir({ durum: 'hata', mesaj: `Video yazılamadı: ${h.message ?? h}` }); }, is.kart?.muzik ? this.muzik : null);
        if (this.is !== is) return is.yazici.kapat();
        is.tuval = Object.assign(document.createElement('canvas'), { width: is.w, height: is.h });
        if (is.kart?.logo) is.logo = await createImageBitmap(await (await fetch(is.kart.logo)).blob());
        if (is.kart?.giris) await this.kartYaz(is, is.yazici, is.kart.giris, GIRIS_SURESI, false);
        if (this.is !== is) return; // yazı eklenirken durduruldu
      }
      this.sonrakiIs();
    } catch (h) { this.bildir({ durum: 'hata', mesaj: `${h.message ?? h}` }); }
  }

  sonrakiIs() {
    const is = this.is, i = is.isler[++is.sira];
    if (!i) return this.isBitir();
    if (is.oda !== i.no || i.gezi || is.gezdi) {
      const o = is.odalar[is.oda = i.no];
      this.odaKur(JSON.stringify(o.oda), JSON.stringify(o.ayar));
      this.goz.fov = o.fov;
      if (is.gezdi = !!i.gezi) this.geziKur(i, o.ayar);
    }
    is.kare = 0;
    if (is.tur !== 'video') { this.pozBekliyor = !(is.ikili?.ayniPoz && is.sira > 0); return this.kareyeKoy(is.n); }
    // Kamera bakışa göre yatayla görüntü kaydırma arasında geçerse kare sıçrar: çekim boyunca biri kullanılır
    if (!i.gezi) this.kaydirma = i.kareler.every((k) => Math.abs(k[3]) < 0.3);
    // Poz çekim boyunca yumuşak değişsin: önce yol üstündeki birkaç yerde ölçülür
    const olcum = Math.max(2, Math.ceil(i.kareler.length / 48) + 1);
    is.pozlar = [];
    is.pozYeri = Array.from({ length: olcum }, (_, k) => Math.round(k * (i.kareler.length - 1) / (olcum - 1)));
    this.gecmisVar = false;
    this.pozKaresi();
  }

  pozKaresi() {
    const is = this.is;
    is.olcum = true; is.kare = is.pozYeri[is.pozlar.length];
    this.kareyeKoy(8, 0.25);
  }

  kareyeKoy(n, oran = 1) {
    const is = this.is;
    this.hedefKam = null; this.hizliVar = false;
    const i = is.isler[is.sira], k = i.kareler[is.kare];
    if (is.tur === 'video' && !i.gezi && is.kare === 0 && this.oda.dis) {
      this.komsulariGizle(i.kareler.filter((_, n) => n % 6 === 0 || n === i.kareler.length - 1).map((q) => yorungeYeri({ x: q[0], y: q[1], z: this.oda.dis.hedefZ, aci: q[2], yuk: q[3] ?? 0, uzak: q[4] ?? 0 })));
    }
    if (i.gezi) this.geziKaresi(k, i.gezi.acilar[is.kare]); else if (i.burada) this.goz = { ...this.geri.goz }; else this.yerles(...k);
    this.son = { w: Math.round(is.w * oran), h: Math.round(is.h * oran), n };
    this.kip = is.tur === 'video' ? 'video' : 'render';
    this.bekleyen = true;
  }

  // Toplu işte bir karenin bütün örnekleri bitti
  kareBitti() {
    const is = this.is, i = is.isler[is.sira];
    if (is.tur !== 'video') {
      this.kip = 'bitti';
      this.goster();
      if (this.gercek) is.kaynak = KAYNAK;
      (is.tur === '360' ? this.tuval : this.kaynakli()).toBlob((b) => {
        if (!b) return this.bildir({ durum: 'hata', mesaj: 'Görüntü dosyaya çevrilemedi.' });
        is.dosyalar.push({ ad: is.tur === '360' ? i.yazi : i.ad, blob: b, yon: this.goz.aci });
        is.biten++;
        if (this.is === is) this.sonrakiIs();
      }, is.tur === '360' ? 'image/jpeg' : 'image/png', 0.92);
      return;
    }
    if (is.olcum) {
      this.pozOlc();
      is.pozlar.push(Math.log(this.poz));
      if (is.pozlar.length < is.pozYeri.length) return this.pozKaresi();
      is.olcum = false; is.kare = 0;
      return this.kareyeKoy(24); // ilk karenin geçmişi yoktur, çok örnekle başlar
    }
    const t = is.kare / Math.max(1, i.kareler.length - 1) * (is.pozlar.length - 1), a = Math.min(Math.floor(t), is.pozlar.length - 2);
    this.poz = Math.exp(is.pozlar[a] + (is.pozlar[a + 1] - is.pozlar[a]) * (t - a));
    this.goster(this.zamanla());
    this.kareYaz(i);
    is.biten++; is.kare++;
    if (is.kare < i.kareler.length) this.kareyeKoy(is.n); else this.sonrakiIs();
  }

  // Çekimlerin başı ve sonu kararır; mekân adı ilk saniyelerde görünür
  kareYaz(i) {
    const { tuval, w, h, kare, yazi, yazici } = this.is, c = tuval.getContext('2d'), sinir = (v) => Math.max(0, Math.min(1, v));
    c.globalAlpha = 1;
    c.drawImage(this.tuval, 0, 0, w, h);
    this.kaynakYaz(c, w, h);
    const y = i.yazilar ? i.yazilar.findLast((v) => v.kare <= kare) : { kare: 0, yazi: i.yazi }, gecen = kare - (y?.kare ?? 0);
    const gorunen = yazi && y ? sinir((gecen - 8) / 10) * sinir((76 - gecen) / 14) : 0;
    if (gorunen > 0) {
      c.globalAlpha = gorunen;
      c.font = `600 ${Math.round(h * 0.042)}px "Segoe UI", Arial, sans-serif`;
      c.textBaseline = 'alphabetic';
      c.shadowColor = 'rgba(0,0,0,0.75)'; c.shadowBlur = h * 0.014;
      c.fillStyle = '#fff';
      c.fillText(y.yazi, h * 0.07, h * 0.92, w - h * 0.14);
      c.shadowBlur = 0; c.shadowColor = 'transparent';
    }
    const { logo, kart } = this.is;
    if (logo && kart.kose) {
      const o = Math.min(h * 0.12 / logo.height, w * 0.18 / logo.width);
      c.globalAlpha = 0.92; c.imageSmoothingQuality = 'high';
      c.drawImage(logo, w - h * 0.04 - logo.width * o, h * 0.04, logo.width * o, logo.height * o);
    }
    const koyu = 1 - Math.min(sinir((kare + 1) / 10), sinir((i.kareler.length - kare) / 10));
    if (koyu > 0) { c.globalAlpha = koyu; c.fillStyle = '#000'; c.fillRect(0, 0, w, h); }
    yazici.ekle(tuval);
  }

  // Videonun başındaki ve sonundaki yazı: açık zeminde logo, başlık, renkli şerit ve alt satırlar. Başta sonu, sonda başı kararır (komşu çekim siyahtan açılır)
  async kartYaz(is, yazici, { baslik, satirlar }, sure, sonda) {
    const { w, h, tuval, logo } = is, c = tuval.getContext('2d'), n = Math.round(sure * VIDEO_HIZ), sinir = (v) => Math.max(0, Math.min(1, v));
    const yazi = (metin, boy, kalin) => { // sığmayan satır küçülür
      c.font = `${kalin} ${boy}px "Segoe UI", Arial, sans-serif`;
      const en = c.measureText(metin).width;
      if (en > w * 0.84) c.font = `${kalin} ${boy * w * 0.84 / en}px "Segoe UI", Arial, sans-serif`;
      c.fillText(metin, w / 2, 0);
    };
    const lo = logo ? Math.min(h * 0.28 / logo.height, w * 0.4 / logo.width) : 0, lh = logo ? logo.height * lo + h * 0.06 : 0;
    const bas = (h - lh - h * (baslik ? 0.13 : 0) - satirlar.length * h * 0.058) / 2;
    for (let i = 0; i < n; i++) {
      const g = sinir((i - 3) / 16), a = g * g * (3 - 2 * g);
      c.globalAlpha = 1; c.fillStyle = '#f4f2ee'; c.fillRect(0, 0, w, h);
      c.globalAlpha = a; c.imageSmoothingQuality = 'high';
      if (logo) c.drawImage(logo, (w - logo.width * lo) / 2, bas, logo.width * lo, logo.height * lo);
      c.save();
      c.textAlign = 'center'; c.textBaseline = 'alphabetic';
      c.translate(0, bas + lh + h * 0.065);
      if (baslik) {
        c.fillStyle = '#262626'; yazi(baslik, h * 0.068, 700);
        c.fillStyle = is.kart.renk; c.fillRect(w / 2 - h * 0.06 * a, h * 0.03, h * 0.12 * a, h * 0.006);
        c.translate(0, h * 0.1);
      }
      c.fillStyle = '#6b6b6b';
      for (const s of satirlar) { yazi(s, h * 0.036, 400); c.translate(0, h * 0.058); }
      c.restore();
      const koyu = 1 - (sonda ? sinir(i / 10) : sinir((n - 1 - i) / 10));
      if (koyu > 0) { c.globalAlpha = koyu; c.fillStyle = '#000'; c.fillRect(0, 0, w, h); }
      yazici.ekle(tuval);
      await yazici.yetis();
      if (!sonda && this.is !== is) return;
    }
    c.globalAlpha = 1;
  }

  // Videoya eklenecek müzik; bayt null: kaldırır. Saniyesini döner
  async muzikSec(bayt) {
    this.muzik = null;
    if (bayt) this.muzik = await muzikOku(bayt);
    return this.muzik?.duration ?? 0;
  }

  // İki seçenek tek resimde, arada ince boşluk; adları sol altlarında
  async ikiliResim(dosyalar, adlar) {
    const [a, b] = await Promise.all(dosyalar.map((d) => createImageBitmap(d.blob))), w = a.width, h = a.height, ara = Math.max(4, Math.round(h * 0.008));
    const t = Object.assign(document.createElement('canvas'), { width: 2 * w + ara, height: h }), c = t.getContext('2d');
    c.fillStyle = '#fff'; c.fillRect(0, 0, t.width, h);
    for (const [i, r] of [a, b].entries()) {
      const x = i * (w + ara), boy = h * 0.036, pay = h * 0.02;
      c.drawImage(r, x, 0); r.close();
      c.font = `600 ${boy}px "Segoe UI", Arial, sans-serif`; c.textBaseline = 'middle';
      const en = Math.min(c.measureText(adlar[i]).width, w * 0.7);
      c.fillStyle = 'rgba(20,20,20,0.72)'; c.beginPath(); c.roundRect(x + pay, h - pay - boy * 1.9, en + boy * 1.4, boy * 1.9, boy * 0.4); c.fill();
      c.fillStyle = '#fff'; c.fillText(adlar[i], x + pay + boy * 0.7, h - pay - boy * 0.92, en);
    }
    return new Promise((tamam, hata) => t.toBlob((v) => (v ? tamam(v) : hata(new Error('görüntü çevrilemedi'))), 'image/png'));
  }

  // Yarıda kesilen iş de verilir: biten görüntüler ya da videonun o ana kadarki bölümü
  async isBitir() {
    const is = this.is, sure = is.basladi ? (performance.now() - is.basladi) / 1000 : 0, yarim = is.biten < is.toplam;
    const yazici = is.yazici;
    is.yazici = null; // isBirak kapatmasın
    this.isBirak();
    const bas = yarim ? 'Yarıda kesildi: ' : '';
    try {
      if (is.tur === 'video') {
        if (is.biten < VIDEO_HIZ) { yazici?.kapat(); return this.bildir({ durum: 'onizleme' }); }
        this.paketleniyor = true; // kapanış yazısı ve müzik birkaç saniye sürer
        this.bildir({ durum: 'render', oran: 1, is: 'Video dosyası hazırlanıyor' });
        if (is.kart?.kapanis) await this.kartYaz(is, yazici, is.kart.kapanis, KAPANIS_SURESI, true);
        const dosya = await yazici.bitir();
        this.paketleniyor = false;
        indir(dosya, is.ad);
        this.bildir({ durum: 'bitti', sure, mesaj: `${bas}${Math.round(is.biten / VIDEO_HIZ + (is.kart?.giris ? GIRIS_SURESI : 0) + (is.kart?.kapanis ? KAPANIS_SURESI : 0))} saniyelik video indirildi` });
      } else {
        if (is.dosyalar.length < (is.ikili ? 2 : 1)) return this.bildir({ durum: 'onizleme' });
        if (is.ikili) {
          this.sonPng = await this.ikiliResim(is.dosyalar, is.ikili.adlar);
          indir(this.sonPng, is.ad);
          return this.bildir({ durum: 'bitti', sure, mesaj: 'Karşılaştırma görüntüsü indirildi' });
        }
        if (is.tur === '360') {
          indir(await gezintiSayfasi(is.dosyalar, is.kaynak), is.ad);
          return this.bildir({ durum: 'bitti', sure, mesaj: `${bas}${is.dosyalar.length} yerin 360° gezinti sayfası indirildi` });
        }
        this.sonDosyalar = is.dosyalar;
        indir(await zipYap(is.dosyalar), is.ad);
        this.bildir({ durum: 'bitti', sure, mesaj: `${bas}${is.dosyalar.length} görüntü tek ZIP dosyasında indirildi` });
      }
    } catch (h) {
      this.paketleniyor = false;
      yazici?.kapat();
      this.bildir({ durum: 'hata', mesaj: `Dosya hazırlanamadı: ${h.message ?? h}` });
    }
  }

  // Toplu işi kapatır, görüntüyü iş başlamadan önceki yere döndürür
  isBirak() {
    if (!this.is) return;
    this.is.yazici?.kapat();
    this.is = null;
    this.saat?.terminate(); this.saat = null;
    this.uyanik?.release().catch(() => {}); this.uyanik = null;
    for (const r of [...(this.gecmis ?? []), ...(this.kareler ?? [])]) r.dispose();
    this.gecmis = this.kareler = null; this.gecmisVar = false;
    if (!this.calisiyor) return;
    const g = this.geri;
    this.odaKur(g.oda, g.ayar);
    this.goz = g.goz; this.yorunge = g.yorunge;
  }

  // Yeni karenin ışığını önceki karelerinkiyle birleştirir
  zamanla() {
    const u = this.izle.uniforms, z = this.zaman.uniforms;
    this.gecmis ??= [0, 1].map(() => new THREE.WebGLRenderTarget(this.w, this.h, { depthBuffer: false, generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, type: THREE.FloatType, count: 3 }));
    const [eski, yeni] = this.gecmis;
    [z.isik.value, z.renk.value, z.normal_.value] = this.sonBirikim.textures;
    [z.gIsik.value, z.gRenk.value, z.gNormal.value] = eski.textures;
    z.gecmis.value = this.gecmisVar ? 1 : 0; z.ornek.value = this.ornek;
    for (const a of ['boyut', 'tanGoz', 'kameraYon', 'kameraYer']) z[a].value.copy(u[a].value);
    z.kayma.value = u.kayma.value;
    this.ciziver(this.zaman, yeni);
    this.gecmis.reverse();
    return yeni;
  }

  // Bitmiş kareyi (kareler[0]) geçmişiyle yumuşatıp ekrana verir, kamerayı sonraki kare için saklar
  kenarYumusat(renk) {
    const z = this.zaman.uniforms, y = this.yumusat.uniforms, [simdi, eski, yeni] = this.kareler;
    y.simdi.value = simdi.texture; y.eski.value = eski.texture; y.renk.value = renk;
    for (const a of ['boyut', 'tanGoz', 'eTan', 'kameraYon', 'eYon', 'kameraYer', 'eYer']) y[a].value.copy(z[a].value);
    for (const a of ['kayma', 'eKayma', 'gecmis']) y[a].value = z[a].value;
    y.adim.value = 0;
    this.ciziver(this.yumusat, yeni);
    y.simdi.value = yeni.texture; y.adim.value = 1;
    this.ciziver(this.yumusat, null);
    this.kareler = [simdi, yeni, eski];
    for (const [e, k] of [['eTan', 'tanGoz'], ['eYon', 'kameraYon'], ['eYer', 'kameraYer']]) z[e].value.copy(z[k].value);
    z.eKayma.value = z.kayma.value;
    this.izle.uniforms.kapiAci.value.forEach((v, n) => this.izle.uniforms.kapiEski.value[n].copy(v));
    this.gecmisVar = true;
  }

  // Ölçülen hız: bir pikselin bir örneği kaç saniye (0: henüz ölçülmedi)
  hiz() { return this.hizi ?? 0; }

  iptal() {
    if (this.is) return this.isBitir();
    this.pozBekliyor = true;
    this.sifirla();
    this.bildir({ durum: 'onizleme' });
  }

  hedefKur(w, h) {
    if (this.w === w && this.h === h) return;
    // Dilim orandır: küçük görüntüde büyüyen oran büyükte saniyeler sürer, Windows 2 sn'yi aşan çizimi yarıda keser
    if (this.w) this.karoOrani = Math.max(0.005, this.karoOrani * Math.min(1, this.w * this.h / (w * h)));
    for (const r of [...(this.birikim ?? []), ...(this.temiz ?? [])]) r.dispose();
    const ortak = { depthBuffer: false, generateMipmaps: false, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping };
    const yakin = { ...ortak, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, type: THREE.FloatType };
    this.birikim = [0, 1].map(() => new THREE.WebGLRenderTarget(w, h, { ...yakin, count: 3 }));
    this.temiz = [0, 1].map(() => new THREE.WebGLRenderTarget(w, h, { ...ortak, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, type: THREE.HalfFloatType }));
    this.w = w; this.h = h;
  }

  // Kameranın o anki yeri ve yönü, gölgelendirici değişkenlerine
  kamerayiYaz(u, w, h) {
    const g = this.goz;
    // Dar görüntüde (dikey) açı yükseklikten hesaplanır
    const yatay = Math.tan(g.fov * Math.PI / 360) * (w >= h ? 1 : w / h);
    u.tanGoz.value.set(yatay, yatay * h / w);
    const kure = this.kip === 'render' && this.is?.tur === '360'; // ufuk düz dursun diye kamera eğilmez
    this.izle.uniforms.panorama.value = this.arit.uniforms.panorama.value = kure ? 1 : 0;
    const kaydir = !kure && this.oda.dis && (this.kip === 'video' ? this.kaydirma : Math.abs(g.egim) < 0.32), egim = kaydir || kure ? 0 : g.egim;
    u.kayma.value = kaydir ? Math.tan(g.egim) : 0;
    const ileri = new THREE.Vector3(Math.cos(g.aci) * Math.cos(egim), Math.sin(egim), -Math.sin(g.aci) * Math.cos(egim));
    const sag = new THREE.Vector3().crossVectors(ileri, new THREE.Vector3(0, 1, 0)).normalize(), ust = new THREE.Vector3().crossVectors(sag, ileri);
    u.kameraYon.value.set(sag.x, ust.x, -ileri.x, sag.y, ust.y, -ileri.y, sag.z, ust.z, -ileri.z);
    u.kameraYer.value.set(g.x, g.z, -g.y);
  }

  basla() {
    let w, h;
    const hareketli = this.kip === 'onizleme' && performance.now() - (this.hareket ?? -1e9) < DURMA;
    if (this.kip === 'render' || this.kip === 'video') ({ w, h } = this.son);
    else {
      w = this.kap.clientWidth; h = this.kap.clientHeight;
      if (!w || !h) return false;
      const k = hareketli ? Math.min(1, Math.sqrt(HAREKET_PIKSEL[this.hareketBoyu] * (SEVIYE[this.kalite].hareket ?? 1) / (w * h))) : this.duranOlcek(w, h);
      w = Math.max(16, Math.round(w * k)); h = Math.max(16, Math.round(h * k));
    }
    this.duruldu = !hareketli && this.kip === 'onizleme' && this.hareketli; // hareketin temiz karesi, gürültülü ilk örneklerle değiştirilmez
    this.hareketli = hareketli;
    this.kareBas = performance.now();
    this.hedefKur(w, h);
    this.ciz.setPixelRatio(1);
    const u = this.izle.uniforms;
    if (this.agacEski) { this.agacEski = false; this.agac.refit(); u.bvh.value.updateFrom(this.agac); }
    this.kamerayiYaz(u, w, h);
    if (hareketli && this.hizliVar) u.tanGoz.value.multiplyScalar(1.35); // ekrana gelmez, ışığını verir: dönerken kadraja girecek yerler de izlenir
    u.boyut.value.set(w, h); u.sade.value = hareketli ? 1 : 0;
    this.ornek = 0; this.satir = 0; this.bekleyen = false; this.sonBitis = 0;
    u.tohum.value = (u.tohum.value + 1) % 1024;
    return true;
  }

  ciziver(malzeme, hedef) {
    this.levha.material = malzeme;
    this.ciz.setRenderTarget(hedef);
    this.ciz.render(this.sahne, this.kamera);
  }

  // Her ekran yenilemesinde bir dilim çizilir; sonraki dilim için ekran kartının bitirmesi beklenir (arayüz donmaz)
  adim() {
    if (this.etkin && this.gezi) return this.geziCiz();
    if (!this.etkin || !this.hazir || !this.oda) return;
    const gl = this.gl;
    if (this.kip === 'onizleme' || (this.kip === 'bitti' && !this.is)) this.kameraAk(); // biten görüntüden sonra fare yeniden ön izlemeye döndürür
    if (this.kip === 'onizleme') {
      // Sade çizim Seviye 1'in kendisidir; ötekilerde ilk izlenmiş kare gelene kadar ekranı doldurur
      if (this.kalite === 1 || !this.izliVar) this.sadeAdim(); else this.hizliAdim();
      if (this.kalite === 1) { this.gosterilmeli = false; return; }
      const m = this.izleyici === this.izleDis ? this.hizliDis : this.hizliIc;
      if (!this.izliVar && !m.olmadi && (!this.sadeVar || performance.now() - (this.hareket ?? -1e9) < DURMA)) return; // önce o gelsin
    }
    // Kuyrukta en çok iki dilim durur: biri çizilirken öteki hazır bekler, ekran kartı boş kalmaz
    while (this.citler.length && gl.clientWaitSync(this.citler[0].cit, 0, 0) !== gl.TIMEOUT_EXPIRED) {
      const { cit, bas, kareBas, oynarken } = this.citler.shift(), sure = performance.now() - bas;
      if (kareBas) { // kamera oynarken biten karenin süresi
        const s = performance.now() - kareBas;
        this.hareketBoyu = Math.max(0, Math.min(HAREKET_PIKSEL.length - 1, this.hareketBoyu + (s < 80 ? 1 : s > 170 ? -1 : 0)));
      }
      gl.deleteSync(cit);
      const [az, cok] = this.kip === 'render' || this.kip === 'video' ? [120, 260] : [70, 160];
      if (!oynarken) this.karoOrani = Math.max(0.005, Math.min(1, this.karoOrani * (sure < az ? 1.25 : sure > cok ? 0.75 : 1)));
    }
    if (this.citler.length >= 2 || this.is?.yazici?.dolu()) return;
    if (this.kip === 'onizleme' && this.hareketli && !this.bekleyen && performance.now() - this.hareket > DURMA) this.bekleyen = true;
    // Kamera oynarken başlanan kare atılmaz: yoksa tekerlek hızlı dönünce ekrana hiç kare gelmez
    const suren = this.yalnizKamera && this.hareketli && this.ornek === 0 && this.satir > 0;
    if (this.bekleyen && !suren && !this.basla()) return;
    const hedefOrnek = this.kip === 'render' || this.kip === 'video' ? this.son.n : this.hareketli ? 24 : SEVIYE[this.kalite].ornek;
    if (this.kip === 'bitti' || this.ornek >= hedefOrnek) {
      if (this.gosterilmeli) this.goster();
      return;
    }

    const iz = this.izleyici;
    if (!iz.derlendi) {
      if (!iz.derleniyor) {
        iz.derleniyor = true;
        this.bildir({ durum: 'hazirlaniyor' });
        this.levha.material = iz;
        this.ciz.compileAsync(this.sahne, this.kamera).then(() => { iz.derlendi = true; },
          (h) => this.bildir({ durum: 'hata', mesaj: `${h}` }));
      }
      return;
    }

    const u = this.izle.uniforms, [yeni, eski] = this.ornek % 2 ? [this.birikim[1], this.birikim[0]] : this.birikim;
    [u.eskiIsik.value, u.eskiRenk.value, u.eskiNormal.value] = eski.textures;
    u.ornek.value = this.ornek;
    const satir = Math.max(4, Math.min(this.h - this.satir, Math.ceil(this.h * (this.hizliVar && this.hareketli ? this.dilim : this.karoOrani))));
    yeni.scissorTest = true;
    yeni.scissor.set(0, this.satir, this.w, satir);
    const bas = performance.now();
    this.ciziver(iz, yeni);
    yeni.scissorTest = false;
    this.satir += satir;
    if (this.satir >= this.h) {
      this.satir = 0; this.ornek++; this.sonBirikim = yeni;
      if (!iz.acildi) { iz.acildi = true; this.bildir({ durum: 'onizleme' }); } // sürücü asıl derlemeyi ilk çizimde yapar
      const n = this.ornek, simdi = performance.now();
      if (this.sonBitis && !this.hareketli && !document.hidden) { const v = (simdi - this.sonBitis) / 1000 / (this.w * this.h); this.hizi = this.hizi ? this.hizi * 0.7 + v * 0.3 : v; }
      this.sonBitis = simdi;
      if (this.kip === 'video') {
        if (n === hedefOrnek) { this.isBildir(0); this.kareBitti(); }
      } else {
        if (this.pozBekliyor) { this.pozOlc(); this.pozBekliyor = !this.hareketli && n < 4; } // ilk kareler gürültülü: birkaç kez ölçülür
        if (n === hedefOrnek || n === 4 || (n < 4 && !this.duruldu) || n % (this.kip === 'render' ? 16 : 8) === 0 || this.hareketli) {
          if (this.kip !== 'onizleme' || !(this.hizliVar || this.sadeVar)) { this.goster(); if (this.hareketli) this.isikSakla(1); }
          else if (this.hareketli) { if (n === 1) this.hareketIsigi(); } // ekrana hızlı kareler gelir, bu yalnız ışığını verir
          else if (n >= YETER) { this.hizliVar = this.sadeVar = false; this.goster(); }
        }
        if (this.is) {
          this.isBildir(n / hedefOrnek);
          if (n === hedefOrnek) this.kareBitti();
        } else if (this.kip === 'render') {
          const gecen = (performance.now() - this.basladi) / 1000;
          this.bildir({ durum: 'render', oran: n / hedefOrnek, kalan: gecen / n * (hedefOrnek - n) });
          if (n === hedefOrnek) this.bitir(gecen);
        } else if (n === hedefOrnek && !this.hareketli) this.bildir({ durum: 'onizleme', oran: 1 });
      }
    }
    this.citler.push({ cit: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), bas, oynarken: this.hareketli, kareBas: this.hareketli && this.ornek === 1 && this.satir === 0 ? this.kareBas : 0 });
    gl.flush();
  }

  // kare: süren karenin biten oranı
  isBildir(kare) {
    // Çekimlerin karesi eş sürmez (ölçüldü): oda 1, dış cephe 0,2, bütün evin gezisi 1,8
    const is = this.is, simdi = performance.now();
    let kalanKare = is.biten + kare, biten = 0, toplam = 0;
    for (const i of is.isler) {
      const ag = i.gezi ? 1.8 : is.odalar[i.no].oda.dis ? 0.2 : 1, n = i.kareler.length;
      biten += ag * Math.min(n, kalanKare); toplam += ag * n; kalanKare = Math.max(0, kalanKare - n);
    }
    if (!is.basladi) { is.basladi = simdi; is.ilk = biten; }
    const gecen = (simdi - is.basladi) / 1000, yapilan = biten - is.ilk;
    this.bildir({ durum: 'render', oran: biten / toplam, is: `${is.sira + 1} / ${is.isler.length} · ${is.isler[is.sira].yazi}`,
      ...(yapilan > (is.tur === 'video' ? 3 : 0.2) ? { kalan: gecen / yapilan * (toplam - biten) } : {}) });
  }

  // Poz odanın ortanca aydınlığından bulunur (gökyüzü katılmaz); açık renkli yüzeyler patlamasın diye üstten sınırlanır
  pozOlc() { this.poz = this.pozBul(...this.sonBirikim.textures); }

  pozBul(isik, yuzey) {
    const u = this.goster_.uniforms;
    u.isik.value = isik; u.renk.value = yuzey;
    u.olcum.value = 1;
    this.ciziver(this.goster_, this.olcumHedefi);
    u.olcum.value = 0;
    const b = new Float32Array(64 * 36 * 4);
    this.ciz.readRenderTargetPixels(this.olcumHedefi, 0, 0, 64, 36, b);
    const l = [];
    for (let i = 0; i < b.length; i += 4) if (b[i + 1] > 0.5) l.push(b[i]);
    l.sort((x, y) => x - y);
    const dilim = (o) => Math.max(Math.exp(l[Math.floor((l.length - 1) * o)]), 1e-3);
    let poz = l.length ? Math.min(0.46 / dilim(0.5), 1.0 / dilim(0.85)) : 1;
    if (this.oda.dis?.kesik) poz *= 1.6; // ortanca çevredeki düz zemindir; o beyaza yakın dursun
    if (this.oda.dis && this.aksam && !this.icerde) poz *= 0.3; // akşam karanlık kalsın, pencereler parlasın
    return poz;
  }

  // Gren giderme; sonucu temiz ışık dokusudur
  arindir(kaynak_) {
    const [isik, renk, normal] = (kaynak_ ?? this.sonBirikim).textures, a = this.arit.uniforms, u = this.izle.uniforms;
    a.renk.value = renk; a.normal_.value = normal;
    a.tanGoz.value.copy(u.tanGoz.value); a.boyut.value.set(this.w, this.h); a.kameraYon.value.copy(u.kameraYon.value); a.kayma.value = u.kayma.value;
    let kaynak = isik;
    for (let i = 0; i < 5; i++) {
      a.isik.value = kaynak; a.adim.value = 1 << i; a.kenar.value = i === 4 ? 1 : 0;
      a.zamanli.value = kaynak_ ? 1 : 0;
      a.gren.value = (kaynak_ ? 1 : Math.max(0.05, 3.2 / Math.sqrt(this.ornek))) / (1 + 0.6 * i);
      this.ciziver(this.arit, this.temiz[i % 2]);
      kaynak = this.temiz[i % 2].texture;
    }
    return kaynak;
  }

  // kaynak_: videoda geçmişle birleştirilmiş kare
  goster(kaynak_) {
    // Boyu değişen tuval silinir: ancak yeni kare çizilirken değiştirilir. Oynarken küçük kare büyütülerek gösterilir, tuvalin boyu aynı kalır
    let w = this.w, h = this.h;
    if (this.hareketli && this.kip === 'onizleme') {
      const kw = this.kap.clientWidth || w, kh = this.kap.clientHeight || h, k = this.duranOlcek(kw, kh);
      w = Math.max(16, Math.round(kw * k)); h = Math.max(16, Math.round(kh * k));
    }
    if (this.tuval.width !== w || this.tuval.height !== h) this.ciz.setSize(w, h, false);
    const renk = (kaynak_ ?? this.sonBirikim).textures[1], kaynak = this.arindir(kaynak_);
    if (this.kip === 'onizleme' && !this.hareketli && this.ornek >= YETER) { this.isikSakla(0, kaynak); this.izliVar = true; }
    const g = this.goster_.uniforms;
    g.isik.value = kaynak; g.renk.value = renk; g.poz.value = this.poz * this.parlaklik;
    if (kaynak_) {
      this.kareler ??= [0, 1, 2].map(() => new THREE.WebGLRenderTarget(this.w, this.h, { depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, type: THREE.HalfFloatType }));
      this.ciziver(this.goster_, this.kareler[0]);
      this.kenarYumusat(renk);
    } else this.ciziver(this.goster_, null);
    this.gosterilmeli = false;
  }

  // İzlenmiş karenin arındırılmış ışığını kamerasıyla birlikte saklar; yer 0: duran temiz kare, 1: hareketteki küçük kare
  isikSakla(yer, kaynak = this.arindir(), yuzey = this.sonBirikim) {
    let k = this.kayitlar[yer];
    if (!k || k.h.width !== this.w || k.h.height !== this.h) {
      k?.h.dispose();
      k = this.kayitlar[yer] = { h: new THREE.WebGLRenderTarget(this.w, this.h, { depthBuffer: false, generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, type: THREE.HalfFloatType, count: 3 }),
        tan: new THREE.Vector2(), yon: new THREE.Matrix3(), yer: new THREE.Vector3() };
    }
    const u = this.izle.uniforms, s = this.sakla_.uniforms;
    s.isik.value = kaynak; [, s.renk.value, s.normal_.value] = yuzey.textures;
    this.ciziver(this.sakla_, k.h);
    k.tan.copy(u.tanGoz.value); k.yon.copy(u.kameraYon.value); k.yer.copy(u.kameraYer.value); k.kayma = u.kayma.value;
    k.gecerli = true;
  }

  // Hareketteki tek örnekli küçük kareler, videodaki gibi öncekilerin ışığıyla birleşir: gren ve parlaklık oynaması azalır
  hareketIsigi() {
    const u = this.izle.uniforms, z = this.zaman.uniforms, e = this.kayitlar[1];
    if (this.hGecmis?.[0].width !== this.w || this.hGecmis[0].height !== this.h) {
      this.hGecmis?.forEach((r) => r.dispose());
      this.hGecmis = [0, 1].map(() => new THREE.WebGLRenderTarget(this.w, this.h, { depthBuffer: false, generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, type: THREE.FloatType, count: 3 }));
      this.hGecmisVar = false;
    }
    const [eski, yeni] = this.hGecmis;
    [z.isik.value, z.renk.value, z.normal_.value] = this.sonBirikim.textures;
    [z.gIsik.value, z.gRenk.value, z.gNormal.value] = eski.textures;
    z.gecmis.value = this.hGecmisVar && e?.gecerli ? 1 : 0; z.ornek.value = 1; z.gecmisTavan.value = 24;
    for (const a of ['boyut', 'tanGoz', 'kameraYon', 'kameraYer']) z[a].value.copy(u[a].value);
    z.kayma.value = u.kayma.value;
    if (e) { z.eTan.value.copy(e.tan); z.eYon.value.copy(e.yon); z.eYer.value.copy(e.yer); z.eKayma.value = e.kayma; }
    this.ciziver(this.zaman, yeni);
    z.gecmisTavan.value = GECMIS;
    this.hGecmis.reverse();
    this.hGecmisVar = true;
    this.isikSakla(1, this.arindir(yeni), yeni);
  }

  // Yapıyı ekran kartının kendi yöntemiyle çizen program arkada derlenir
  hizliHazir(m) {
    if (!m.derlendi && !m.derleniyor) {
      m.derleniyor = true;
      this.levha.material = m.arka; this.hizliAg.material = m.yapi;
      Promise.all([this.ciz.compileAsync(this.sahne, this.kamera), this.ciz.compileAsync(this.hizliSahne, this.kamera)]).then(() => { m.derlendi = true; }, (h) => { m.olmadi = true; console.warn('hızlı çizim derlenemedi', h); });
    }
    return !!m.derlendi;
  }

  // Sade çizim: kamera oynarken her yenilemede, durunca kenarlar yumuşayana kadar çizilir; sonra ekran kartı boş kalır
  sadeAdim() {
    const m = this.izleyici === this.izleDis ? this.hizliDis : this.hizliIc, simdi = performance.now();
    if (!this.hizliHazir(m)) {
      if (this.kalite === 1 && !this.sadeBekler) { this.sadeBekler = true; this.bildir(m.olmadi ? { durum: 'hata', mesaj: 'Ekran kartı Seviye 1 çizimini hazırlayamadı. Grafik kalitesinden Seviye 2\'yi deneyin.' } : { durum: 'hazirlaniyor' }); }
      return;
    }
    const oynuyor = simdi - (this.hareket ?? -1e9) < DURMA;
    if (this.sadeVar && !oynuyor && !this.gosterilmeli && this.sadeKalan <= 0) return;
    const dt = simdi - (this.sadeSon ?? 0);
    this.sadeSon = simdi;
    if (oynuyor && this.sadeVar && dt < 400) { // ekran kartı yetişemezse kare küçülür
      this.sadeDt = (this.sadeDt ?? 16) * 0.85 + dt * 0.15;
      if (this.sadeDt > 36 && (this.sadeOlcek ?? 1) > 0.6) { this.sadeOlcek = Math.max(0.6, (this.sadeOlcek ?? 1) * 0.85); this.sadeDt = 20; }
    }
    this.sadeKalan = oynuyor || !this.sadeVar || this.gosterilmeli ? SADE_KARE : this.sadeKalan - 1;
    this.hizliKare(m, false, true);
    if (this.sadeBekler || (this.kalite === 1 && !this.sadeBildi)) { this.sadeBekler = false; this.sadeBildi = true; this.bildir({ durum: 'onizleme', oran: 1 }); }
  }

  sadeIsik(z, k) {
    const s = this.sade.uniforms, c = this.ciz, u = this.izle.uniforms, dis = this.oda.dis;
    if (this.golgeEski) { this.golgeEski = false; this.golgeKur(); this.ortamKur(); }
    [s.gIsik.value, s.gRenk.value, s.gNormal.value] = z.g.textures;
    for (const a of ['boyut', 'tanGoz', 'kay', 'kameraYon', 'kameraYer']) s[a].value.copy(k[a].value);
    s.kayma.value = k.kayma.value; s.dis.value = dis ? 1 : 0;
    this.ciziver(this.sade, z.kare[0]);
    const b = this.bulanik.uniforms;
    b.isik.value = z.kare[0].texture; [, b.gRenk.value, b.gNormal.value] = z.g.textures;
    this.ciziver(this.bulanik, z.isik);
  }

  // Güneşten bakan derinlik haritası; yalnız sahne ya da güneş değişince çizilir
  golgeKur() {
    const u = this.izle.uniforms, s = this.sade.uniforms, c = this.ciz, h = this.oda.halkalar[0], xs = h.map((p) => p[0]), ys = h.map((p) => p[1]), dis = this.oda.dis;
    s.golgeGoz.value = 0;
    if (!(u.gunesIsik.value.x > 0)) return;
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], alt = dis ? this.veri.zeminKotu : this.oda.zemin, ust = dis ? alt + 9 : this.oda.tavan;
    const yari = Math.hypot(x1 - x0, y1 - y0, ust - alt) / 2 + (dis ? (dis.kesik ? 2 : 12) : 0.3), uzak = 160, g = u.gunesYon.value;
    const sag = new THREE.Vector3(0, 1, 0).cross(g).normalize(), yuk = new THREE.Vector3().crossVectors(g, sag), m = new THREE.Vector3((x0 + x1) / 2, (alt + ust) / 2, -(y0 + y1) / 2);
    const satir = (v, b) => [v.x / b, v.y / b, v.z / b, -v.dot(m) / b];
    s.golgeM.value.set(...satir(sag, yari), ...satir(yuk, yari), ...satir(g.clone().negate(), uzak), 0, 0, 0, 1);
    if (!this.golgeHedef) {
      const d = new THREE.DepthTexture(GOLGE_BOY, GOLGE_BOY, THREE.FloatType);
      d.minFilter = d.magFilter = THREE.NearestFilter;
      this.golgeHedef = new THREE.WebGLRenderTarget(GOLGE_BOY, GOLGE_BOY, { generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture: d });
    }
    s.golge.value = null;
    this.hizliAg.material = this.golgeBoya;
    c.setRenderTarget(this.golgeHedef);
    c.clear(true, true, false);
    c.render(this.hizliSahne, this.kamera);
    s.golge.value = this.golgeHedef.depthTexture;
    s.golgeGoz.value = 2 * yari / GOLGE_BOY;
  }

  // Odada sekip dağılan ışık: pencere ve lambalardan giren toplam ışık, yüzeylerin yansıtıcılığıyla bütün odaya yayılır
  ortamKur() {
    const u = this.izle.uniforms, s = this.sade.uniforms, o = this.oda, dis = o.dis, t = new THREE.Vector3();
    s.camIsik.value.copy(u.lambaIsik.value).multiplyScalar(dis && this.aksam ? 0.05 : 0);
    if (dis) return;
    for (let i = 0; i < u.pencereSayisi.value; i++) {
      const e = new THREE.Vector3().crossVectors(u.pU.value[i], u.pV.value[i]);
      t.addScaledVector(u.gokUfuk.value, 0.5 * e.length()).addScaledVector(u.gunesIsik.value, 0.5 * Math.abs(e.dot(u.gunesYon.value)) / Math.PI);
    }
    const v = u.lambalar.value.image.data;
    for (let i = 0; i < u.lambaSayisi.value; i++) t.add(new THREE.Vector3(v[12 * i + 4], v[12 * i + 5], v[12 * i + 6]).multiplyScalar(v[12 * i + 3] < 0 ? 1 : 4));
    let alan = 0, cevre = 0;
    for (const h of o.halkalar) h.forEach((p, i) => { const q = h[(i + 1) % h.length]; alan += (p[0] * q[1] - q[0] * p[1]) / 2; cevre += Math.hypot(q[0] - p[0], q[1] - p[1]); });
    s.ortam.value.copy(t).multiply(new THREE.Vector3(1, 0.94, 0.84)).multiplyScalar(2.3 / (2 * Math.abs(alan) + cevre * Math.max(1, o.tavan - o.zemin)));
  }

  // Kamera oynarken ekrana gelen kareler: izleme arkada sürerken her ekran yenilemesinde kameranın son yeriyle çizilir
  hizliAdim() {
    const iz = this.izleyici, m = iz === this.izleDis ? this.hizliDis : this.hizliIc, simdi = performance.now();
    if (!iz.acildi || !this.hizliHazir(m)) return;
    if (!m.isindi && this.kayitlar[0]?.gecerli) { // sürücü asıl derlemeyi ilk çizimde yapar: ilk harekette takılmasın diye görüntü dururken bir kez boşa çizilir
      m.isindi = true;
      this.hizliKare(m, true);
      this.hizliVar = false;
      return;
    }
    if (simdi - (this.hareket ?? -1e9) > DURMA || !this.kayitlar.some((k) => k?.gecerli)) return;
    // Ekran akıcı kaldıkça ışığa daha çok, takılınca daha az iş verilir; o da yetmezse kare küçülür
    const dt = simdi - (this.hizliSon ?? 0);
    this.hizliSon = simdi;
    if (this.hizliVar && dt < 400) {
      this.hizliDt = (this.hizliDt ?? 16) * 0.8 + dt * 0.2;
      this.dilim = Math.max(0.03, Math.min(1, this.dilim * (this.hizliDt > 26 ? 0.9 : this.hizliDt < 19 ? 1.06 : 1)));
      if (this.dilim === 0.03 && this.hizliDt > 40) { this.hizliOlcek = Math.max(0.5, (this.hizliOlcek ?? 1) * 0.85); this.hizliDt = 26; }
    }
    this.hizliKare(m);
  }

  // bosa: ekrana verilmez
  // sade: ışık taşınmaz, SADE ile hesaplanır
  hizliKare(m, bosa = false, sade = false) {
    const kw = this.kap.clientWidth, kh = this.kap.clientHeight;
    if (!kw || !kh) return;
    const olcek = this.duranOlcek(kw, kh), k = olcek * ((sade ? this.sadeOlcek : this.hizliOlcek) ?? 1), W = Math.max(16, Math.round(kw * olcek)), H = Math.max(16, Math.round(kh * olcek));
    const w = Math.max(16, Math.round(kw * k)), h = Math.max(16, Math.round(kh * k)), u = this.hizliDeger, t = this.tasi.uniforms, g = this.goster_.uniforms, y = this.yumusat.uniforms, c = this.ciz;
    if (this.hizliHedef?.g.width !== w || this.hizliHedef.g.height !== h) {
      this.hizliBirak();
      const ortak = { generateMipmaps: false, type: THREE.HalfFloatType }, hedef = (f, e) => new THREE.WebGLRenderTarget(w, h, { ...ortak, minFilter: f, magFilter: f, depthBuffer: false, ...e });
      this.hizliHedef = { g: hedef(THREE.NearestFilter, { count: 3, depthBuffer: true, type: THREE.FloatType }), isik: hedef(THREE.LinearFilter), kare: [0, 1, 2].map(() => hedef(THREE.LinearFilter)) };
      this.hizliVar = this.sadeVar = false;
    }
    const z = this.hizliHedef;
    g.poz.value = (sade ? this.sadePoz : this.poz) * this.parlaklik; g.olcum.value = 0;
    y.gecmis.value = 1;
    if (sade) {
      if (!this.sadeVar) { y.gecmis.value = 0; this.hizliNo = 0; }
      this.hizliVar = false;
    } else if (!this.hizliVar) { // ilk hızlı kare, ekrandaki duran karenin devamıdır
      const e = this.kayitlar[0];
      if (e?.gecerli) {
        [g.isik.value, g.renk.value] = e.h.textures;
        this.ciziver(this.goster_, z.kare[1]);
        y.eTan.value.copy(e.tan); y.eYon.value.copy(e.yon); y.eYer.value.copy(e.yer); y.eKayma.value = e.kayma;
      } else y.gecmis.value = 0;
      if (e?.gecerli && this.kayitlar[1]) this.kayitlar[1].gecerli = false; // duran kare daha yeni ve temizdir
      this.hizliVar = true; this.hizliNo = 0;
    }
    this.kamerayiYaz(u, w, h);
    u.boyut.value.set(w, h);
    const i = ++this.hizliNo % 16 + 1, halton = (b) => { let f = 1, r = 0; for (let n = i; n > 0; n = Math.floor(n / b)) { f /= b; r += f * (n % b); } return r - 0.5; };
    u.kay.value.set(halton(2), halton(3));
    // Yüzeyler
    this.levha.material = m.arka; this.hizliAg.material = m.yapi;
    c.setRenderTarget(z.g);
    c.clear(false, true, false);
    c.render(this.sahne, this.kamera);
    c.render(this.hizliSahne, this.kamera);
    // Işık
    if (sade) this.sadeIsik(z, u); else {
    [t.gIsik.value, t.gRenk.value, t.gNormal.value] = z.g.textures;
    for (const a of ['boyut', 'tanGoz', 'kay', 'kameraYon', 'kameraYer']) t[a].value.copy(u[a].value);
    t.kayma.value = u.kayma.value;
    this.kayitlar.forEach((e, n) => {
      t[`var${n}`].value = e?.gecerli ? 1 : 0;
      if (!e?.gecerli) return;
      [t[`isik${n}`].value, t[`renk${n}`].value, t[`normal${n}`].value] = e.h.textures;
      t[`tan${n}`].value.copy(e.tan); t[`yon${n}`].value.copy(e.yon); t[`yer${n}`].value.copy(e.yer); t[`kayma${n}`].value = e.kayma;
    });
    this.ciziver(this.tasi, z.isik);
    }
    if (sade && !this.sadeVar) { this.sadeVar = true; g.poz.value = (this.sadePoz = this.pozBul(z.isik.texture, z.g.textures[1])) * this.parlaklik; }
    g.isik.value = z.isik.texture; g.renk.value = z.g.textures[1];
    this.ciziver(this.goster_, z.kare[0]);
    // Kenar yumuşatma: önceki kareler
    y.simdi.value = z.kare[0].texture; y.eski.value = z.kare[1].texture; y.renk.value = z.g.textures[1]; y.adim.value = 0;
    for (const a of ['boyut', 'tanGoz', 'kameraYon', 'kameraYer']) y[a].value.copy(u[a].value);
    y.kayma.value = u.kayma.value;
    this.ciziver(this.yumusat, z.kare[2]);
    if (bosa) return;
    if (this.tuval.width !== W || this.tuval.height !== H) { c.setPixelRatio(1); c.setSize(W, H, false); }
    g.isik.value = z.kare[2].texture; g.olcum.value = 2;
    this.ciziver(this.goster_, null);
    g.olcum.value = 0;
    z.kare = [z.kare[0], z.kare[2], z.kare[1]];
    y.eTan.value.copy(u.tanGoz.value); y.eYon.value.copy(u.kameraYon.value); y.eYer.value.copy(u.kameraYer.value); y.eKayma.value = u.kayma.value;
    this.gosterilmeli = false;
  }

  hizliBirak() {
    this.hGecmis?.forEach((r) => r.dispose());
    this.hGecmis = null;
    if (this.hizliHedef) for (const r of [this.hizliHedef.g, this.hizliHedef.isik, ...this.hizliHedef.kare]) r.dispose();
    this.hizliHedef = null;
  }

  // Gerçek çevre görünüyorsa sağ alta harita kaynağını yazar
  kaynakYaz(c, w, h) {
    if (!this.gercek) return;
    c.save();
    c.globalAlpha = 0.85; c.font = `${Math.max(9, Math.round(h * 0.017))}px "Segoe UI", Arial, sans-serif`;
    c.textAlign = 'right'; c.textBaseline = 'alphabetic'; c.shadowColor = 'rgba(0,0,0,0.8)'; c.shadowBlur = h * 0.006; c.fillStyle = '#fff';
    c.fillText(KAYNAK, w - h * 0.015, h - h * 0.015);
    c.restore();
  }

  kaynakli() {
    if (!this.gercek) return this.tuval;
    const t = document.createElement('canvas'), c = t.getContext('2d');
    t.width = this.tuval.width; t.height = this.tuval.height;
    c.drawImage(this.tuval, 0, 0);
    this.kaynakYaz(c, t.width, t.height);
    return t;
  }

  bitir(sure) {
    this.kip = 'bitti';
    this.kaynakli().toBlob((b) => {
      if (!b) return this.bildir({ durum: 'hata', mesaj: 'Görüntü dosyaya çevrilemedi.' });
      this.sonPng = b;
      indir(b, this.son.ad);
      this.bildir({ durum: 'bitti', sure });
    }, 'image/png');
  }

  // Son "Render al" görüntüsü, teklife eklemek için
  async png() {
    return this.sonPng ? new Uint8Array(await this.sonPng.arrayBuffer()) : null;
  }

  // Son toplu işin i. görüntüsü, sunuma eklemek için
  async dosya(i) {
    const d = this.sonDosyalar?.[i];
    return d ? new Uint8Array(await d.blob.arrayBuffer()) : null;
  }

  yokEt() {
    this.calisiyor = false;
    this.geziTemizle();
    this.isBirak();
    this.gozlem.disconnect();
    this.hizliBirak();
    for (const r of [...(this.birikim ?? []), ...(this.temiz ?? []), ...this.kayitlar.filter(Boolean).map((k) => k.h), this.olcumHedefi, ...(this.golgeHedef ? [this.golgeHedef] : [])]) r.dispose();
    this.ciz.dispose();
    this.ciz.forceContextLoss();
    this.tuval.remove();
  }
}

// [{m, geo}] -> düz diziler: köşe yerleri, normalleri ve malzeme sırası
function ucgenle(parcalar) {
  const g = parcalar.map(({ m, geo }) => ({ no: MALZEME.indexOf(m), geo: geo.index ? geo.toNonIndexed() : geo }));
  const n = g.reduce((t, p) => t + p.geo.attributes.position.count, 0);
  const s = { konum: new Float32Array(3 * n), normal: new Float32Array(3 * n), malzeme: new Float32Array(n), adet: g.map((p) => p.geo.attributes.position.count) };
  let i = 0;
  for (const { no, geo } of g) {
    s.konum.set(geo.attributes.position.array, 3 * i);
    s.normal.set(geo.attributes.normal.array, 3 * i);
    const k = geo.attributes.kivrim; // perdede pilenin koyuluğu normalin boyunda taşınır
    if (k) for (let j = 0; j < k.count; j++) for (let a = 0; a < 3; a++) s.normal[3 * (i + j) + a] *= k.getX(j);
    s.malzeme.fill(no, i, i += geo.attributes.position.count);
    geo.dispose();
  }
  return s;
}

const yorungeYeri = (y) => ({ x: y.x + Math.cos(y.aci) * Math.cos(y.yuk) * y.uzak, y: y.y + Math.sin(y.aci) * Math.cos(y.yuk) * y.uzak, z: y.z + Math.sin(y.yuk) * y.uzak });

// Nokta halkanın içinde ya da sınırına [pay] metreden yakın mı
function icindeMi(halka, x, y, pay = 0) {
  let ic = false;
  for (let i = 0; i < halka.length; i++) {
    const a = halka[i], b = halka[(i + 1) % halka.length], ex = b[0] - a[0], ey = b[1] - a[1];
    if ((a[1] > y) !== (b[1] > y) && x < ex * (y - a[1]) / ey + a[0]) ic = !ic;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (y - a[1]) * ey) / (ex * ex + ey * ey || 1)));
    if (Math.hypot(x - a[0] - t * ex, y - a[1] - t * ey) < pay) return true;
  }
  return ic;
}

const geometri = (p) => (p.kesit ? kesitGeometrisi(p) : planGeometrisi(p));

// Kapı kanadı menteşeye göre: x menteşeden dışarı, y yukarı, z kalınlık; iki yüzünde kol
function kanat(k) {
  const kutu = (m, x0, x1, y0, y1, z0, z1) => ({ m, geo: new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2) });
  const z = k.kal / 2, u = k.en;
  return [kutu('kapi', 0, u, 0, k.z1 - k.z0, -z, z), ...[1, -1].flatMap((y) => {
    const b = (x0, x1, y0, y1, a, c) => kutu('metal', x0, x1, y0, y1, Math.min(y * a, y * c), Math.max(y * a, y * c));
    return [b(u - 0.085, u - 0.045, 0.94, 1.1, z, z + 0.006), b(u - 0.073, u - 0.057, 1.032, 1.048, z, z + 0.05), b(u - 0.185, u - 0.057, 1.031, 1.049, z + 0.038, z + 0.052)];
  })];
}

// Açılan kapının altındaki eşik: kanadın poligonu duvar kalınlığınca genişler
function esik(k) {
  const c = Math.cos(k.aci), s = Math.sin(k.aci), p = (u, w) => [k.x + c * u - s * w, k.y + s * u + c * w];
  return planGeometrisi({ dis: [p(0, -0.1), p(k.en, -0.1), p(k.en, 0.1), p(0, 0.1)], z0: k.z0 - 0.02, z1: k.z0 + 0.008 });
}

// Halkaların içindeyse sınıra uzaklık, dışındaysa -1
function sinirda(halkalar, p) {
  let ic = false, en = Infinity;
  for (const h of halkalar) h.forEach((a, i) => {
    const b = h[(i + 1) % h.length];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) ic = !ic;
    en = Math.min(en, parcayaUzaklik(p, a, b));
  });
  return ic ? en : -1;
}

function parcayaUzaklik(p, a, b) {
  const x = b[0] - a[0], y = b[1] - a[1], u = x * x + y * y;
  const t = u ? Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / u)) : 0;
  return Math.hypot(p[0] - a[0] - t * x, p[1] - a[1] - t * y);
}

window.insaatRender = { olustur: (kap, bildir) => new OdaRenderi(kap, bildir) };
