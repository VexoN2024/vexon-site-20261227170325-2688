import { PATH_MAP, TtsSession } from '@mintplex-labs/piper-tts-web';

// Piper's catalog is extended with the community JARVIS model.
PATH_MAP['vexon-jarvis'] = '../../../../jgkawell/jarvis/resolve/main/en/en_GB/jarvis/medium/jarvis-medium.onnx';
const hosted = self.location.protocol === 'https:';
if (hosted) {
  const fetchOriginal = self.fetch.bind(self);
  self.fetch = (input, options) => {
    const url = new URL(input instanceof Request ? input.url : String(input), self.location.href);
    if (url.hostname === 'huggingface.co' && /\/jarvis-medium\.onnx(\.json)?$/.test(url.pathname)) {
      return fetchOriginal(self.location.origin + '/voice-model/' + url.pathname.split('/').at(-1), options);
    }
    return fetchOriginal(input, options);
  };
}
let session;
self.onmessage = async ({ data }) => {
  try {
    const base = self.location.origin + '/voice-runtime/';
    if (!session) session = await TtsSession.create({
      voiceId: 'vexon-jarvis',
      ...(hosted ? { wasmPaths: {
        onnxWasm: base + 'onnx/',
        piperData: base + 'piper/piper_phonemize.data',
        piperWasm: base + 'piper/piper_phonemize.wasm'
      } } : {})
    });
    const audio = await session.predict(String(data.text).slice(0, 1200));
    self.postMessage({ id: data.id, audio });
  } catch (error) {
    self.postMessage({ id: data.id, error: String(error?.message || error) });
  }
};
