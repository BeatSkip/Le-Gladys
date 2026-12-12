const { expect } = require('chai');
const sinon = require('sinon').createSandbox();
const { authenticatedRequest } = require('../request.test');

describe('POST /api/v1/message', () => {
  // no AI provider in the test instance: the "configure a provider" reply is
  // written asynchronously and would leak into the next test's database
  let replyByIntent;
  beforeEach(() => {
    // @ts-ignore
    replyByIntent = sinon.stub(global.TEST_GLADYS_INSTANCE.message, 'replyByIntent').resolves(null);
  });
  afterEach(async () => {
    // the message is handled after the HTTP answer: keep the stub until then
    const deadline = Date.now() + 1000;
    while (!replyByIntent.called && Date.now() < deadline) {
      // eslint-disable-next-line no-await-in-loop
      await new Promise((resolve) => {
        setTimeout(resolve, 10);
      });
    }
    sinon.restore();
  });

  it('should send message', async () => {
    await authenticatedRequest
      .post('/api/v1/message')
      .send({
        text: 'What time is it?',
      })
      .expect('Content-Type', /json/)
      .expect(201)
      .then((res) => {
        expect(res.body).to.deep.equal({
          text: 'What time is it?',
          source: 'api_client',
          source_user_id: '0cd30aef-9c4e-4a23-88e3-3547971296e5',
          language: 'en',
          created_at: res.body.created_at,
        });
      });
  });

  it('should send message with an allowed AI model', async () => {
    await authenticatedRequest
      .post('/api/v1/message')
      .send({
        text: 'What time is it?',
        model: 'glm-5.2',
      })
      .expect('Content-Type', /json/)
      .expect(201)
      .then((res) => {
        expect(res.body).to.deep.equal({
          text: 'What time is it?',
          source: 'api_client',
          source_user_id: '0cd30aef-9c4e-4a23-88e3-3547971296e5',
          language: 'en',
          created_at: res.body.created_at,
        });
      });
  });

  it('should reject message with an invalid AI model', async () => {
    await authenticatedRequest
      .post('/api/v1/message')
      .send({
        text: 'What time is it?',
        model: 'not a valid model id!',
      })
      .expect('Content-Type', /json/)
      .expect(400);
  });
});

describe('GET /api/v1/message', () => {
  it('should get messages', async () => {
    await authenticatedRequest
      .get('/api/v1/message')
      .query({
        take: 1,
      })
      .expect('Content-Type', /json/)
      .expect(200)
      .then((res) => {
        expect(res.body).to.deep.equal([
          {
            id: '247b1dd0-6fab-47a8-a9c8-1405deae0ae8',
            sender_id: '0cd30aef-9c4e-4a23-88e3-3547971296e5',
            receiver_id: null,
            file: null,
            text: 'What time is it ?',
            is_read: true,
            message_type: 'chat',
            tool_name: null,
            tool_status: null,
            created_at: '2019-02-12T07:49:07.556Z',
          },
        ]);
      });
  });
});
