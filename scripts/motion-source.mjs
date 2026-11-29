import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export async function loadSkeleton(path, retainSkin = false) {
  const buffer = readFileSync(path);
  const jsonEnd = 20 + buffer.readUInt32LE(12);
  const gltf = JSON.parse(buffer.subarray(20, jsonEnd));
  if (retainSkin) {
    for (const mesh of gltf.meshes) {
      for (const primitive of mesh.primitives) delete primitive.material;
    }
  } else {
    for (const node of gltf.nodes) {
      delete node.mesh;
      delete node.skin;
    }
    delete gltf.meshes;
    delete gltf.skins;
  }
  for (const key of ['materials', 'textures', 'images', 'samplers']) delete gltf[key];

  const json = Buffer.from(JSON.stringify(gltf));
  const padding = Buffer.alloc((4 - json.length % 4) % 4, 0x20);
  const binaryChunk = buffer.subarray(jsonEnd);
  const header = Buffer.from(buffer.subarray(0, 20));
  header.writeUInt32LE(json.length + padding.length, 12);
  header.writeUInt32LE(20 + json.length + padding.length + binaryChunk.length, 8);
  const data = Uint8Array.from(Buffer.concat([header, json, padding, binaryChunk]));
  return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(data.buffer, '');
}
