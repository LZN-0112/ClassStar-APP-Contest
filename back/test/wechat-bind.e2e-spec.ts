import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as request from 'supertest';
import { API_PREFIX, createE2eApp } from './utils/e2e-app';
import { PrismaService } from '../src/common/database/prisma.service';
import { RedisService } from '../src/common/cache/redis.service';

/**
 * 微信绑定 e2e（1.1.1 缺陷修复回归）
 *
 * 背景：1.1.0 将注册/登录的验证方式由短信统一改为邮箱验证码，
 *       但微信首次登录绑定手机号仍调用 SmsCodeService，而短信通道从未接入，
 *       生产环境（NODE_ENV=production 且未配 SMS_FIXED_CODE）点「获取验证码」
 *       必然报「短信服务暂未开通」，新用户无法通过微信登录进入应用。
 *
 * 修复：绑定流程改用 EmailCodeService（scene=bind_email）。
 *       本套件验证：邮箱验证码可通过、验证码错误被拒、验证码可复用场景受限、
 *       绑定成功后微信写入用户记录、手机号已注册时仍要求原密码。
 *
 * 说明：bindTicket 为 JWT（payload.purpose = 'wechat-bind'），
 *       测试中直接使用与服务一致的密钥签发，无需真实调用微信接口。
 */
describe('微信绑定改用邮箱验证码 (e2e)', () => {
  let app: INestApplication;
  let server: any;
  let prisma: PrismaService;
  let cache: RedisService;
  let jwt: JwtService;
  let bindSecret: string;

  const stamp = Date.now();
  const suffix = String(stamp).slice(-8);
  const phoneNew = '136' + suffix;
  const phoneExisting = '135' + suffix;
  const emailNew = `e2e-wx-new-${stamp}@banwuxing.test`;
  const emailExisting = `e2e-wx-ex-${stamp}@banwuxing.test`;
  const password = 'WxTest1234';
  const userName = '微信绑定用户';
  const openidNew = `openid_new_${suffix}`;
  const openidExisting = `openid_ex_${suffix}`;

  /** 与服务端一致的绑定凭证签发 */
  const issueTicket = (openid: string, unionid: string | null = null) =>
    jwt.sign({ purpose: 'wechat-bind', openid, unionid }, {
      secret: bindSecret,
      expiresIn: '10m',
    });

  /** 预置邮箱验证码，等价于「该邮箱刚收到验证码」 */
  const seedCode = async (email: string, code: string) => {
    await cache.set(
      `email:code:bind_email:${email}`,
      JSON.stringify({ code, attempts: 0 }),
      300,
    );
    await cache.del(`email:rate:bind_email:${email}`);
  };

  beforeAll(async () => {
    app = await createE2eApp();
    server = app.getHttpServer();
    prisma = app.get(PrismaService);
    cache = app.get(RedisService);
    jwt = app.get(JwtService);
    bindSecret = `${app.get(ConfigService).get('JWT_SECRET')}:wechat-bind`;
  });

  afterAll(async () => {
    try {
      const users = await prisma.users.findMany({
        where: { phone: { in: [phoneNew, phoneExisting] } },
        select: { id: true },
      });
      const ids = users.map((u) => u.id);
      if (ids.length) {
        await prisma.refresh_tokens.deleteMany({
          where: { user_id: { in: ids } },
        });
        await prisma.users.deleteMany({ where: { id: { in: ids } } });
      }
    } finally {
      await cache.del(`email:code:bind_email:${emailNew}`);
      await cache.del(`email:code:bind_email:${emailExisting}`);
    }
    await app.close();
  });

  it('W1 缺少邮箱字段返回 400（1.1.0 旧契约不再接受）', async () => {
    const res = await request(server)
      .post(`${API_PREFIX}/auth/wechat/bind-phone`)
      .send({
        bindTicket: issueTicket(openidNew),
        phone: phoneNew,
        code: '123456',
        password,
        name: userName,
        confirmPassword: password,
      })
      .expect(400);
    expect(res.body.message).toBeDefined();
  });

  it('W2 邮箱验证码错误返回 400，且不创建用户', async () => {
    await seedCode(emailNew, '654321');
    const res = await request(server)
      .post(`${API_PREFIX}/auth/wechat/bind-phone`)
      .send({
        bindTicket: issueTicket(openidNew),
        phone: phoneNew,
        email: emailNew,
        code: '111111',
        password,
        name: userName,
        confirmPassword: password,
      })
      .expect(400);
    expect(String(res.body.message)).toMatch(/验证码/);

    const created = await prisma.users.findUnique({ where: { phone: phoneNew } });
    expect(created).toBeNull();
  });

  it('W3 未发送验证码直接绑定返回 400（不再依赖短信通道）', async () => {
    const res = await request(server)
      .post(`${API_PREFIX}/auth/wechat/bind-phone`)
      .send({
        bindTicket: issueTicket(openidNew),
        phone: phoneNew,
        email: emailNew,
        code: '222222',
        password,
        name: userName,
        confirmPassword: password,
      })
      .expect(400);
    // 关键回归点：报错应为「验证码失效/错误」，而非「短信服务暂未开通」
    expect(String(res.body.message)).not.toMatch(/短信/);
  });

  it('W4 邮箱验证码正确时新用户注册成功并写入微信与邮箱', async () => {
    await seedCode(emailNew, '333333');
    const res = await request(server)
      .post(`${API_PREFIX}/auth/wechat/bind-phone`)
      .send({
        bindTicket: issueTicket(openidNew),
        phone: phoneNew,
        email: emailNew,
        code: '333333',
        password,
        name: userName,
        confirmPassword: password,
      })
      .expect(201);

    expect(res.body.data.isNewUser).toBe(true);
    expect(res.body.data.needBindPhone).toBe(false);
    expect(typeof res.body.data.accessToken).toBe('string');

    const user = await prisma.users.findUnique({ where: { phone: phoneNew } });
    expect(user).not.toBeNull();
    expect(user!.wechat_openid).toBe(openidNew);
    expect(user!.email).toBe(emailNew);
    expect(user!.name).toBe(userName);
  });

  it('W5 已注册手机号绑定时密码错误返回 401', async () => {
    await prisma.users.create({
      data: {
        id: `e2e-wx-ex-${suffix}`,
        name: '既有用户',
        phone: phoneExisting,
        password_hash:
          '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy',
      },
    });

    const res = await request(server)
      .post(`${API_PREFIX}/auth/wechat/bind-phone`)
      .send({
        bindTicket: issueTicket(openidExisting),
        phone: phoneExisting,
        email: emailExisting,
        code: '444444',
        password: 'WrongPass99',
      })
      .expect(401);
    expect(res.body.code).toBe(4010);
  });

  it('W6 绑定凭证无效返回 400', async () => {
    const res = await request(server)
      .post(`${API_PREFIX}/auth/wechat/bind-phone`)
      .send({
        bindTicket: 'invalid.ticket.value',
        phone: phoneNew,
        email: emailNew,
        code: '555555',
        password,
        name: userName,
        confirmPassword: password,
      })
      .expect(400);
    expect(String(res.body.message)).toMatch(/绑定凭证/);
  });

  it('W7 邮箱验证码可复用一次后失效（防重放）', async () => {
    await seedCode(emailNew, '777777');
    const payload = {
      bindTicket: issueTicket(openidNew),
      phone: phoneNew,
      email: emailNew,
      code: '777777',
      password,
      name: userName,
      confirmPassword: password,
    };

    // 首次使用该码：当前用户已存在且微信已绑定，走已注册分支（密码正确则通过）
    const first = await request(server)
      .post(`${API_PREFIX}/auth/wechat/bind-phone`)
      .send(payload);
    expect([200, 201]).toContain(first.status);

    // 验证码已被消费，第二次使用应失败
    const second = await request(server)
      .post(`${API_PREFIX}/auth/wechat/bind-phone`)
      .send(payload);
    expect(second.status).toBe(400);
    expect(String(second.body.message)).toMatch(/验证码/);
  });
});