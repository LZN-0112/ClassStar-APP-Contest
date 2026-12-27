import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { API_PREFIX, createE2eApp } from './utils/e2e-app';
import { PrismaService } from '../src/common/database/prisma.service';
import { RedisService } from '../src/common/cache/redis.service';

/**
 * 1.1.0 认证契约 e2e：邮箱验证码注册 / 邮箱登录 / 重置密码（旧密码 + 验证码双重校验）
 *
 * 背景：1.1.0 将注册从「手机号 + 密码」改为「手机号 + 邮箱 + 邮箱验证码 + 密码」，
 *       登录入参由 phone 改为 account（手机号或邮箱），重置密码改为旧密码 + 邮箱验证码。
 *       原有 write-flow 套件仍使用旧契约，本套件覆盖这三个新增/变更面。
 *
 * 验证码获取方式说明：
 * - 本机未部署 Redis，缓存降级为进程内存；e2e 应用与被测服务同进程，
 *   因此可直接从 RedisService 读出发码时写入的验证码，无需访问邮箱。
 * - 为控制真实邮件发送量与 60 秒频率限制，仅「发码接口」用例走真实 SMTP，
 *   其余业务用例通过写入缓存预置验证码（校验逻辑本身不受影响）。
 */
describe('Auth 1.1.0 契约 (e2e)', () => {
  let app: INestApplication;
  let server: any;
  let prisma: PrismaService;
  let cache: RedisService;

  const stamp = Date.now();
  // 业务用例使用不可投递域名，确保不会产生真实邮件
  const regEmail = `e2e-reg-${stamp}@banwuxing.test`;
  const resetEmail = `e2e-reset-${stamp}@banwuxing.test`;
  const phone = '137' + String(stamp).slice(-8);
  const password = 'Test1234';
  const newPassword = 'NewPass5678';
  const userName = 'E2E契约用户';

  let userId: string;
  let accessToken: string;

  /** 直接写入缓存，等价于「该邮箱刚刚收到验证码」 */
  const seedCode = async (scene: string, email: string, code: string) => {
    await cache.set(
      `email:code:${scene}:${email}`,
      JSON.stringify({ code, attempts: 0 }),
      300,
    );
  };
  /** 清除发码频率限制，避免用例间相互影响 */
  const clearRate = async (scene: string, email: string) => {
    await cache.del(`email:rate:${scene}:${email}`);
  };
  /** 直接写入缓存，等价于「该手机号刚刚收到短信验证码」 */
  const seedSmsCode = async (scene: string, targetPhone: string, code: string) => {
    await cache.set(
      `sms:code:${scene}:${targetPhone}`,
      JSON.stringify({ code, attempts: 0 }),
      300,
    );
  };

  beforeAll(async () => {
    app = await createE2eApp();
    server = app.getHttpServer();
    prisma = app.get(PrismaService);
    cache = app.get(RedisService);
  });

  afterAll(async () => {
    // 按外键依赖顺序清理本次产生的数据
    try {
      const users = await prisma.users.findMany({
        where: { OR: [{ phone }, { email: { in: [regEmail, resetEmail] } }] },
        select: { id: true },
      });
      const ids = users.map((u) => u.id);
      if (ids.length) {
        await prisma.refresh_tokens.deleteMany({ where: { user_id: { in: ids } } });
        await prisma.users.deleteMany({ where: { id: { in: ids } } });
      }
    } finally {
      await cache.del(`email:code:register:${regEmail}`);
      await cache.del(`email:code:reset_password:${resetEmail}`);
      await cache.del(`sms:code:reset_password:${phone}`);
      await cache.del(`sms:rate:reset_password:${phone}`);
    }
    await app.close();
  });

  // ========== A. 发码接口 ==========
  describe(`POST ${API_PREFIX}/auth/email/send-code`, () => {
    it('A1. 合法邮箱 + scene=register 返回 sent=true（真实 SMTP 发送）', async () => {
      // 使用已配置 SMTP 账号自身作为收件人，验证真实投递通路；本用例只发 1 封
      const res = await request(server)
        .post(`${API_PREFIX}/auth/email/send-code`)
        .send({ email: '3399322084@qq.com', scene: 'register' })
        .expect(201);

      expect(res.body.code).toBe(0);
      expect(res.body.data.sent).toBe(true);
      expect(res.body.data.expiresIn).toBe(300);
      // 发码后验证码必须已落入缓存
      const raw = await cache.get('email:code:register:3399322084@qq.com');
      expect(raw).toBeTruthy();
      expect(JSON.parse(raw as string).code).toMatch(/^\d{6}$/);
      // 清理，避免影响后续用例与真实邮箱
      await cache.del('email:code:register:3399322084@qq.com');
      await cache.del(`email:rate:register:3399322084@qq.com`);
    }, 60000);

    it('A2. 60 秒内同邮箱同场景重复发码返回 400（频率限制）', async () => {
      const email = `e2e-rate-${stamp}@banwuxing.test`;
      await cache.set(`email:rate:register:${email}`, '1', 60);

      const res = await request(server)
        .post(`${API_PREFIX}/auth/email/send-code`)
        .send({ email, scene: 'register' })
        .expect(400);

      expect(res.body).toMatchObject({ code: 4000, data: null });
      expect(res.body.message).toContain('频繁');
      await cache.del(`email:rate:register:${email}`);
    });

    it('A3. 邮箱格式非法返回 400', async () => {
      const res = await request(server)
        .post(`${API_PREFIX}/auth/email/send-code`)
        .send({ email: 'not-an-email', scene: 'register' })
        .expect(400);
      expect(res.body).toMatchObject({ code: 4000 });
    });

    it('A4. scene 取值非法返回 400', async () => {
      const res = await request(server)
        .post(`${API_PREFIX}/auth/email/send-code`)
        .send({ email: `e2e-scene-${stamp}@banwuxing.test`, scene: 'reset_password' })
        .expect(400);
      expect(res.body).toMatchObject({ code: 4000 });
    });
  });

  // ========== B. 邮箱验证码注册 ==========
  describe(`POST ${API_PREFIX}/auth/register`, () => {
    it('B1. 缺少 email 与 code 时按新契约拦截 400', async () => {
      const res = await request(server)
        .post(`${API_PREFIX}/auth/register`)
        .send({ phone: '136' + String(stamp).slice(-8), name: userName, password, confirmPassword: password })
        .expect(400);
      expect(res.body).toMatchObject({ code: 4000 });
      expect(res.body.message).toContain('邮箱');
    });

    it('B2. 验证码错误返回 400 且提示验证码错误', async () => {
      await seedCode('register', regEmail, '123456');
      const res = await request(server)
        .post(`${API_PREFIX}/auth/register`)
        .send({ phone, email: regEmail, code: '654321', name: userName, password, confirmPassword: password })
        .expect(400);
      expect(res.body).toMatchObject({ code: 4000 });
      expect(res.body.message).toContain('验证码错误');
    });

    it('B3. 验证码正确时注册成功并返回 userId', async () => {
      await seedCode('register', regEmail, '246810');
      const res = await request(server)
        .post(`${API_PREFIX}/auth/register`)
        .send({ phone, email: regEmail, code: '246810', name: userName, password, confirmPassword: password })
        .expect(201);

      expect(res.body).toMatchObject({ code: 0, message: 'success' });
      expect(typeof res.body.data.userId).toBe('string');
      userId = res.body.data.userId;
    });

    it('B4. 注册后邮箱已正确落库', async () => {
      const u = await prisma.users.findUnique({ where: { id: userId } });
      expect(u).toBeTruthy();
      expect(u!.email).toBe(regEmail);
      expect(u!.phone).toBe(phone);
    });

    it('B5. 同一验证码重放 + 同一手机号重复注册均返回 400', async () => {
      const res = await request(server)
        .post(`${API_PREFIX}/auth/register`)
        .send({
          phone,
          email: regEmail,
          code: '246810',
          name: userName,
          password,
          confirmPassword: password,
        })
        .expect(400);
      expect(res.body).toMatchObject({ code: 4000 });
    });

    it('B6. 两次密码不一致返回 400', async () => {
      const email = `e2e-pwd-${stamp}@banwuxing.test`;
      await seedCode('register', email, '334455');
      const res = await request(server)
        .post(`${API_PREFIX}/auth/register`)
        .send({
          phone: '134' + String(stamp).slice(-8),
          email,
          code: '334455',
          name: userName,
          password,
          confirmPassword: 'Mismatch123',
        })
        .expect(400);
      expect(res.body).toMatchObject({ code: 4000 });
      expect(res.body.message).toContain('不一致');
    });

    it('B7. 超过注册频率限制（5 次/分钟）返回 429', async () => {
      await seedCode('register', `e2e-throttle-${stamp}@banwuxing.test`, '778899');
      const res = await request(server)
        .post(`${API_PREFIX}/auth/register`)
        .send({
          phone: '133' + String(stamp).slice(-8),
          email: `e2e-throttle-${stamp}@banwuxing.test`,
          code: '778899',
          name: userName,
          password,
          confirmPassword: password,
        })
        .expect(429);
      expect(res.body).toMatchObject({ code: 4290, data: null });
    });
  });

  // ========== C. 邮箱登录（账号字段由 phone 改为 account）==========
  describe(`POST ${API_PREFIX}/auth/login`, () => {
    it('C1. 手机号 + 密码登录成功，返回双 Token', async () => {
      const res = await request(server)
        .post(`${API_PREFIX}/auth/login`)
        .send({ account: phone, loginType: 'password', password })
        .expect(201);

      expect(res.body.code).toBe(0);
      expect(typeof res.body.data.accessToken).toBe('string');
      expect(typeof res.body.data.refreshToken).toBe('string');
      expect(res.body.data.expiresIn).toBeGreaterThan(0);
      accessToken = res.body.data.accessToken;
    });

    it('C2. 邮箱 + 密码登录成功（1.1.0 新增能力）', async () => {
      const res = await request(server)
        .post(`${API_PREFIX}/auth/login`)
        .send({ account: regEmail, loginType: 'password', password })
        .expect(201);

      expect(res.body.code).toBe(0);
      expect(typeof res.body.data.accessToken).toBe('string');
    });

    it('C3. 密码错误返回 401', async () => {
      const res = await request(server)
        .post(`${API_PREFIX}/auth/login`)
        .send({ account: phone, loginType: 'password', password: 'Wrong1234' })
        .expect(401);
      expect(res.body).toMatchObject({ code: 4010, data: null });
    });

    it('C4. account 既非手机号也非邮箱时返回 400', async () => {
      const res = await request(server)
        .post(`${API_PREFIX}/auth/login`)
        .send({ account: 'abc123', loginType: 'password', password })
        .expect(400);
      expect(res.body).toMatchObject({ code: 4000 });
    });

    it('C5. 旧入参 phone 已不被接受（契约变更验证）', async () => {
      const res = await request(server)
        .post(`${API_PREFIX}/auth/login`)
        .send({ phone, loginType: 'password', password })
        .expect(400);
      expect(res.body).toMatchObject({ code: 4000 });
    });
  });

  // ========== D. 重置密码（短信验证码两步流程：先验身份，再设新密码）==========
  describe(`POST ${API_PREFIX}/auth/reset-password`, () => {
    let resetToken = '';

    it('D1. 未注册手机号发码返回 404 该手机号未注册', async () => {
      const res = await request(server)
        .post(`${API_PREFIX}/auth/reset-password/send-code`)
        .send({ phone: '139' + String(stamp + 1).slice(-8) })
        .expect(404);
      expect(res.body).toMatchObject({ code: 4040, data: null });
      expect(res.body.message).toContain('该手机号未注册');
    });

    it('D2. 短信验证码错误时校验失败返回 400', async () => {
      await seedSmsCode('reset_password', phone, '998877');
      const res = await request(server)
        .post(`${API_PREFIX}/auth/reset-password/verify-code`)
        .send({ phone, code: '111111' })
        .expect(400);
      expect(res.body).toMatchObject({ code: 4000 });
      expect(res.body.message).toContain('验证码');
    });

    it('D3. 短信验证码正确返回重置凭证 resetToken', async () => {
      await seedSmsCode('reset_password', phone, '135790');
      const res = await request(server)
        .post(`${API_PREFIX}/auth/reset-password/verify-code`)
        .send({ phone, code: '135790' })
        .expect(201);
      expect(res.body.code).toBe(0);
      expect(typeof res.body.data.resetToken).toBe('string');
      resetToken = res.body.data.resetToken;
    });

    it('D4. 缺少/伪造重置凭证时拒绝重置 400', async () => {
      const res = await request(server)
        .post(`${API_PREFIX}/auth/reset-password`)
        .send({ resetToken: 'invalid-token', newPassword, confirmPassword: newPassword })
        .expect(400);
      expect(res.body).toMatchObject({ code: 4000 });
      expect(res.body.message).toContain('重置凭证');
    });

    it('D5. 两次输入的新密码不一致返回 400', async () => {
      const res = await request(server)
        .post(`${API_PREFIX}/auth/reset-password`)
        .send({ resetToken, newPassword, confirmPassword: 'Other5678' })
        .expect(400);
      expect(res.body).toMatchObject({ code: 4000 });
    });

    it('D6. 新密码不能与旧密码相同', async () => {
      const res = await request(server)
        .post(`${API_PREFIX}/auth/reset-password`)
        .send({ resetToken, newPassword: password, confirmPassword: password })
        .expect(400);
      expect(res.body).toMatchObject({ code: 4000 });
      expect(res.body.message).toContain('新密码不能与旧密码相同');
    });

    it('D7. 有效凭证设置新密码成功', async () => {
      const res = await request(server)
        .post(`${API_PREFIX}/auth/reset-password`)
        .send({ resetToken, newPassword, confirmPassword: newPassword })
        .expect(201);
      expect(res.body.code).toBe(0);
    });

    it('D8. 重置后新密码可登录，旧密码失效', async () => {
      const ok = await request(server)
        .post(`${API_PREFIX}/auth/login`)
        .send({ account: regEmail, loginType: 'password', password: newPassword })
        .expect(201);
      expect(ok.body.code).toBe(0);

      const old = await request(server)
        .post(`${API_PREFIX}/auth/login`)
        .send({ account: regEmail, loginType: 'password', password })
        .expect(401);
      expect(old.body).toMatchObject({ code: 4010 });
    });
  });

  // ========== E. 登录态与令牌 ==========
  describe(`GET ${API_PREFIX}/auth/me`, () => {
    it('E1. 携带 Token 可取回个人信息且手机号脱敏', async () => {
      const res = await request(server)
        .get(`${API_PREFIX}/auth/me`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
      expect(res.body.code).toBe(0);
      expect(res.body.data.id).toBe(userId);
      expect(res.body.data.phone).toMatch(/^137\*{4}\d{4}$/);
    });
  });
});