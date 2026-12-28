import { PATH_MAP, TtsSession } from '@mintplex-labs/piper-tts-web';

// Piper's catalog is extended with the community JARVIS model.
PATH_MAP['vexon-jarvis'] = '../../../../jgkawell/jarvis/resolve/main/en/en_GB/jarvis/medium/jarvis-medium.onnx';
let session;
self.onmessage = async ({ data }) => {
  try {
    if (!session) session = await TtsSession.create({ voiceId: 'vexon-jarvis' });
    const audio = await session.predict(String(data.text).slice(0, 1200));
    self.postMessage({ id: data.id, audio });
  } catch (error) {
    self.postMessage({ id: data.id, error: String(error?.message || error) });
  }
};
