// Test that NVIDIA NIM finish_reason values are normalised correctly
// in the OpenAI-compatible Chat Completions stream parser.
import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

test('readChatCompletionsStream normalises NVIDIA NIM finish_reason values', async () => {
  // Dynamically import the module to get the function
  const streamModule = await import('../supabase/functions/_shared/jd-agent-stream.ts');

  // Build a mock SSE stream that mimics NVIDIA NIM returning "eos" finish_reason
  function makeSseStream(events) {
    const text = events.map(e => `data: ${JSON.stringify(e)}\n\n`).join('');
    const encoder = new TextEncoder();
    return new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(text));
        controller.close();
      }
    });
  }

  // Test 1: NVIDIA NIM "eos" finish_reason should be accepted as "stop"
  {
    const stream = makeSseStream([
      { id: 'test-1', model: 'meta/llama-3.1-8b-instruct', choices: [{ delta: { content: 'Hello' }, finish_reason: null }] },
      { id: 'test-1', model: 'meta/llama-3.1-8b-instruct', choices: [{ delta: { content: ' world' }, finish_reason: 'eos' }] },
    ]);

    const result = await streamModule.readChatCompletionsStream(stream);
    assert.strictEqual(result.status, 'completed', 'eos finish_reason should produce completed status');
    assert.ok(result.output_text.includes('Hello world'), 'Should contain streamed text');
  }

  // Test 2: NVIDIA NIM "end_turn" finish_reason should be accepted as "stop"
  {
    const stream = makeSseStream([
      { id: 'test-2', model: 'meta/llama-3.1-8b-instruct', choices: [{ delta: { content: 'Test' }, finish_reason: null }] },
      { id: 'test-2', model: 'meta/llama-3.1-8b-instruct', choices: [{ delta: {}, finish_reason: 'end_turn' }] },
    ]);

    const result = await streamModule.readChatCompletionsStream(stream);
    assert.strictEqual(result.status, 'completed', 'end_turn finish_reason should produce completed status');
  }

  // Test 3: "content_filter" finish_reason should be accepted as "stop"
  {
    const stream = makeSseStream([
      { id: 'test-3', model: 'meta/llama-3.1-8b-instruct', choices: [{ delta: { content: 'Safe content' }, finish_reason: null }] },
      { id: 'test-3', model: 'meta/llama-3.1-8b-instruct', choices: [{ delta: {}, finish_reason: 'content_filter' }] },
    ]);

    const result = await streamModule.readChatCompletionsStream(stream);
    assert.strictEqual(result.status, 'completed', 'content_filter finish_reason should produce completed status');
  }

  // Test 4: Standard "stop" finish_reason still works
  {
    const stream = makeSseStream([
      { id: 'test-4', model: 'gpt-4', choices: [{ delta: { content: 'OK' }, finish_reason: null }] },
      { id: 'test-4', model: 'gpt-4', choices: [{ delta: {}, finish_reason: 'stop' }] },
    ]);

    const result = await streamModule.readChatCompletionsStream(stream);
    assert.strictEqual(result.status, 'completed', 'stop finish_reason should produce completed status');
  }

  // Test 5: "tool_calls" finish_reason still works
  {
    const stream = makeSseStream([
      { id: 'test-5', model: 'gpt-4', choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name: 'test_fn', arguments: '{}' } }] }, finish_reason: null }] },
      { id: 'test-5', model: 'gpt-4', choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
    ]);

    const result = await streamModule.readChatCompletionsStream(stream);
    assert.strictEqual(result.status, 'completed', 'tool_calls finish_reason should produce completed status');
    assert.ok(result.output.some(o => o.type === 'function_call'), 'Should have a function_call output');
  }

  // Test 6: "length" finish_reason still produces "incomplete" status
  {
    const stream = makeSseStream([
      { id: 'test-6', model: 'gpt-4', choices: [{ delta: { content: 'Truncat' }, finish_reason: null }] },
      { id: 'test-6', model: 'gpt-4', choices: [{ delta: {}, finish_reason: 'length' }] },
    ]);

    const result = await streamModule.readChatCompletionsStream(stream);
    assert.strictEqual(result.status, 'incomplete', 'length finish_reason should produce incomplete status');
  }
});

test('Error messages are provider-agnostic in stream parser', () => {
  const stream = readFileSync('supabase/functions/_shared/jd-agent-stream.ts', 'utf-8');
  // After fix: error messages should say "Model" not "Gemini" in readChatCompletionsStream
  // Count occurrences of "Gemini" in the file (should be minimal now)
  const geminiCount = (stream.match(/Gemini/g) || []).length;
  // There should still be some references to Gemini in comments, but fewer error messages
  assert.ok(geminiCount < 20, `Too many Gemini-specific error messages remaining: ${geminiCount}`);
  // Check that key error messages are now provider-agnostic
  assert.ok(stream.includes('Model returned a malformed streaming event'), 'Should use provider-agnostic error message');
  assert.ok(stream.includes('Model stream ended without a terminal completion marker'), 'Should use provider-agnostic error message');
  assert.ok(stream.includes('normalisedFinishReason'), 'Should normalise finish_reason');
  assert.ok(stream.includes('eos'), 'Should handle NVIDIA NIM eos finish_reason');
  assert.ok(stream.includes('end_turn'), 'Should handle end_turn finish_reason');
  assert.ok(stream.includes('content_filter'), 'Should handle content_filter finish_reason');
});
