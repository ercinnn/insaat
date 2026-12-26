// Eleman JSON'undan three.js geometrisi; 3B görüntüleyici ve oda renderı birlikte kullanır.
import * as THREE from 'three';

// Plan poligonu z0..z1 arasında düşey uzatılır. Plan (x, y) -> dünya (x, z, -y).
export function planGeometrisi(e) {
  const sekil = new THREE.Shape(e.dis.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const d of e.delikler ?? []) sekil.holes.push(new THREE.Path(d.map(([x, y]) => new THREE.Vector2(x, y))));
  const geo = new THREE.ExtrudeGeometry(sekil, { depth: Math.max(e.z1 - e.z0, 0.001), bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, e.z0, 0);
  return geo;
}

// Düşey kesit (çatı kabuğu, alın duvarı): (eksen boyunca konum, yükseklik) poligonu
// e.ara aralığında yatay uzatılır.
export function kesitGeometrisi(e) {
  const isaret = e.eksen === 'x' ? 1 : -1; // y ekseni dünyada -z yönündedir
  const sekil = new THREE.Shape(e.kesit.map(([a, z]) => new THREE.Vector2(isaret * a, z)));
  const [b0, b1] = e.ara;
  const geo = new THREE.ExtrudeGeometry(sekil, { depth: b1 - b0, bevelEnabled: false, curveSegments: 1 });
  if (e.eksen === 'x') {
    // şekil XY = dünya (x, yükseklik); uzatma +z: plan y aralığı [b0, b1] -> dünya z [-b1, -b0]
    geo.translate(0, 0, -b1);
  } else {
    // şekil X = dünya z (= -plan y); uzatma ekseni dünya x'e çevrilir
    geo.rotateY(-Math.PI / 2);
    geo.translate(b1, 0, 0);
  }
  return geo;
}
