import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './worker.mjs';

test('public voice model files are streamed', async t => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async url => {
    assert.match(url, /jgkawell\/jarvis\/resolve\/main\/.*jarvis-medium\.onnx\.json$/);
    return new Response('{"audio":{}}');
  });
  const response = await worker.fetch(new Request('https://example.com/voice-model/jarvis-medium.onnx.json'), {});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Content-Type'), 'application/json');
  assert.equal(fetchMock.mock.callCount(), 1);
});

test('status identifies Vexon', async () => {
  const response = await worker.fetch(new Request('https://example.com/api/status'), {});
  assert.equal((await response.json()).service, 'vexon-core');
});

test('chat calls the model and returns its answer', async () => {
  const env = { AI: { async run(model, input) {
    assert.equal(model, '@cf/openai/gpt-oss-20b');
    assert.equal(input.messages.at(-1).content, 'Hallo');
    return { response: 'Hallo zurück' };
  } } };
  const request = new Request('https://example.com/api/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'Hallo' }] })
  });
  const response = await worker.fetch(request, env);
  assert.equal((await response.json()).content, 'Hallo zurück');
});

test('invalid chat is rejected', async () => {
  const response = await worker.fetch(new Request('https://example.com/api/chat', {
    method: 'POST', body: '{}'
  }), {});
  assert.equal(response.status, 400);
});

test('speech reports when ElevenLabs is not connected', async () => {
  const response = await worker.fetch(new Request('https://example.com/api/speech', {
    method: 'POST', body: JSON.stringify({ text: 'Hallo' })
  }), {});
  assert.equal(response.status, 503);
});

test('status reports ElevenLabs availability', async () => {
  const response = await worker.fetch(new Request('https://example.com/api/status'), {
    ELEVENLABS_API_KEY: 'test-placeholder'
  });
  assert.equal((await response.json()).elevenLabs, true);
});

test('chat can stream model output', async () => {
  const env = { AI: { async run(model, input) {
    assert.equal(input.stream, true);
    return new ReadableStream({ start(controller) {
      controller.enqueue(new TextEncoder().encode('data: {"response":"Hallo"}\n\ndata: [DONE]\n\n'));
      controller.close();
    } });
  } } };
  const response = await worker.fetch(new Request('https://example.com/api/chat', {
    method: 'POST', body: JSON.stringify({ stream: true, messages: [{ role: 'user', content: 'Hallo' }] })
  }), env);
  assert.match(response.headers.get('content-type'), /text\/event-stream/);
  assert.match(await response.text(), /Hallo/);
});
