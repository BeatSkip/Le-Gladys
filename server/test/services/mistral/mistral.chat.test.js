const { expect } = require('chai');

const {
  VARIABLES,
  normalizeMessages,
  normalizeCompletion,
  hasImage,
  selectChatModel,
  buildChatBody,
} = require('../../../services/mistral/lib/mistral.chat');

describe('Mistral chat mapping', () => {
  const models = {
    [VARIABLES.CHAT_MODEL]: 'chat-model',
    [VARIABLES.ROUTER_MODEL]: 'router-model',
    [VARIABLES.VISION_MODEL]: 'vision-model',
  };
  const image = [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,x' } }] }];

  it('should route intent classification to the router model, even with a picked model', () => {
    const request = { purpose: 'intent-classification', model: 'mistral-large-latest', messages: [] };
    expect(selectChatModel(request, models, new Set(['mistral-large-latest']))).to.equal('router-model');
  });

  it('should use a picked model the account has, or any when the list is unknown', () => {
    expect(selectChatModel({ model: 'big', messages: [] }, models, new Set(['big']))).to.equal('big');
    expect(selectChatModel({ model: 'big', messages: [] }, models, new Set())).to.equal('big');
  });

  it('should ignore a picked model the account does not have, and auto', () => {
    expect(selectChatModel({ model: 'other', messages: [] }, models, new Set(['big']))).to.equal('chat-model');
    expect(selectChatModel({ model: 'auto', messages: [] }, models, new Set())).to.equal('chat-model');
  });

  it('should use the vision model for an image without picked model', () => {
    expect(selectChatModel({ messages: image }, models, new Set())).to.equal('vision-model');
  });

  it('should drop Gladys hints and empty tool lists from the body', () => {
    const body = buildChatBody(
      { purpose: 'chat', categories: ['device'], messages: [{ role: 'user', content: 'hi' }], tools: [], tool_choice: 'auto' },
      models,
      new Set(),
    );
    expect(body).to.deep.equal({ model: 'chat-model', messages: [{ role: 'user', content: 'hi' }] });
  });

  it('should detect a vision request', () => {
    expect(hasImage([{ role: 'user', content: 'text only' }])).to.equal(false);
    expect(
      hasImage([{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,x' } }] }]),
    ).to.equal(true);
  });

  it('should keep valid Mistral tool call ids and rewrite invalid ones consistently', () => {
    const messages = normalizeMessages([
      { role: 'user', content: 'hi' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          { id: 'abcDEF123', type: 'function', function: { name: 'a', arguments: '{}' } },
          { id: 'call_not-valid', type: 'function', function: { name: 'b', arguments: '{}' } },
        ],
      },
      { role: 'tool', tool_call_id: 'abcDEF123', content: 'ok' },
      { role: 'tool', tool_call_id: 'call_not-valid', content: 'ok' },
    ]);
    expect(messages[1].content).to.equal('');
    expect(messages[1].tool_calls[0].id).to.equal('abcDEF123');
    const rewritten = messages[1].tool_calls[1].id;
    expect(rewritten).to.match(/^[a-zA-Z0-9]{9}$/);
    expect(messages[2].tool_call_id).to.equal('abcDEF123');
    expect(messages[3].tool_call_id).to.equal(rewritten);
  });

  it('should flatten chunked content and stringify tool arguments', () => {
    const completion = normalizeCompletion({
      id: 'cmpl',
      choices: [
        {
          index: 0,
          finish_reason: 'tool_calls',
          message: {
            role: 'assistant',
            content: [
              { type: 'thinking', thinking: [{ type: 'text', text: 'hidden' }] },
              { type: 'text', text: 'Turning it on.' },
            ],
            tool_calls: [{ id: 'abcDEF123', function: { name: 'device_set', arguments: { value: 1 } } }],
          },
        },
      ],
    });
    expect(completion.id).to.equal('cmpl');
    expect(completion.choices[0].message).to.deep.equal({
      role: 'assistant',
      content: 'Turning it on.',
      tool_calls: [{ id: 'abcDEF123', type: 'function', function: { name: 'device_set', arguments: '{"value":1}' } }],
    });
  });
});
