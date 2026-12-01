import { MeshoptSimplifier } from 'meshoptimizer/simplifier';

self.onmessage = async (event: MessageEvent<{
  id: number;
  indices: Uint32Array;
  positions: Float32Array;
  attributes: Float32Array;
}>) => {
  const { id, indices, positions, attributes } = event.data;
  try {
    await MeshoptSimplifier.ready;
    const target = Math.floor(indices.length / 6) * 3;
    const [simplified, relativeError] = MeshoptSimplifier.simplifyWithAttributes(
      indices, positions, 3, attributes, 5, [0.5, 0.5, 0.5, 1, 1], null,
      target, 0.005, ['LockBorder', 'RegularizeLight']
    );
    const error = relativeError * MeshoptSimplifier.getScale(positions, 3);
    const result = positions.length / 3 <= 65536 ? new Uint16Array(simplified) : simplified;
    self.postMessage({ id, indices: result, error }, { transfer: [result.buffer] });
  } catch {
    self.postMessage({ id, indices: null });
  }
};
