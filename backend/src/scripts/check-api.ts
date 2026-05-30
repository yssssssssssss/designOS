import assert from 'assert';
import request from 'supertest';
import { app } from '../app';
import { pool } from '../utils/db';

async function main() {
  const health = await request(app).get('/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.status, 'ok');

  const adminLogin = await request(app)
    .post('/api/auth/login')
    .send({ username: 'admin', password: '123456' });

  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.body.success, true);
  assert.equal(typeof adminLogin.body.data?.token, 'string');

  const token = adminLogin.body.data.token;
  const adminUserId = adminLogin.body.data.user.id;

  const requesterLogin = await request(app)
    .post('/api/auth/login')
    .send({ username: 'requester1', password: '123456' });

  assert.equal(requesterLogin.status, 200);
  assert.equal(requesterLogin.body.success, true);
  assert.equal(typeof requesterLogin.body.data?.token, 'string');

  const requesterToken = requesterLogin.body.data.token;

  const invalidRegister = await request(app)
    .post('/api/auth/register')
    .send({
      username: 'badroleuser',
      email: 'badroleuser@designos.com',
      password: '123456',
      displayName: 'Bad Role',
      role: 'owner',
    });

  assert.equal(invalidRegister.status, 400);
  assert.equal(invalidRegister.body.success, false);
  assert.equal(invalidRegister.body.error, 'Invalid request parameters');

  const invalidRequirement = await request(app)
    .post('/api/requirements')
    .set('Authorization', `Bearer ${token}`)
    .send({ title: '', priority: 'nonsense' });

  assert.equal(invalidRequirement.status, 400);
  assert.equal(invalidRequirement.body.success, false);
  assert.equal(invalidRequirement.body.error, 'Invalid request parameters');
  assert.equal(Array.isArray(invalidRequirement.body.details), true);

  const invalidAsset = await request(app)
    .post('/api/assets')
    .set('Authorization', `Bearer ${token}`)
    .send({ name: 'asset without type' });

  assert.equal(invalidAsset.status, 400);
  assert.equal(invalidAsset.body.success, false);
  assert.equal(invalidAsset.body.error, 'Invalid request parameters');

  const invalidSession = await request(app)
    .post('/api/chat/sessions')
    .set('Authorization', `Bearer ${token}`)
    .send({ sessionType: 'invalid' });

  assert.equal(invalidSession.status, 400);
  assert.equal(invalidSession.body.success, false);
  assert.equal(invalidSession.body.error, 'Invalid request parameters');

  const invalidUserRole = await request(app)
    .get('/api/users/by-role/owner')
    .set('Authorization', `Bearer ${token}`);

  assert.equal(invalidUserRole.status, 400);
  assert.equal(invalidUserRole.body.success, false);

  const selfDeactivate = await request(app)
    .patch(`/api/users/${adminUserId}`)
    .set('Authorization', `Bearer ${token}`)
    .send({ isActive: false });

  assert.equal(selfDeactivate.status, 409);
  assert.equal(selfDeactivate.body.success, false);

  const session = await request(app)
    .post('/api/chat/sessions')
    .set('Authorization', `Bearer ${token}`)
    .send({ sessionType: 'general', title: 'API smoke session' });

  assert.equal(session.status, 201);
  assert.equal(session.body.success, true);
  assert.equal(typeof session.body.data?.id, 'string');

  const invalidMessage = await request(app)
    .post(`/api/chat/sessions/${session.body.data.id}/messages`)
    .set('Authorization', `Bearer ${token}`)
    .send({ content: '' });

  assert.equal(invalidMessage.status, 400);
  assert.equal(invalidMessage.body.success, false);

  const foreignSessionMessages = await request(app)
    .get(`/api/chat/sessions/${session.body.data.id}/messages`)
    .set('Authorization', `Bearer ${requesterToken}`);

  assert.equal(foreignSessionMessages.status, 404);
  assert.equal(foreignSessionMessages.body.success, false);

  const adminRequirements = await request(app)
    .get('/api/requirements')
    .set('Authorization', `Bearer ${token}`);

  assert.equal(adminRequirements.status, 200);
  assert.equal(adminRequirements.body.success, true);
  assert.equal(Array.isArray(adminRequirements.body.data), true);

  const requesterRequirement = await request(app)
    .post('/api/requirements')
    .set('Authorization', `Bearer ${requesterToken}`)
    .send({
      title: 'API smoke requester delete',
      description: 'API smoke requester delete description',
      priority: 'medium',
    });

  assert.equal(requesterRequirement.status, 201);
  assert.equal(requesterRequirement.body.success, true);

  const deleteOwnRequirement = await request(app)
    .delete(`/api/requirements/${requesterRequirement.body.data.id}`)
    .set('Authorization', `Bearer ${requesterToken}`);

  assert.equal(deleteOwnRequirement.status, 200);
  assert.equal(deleteOwnRequirement.body.success, true);

  const deletedOwnRequirement = await request(app)
    .get(`/api/requirements/${requesterRequirement.body.data.id}`)
    .set('Authorization', `Bearer ${requesterToken}`);

  assert.equal(deletedOwnRequirement.status, 404);
  assert.equal(deletedOwnRequirement.body.success, false);

  const adminRequirement = await request(app)
    .post('/api/requirements')
    .set('Authorization', `Bearer ${token}`)
    .send({
      title: 'API smoke admin delete',
      description: 'API smoke admin delete description',
      priority: 'medium',
    });

  assert.equal(adminRequirement.status, 201);
  assert.equal(adminRequirement.body.success, true);

  const deleteForeignRequirement = await request(app)
    .delete(`/api/requirements/${adminRequirement.body.data.id}`)
    .set('Authorization', `Bearer ${requesterToken}`);

  assert.equal(deleteForeignRequirement.status, 403);
  assert.equal(deleteForeignRequirement.body.success, false);

  const deleteAsAdmin = await request(app)
    .delete(`/api/requirements/${adminRequirement.body.data.id}`)
    .set('Authorization', `Bearer ${token}`);

  assert.equal(deleteAsAdmin.status, 200);
  assert.equal(deleteAsAdmin.body.success, true);

  const foreignRequirement = adminRequirements.body.data.find(
    (requirement: any) => requirement.requester_id !== requesterLogin.body.data.user.id
  );

  if (foreignRequirement) {
    const foreignRequirementAccess = await request(app)
      .get(`/api/requirements/${foreignRequirement.id}`)
      .set('Authorization', `Bearer ${requesterToken}`);

    assert.equal(foreignRequirementAccess.status, 403);
    assert.equal(foreignRequirementAccess.body.success, false);
  }

  const accessibleRequirement = adminRequirements.body.data[0];
  if (accessibleRequirement) {
    const invalidComment = await request(app)
      .post(`/api/requirements/${accessibleRequirement.id}/comments`)
      .set('Authorization', `Bearer ${token}`)
      .send({ content: '' });

    assert.equal(invalidComment.status, 400);
    assert.equal(invalidComment.body.success, false);

    const comment = await request(app)
      .post(`/api/requirements/${accessibleRequirement.id}/comments`)
      .set('Authorization', `Bearer ${token}`)
      .send({ content: 'API smoke comment' });

    assert.equal(comment.status, 201);
    assert.equal(comment.body.success, true);
    assert.equal(comment.body.data.content, 'API smoke comment');

    const change = await request(app)
      .post(`/api/requirements/${accessibleRequirement.id}/changes`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        changeType: 'other',
        title: 'API smoke change',
        description: 'API smoke change description',
      });

    assert.equal(change.status, 201);
    assert.equal(change.body.success, true);
    assert.equal(change.body.data.title, 'API smoke change');
  }

  const invalidActivity = await request(app)
    .get('/api/dashboard/activity?limit=abc')
    .set('Authorization', `Bearer ${token}`);

  assert.equal(invalidActivity.status, 400);
  assert.equal(invalidActivity.body.success, false);

  for (const endpoint of ['/api/requirements', '/api/assets', '/api/competitors']) {
    const response = await request(app)
      .get(endpoint)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(response.status, 200, endpoint);
    assert.equal(response.body.success, true, endpoint);
    assert.equal(Array.isArray(response.body.data), true, endpoint);
  }

  console.log('api checks passed');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
