import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { BadRequestException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { AuthService } from './auth.service';
import { SmsCodeService } from './sms-code.service';
import { EmailCodeService } from './email-code.service';
import { PrismaService } from '../../common/database/prisma.service';
import { RegisterDto, LoginDto, ResetPasswordDto } from './dto/auth.dto';

jest.mock('bcryptjs');

describe('AuthService', () => {
  let service: AuthService;
  let prisma: any;
  let jwtService: JwtService;

  const mockPrisma = {
    users: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    refresh_tokens: {
      create: jest.fn(),
      deleteMany: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
    },
    class_members: {
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    $transaction: jest.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
  };

  const mockJwtService = {
    sign: jest.fn().mockReturnValue('token'),
    verify: jest.fn(),
  };

  const mockConfigService = {
    get: jest.fn((key: string) => {
      const map: Record<string, string> = {
        JWT_SECRET: 'secret',
        JWT_REFRESH_SECRET: 'refresh-secret',
        JWT_ACCESS_EXPIRES_IN: '2h',
        JWT_REFRESH_EXPIRES_IN: '30d',
      };
      return map[key];
    }),
  };

  const mockEmailCodeService = {
    send: jest.fn(),
    verify: jest.fn().mockResolvedValue(undefined),
    maskEmail: jest.fn().mockReturnValue('zh***@example.com'),
  };

  const mockSmsCodeService = {
    send: jest.fn(),
    verify: jest.fn().mockResolvedValue(undefined),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: JwtService, useValue: mockJwtService },
        { provide: ConfigService, useValue: mockConfigService },
        { provide: SmsCodeService, useValue: mockSmsCodeService },
        { provide: EmailCodeService, useValue: mockEmailCodeService },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
    prisma = module.get<PrismaService>(PrismaService as any);
    jwtService = module.get<JwtService>(JwtService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('register', () => {
    const dto: RegisterDto = {
      phone: '13800138000',
      email: 'zhangsan@example.com',
      code: '123456',
      name: '张三',
      studentId: '2021001',
      password: 'Password123',
      confirmPassword: 'Password123',
    };

    it('should reject when phone already registered', async () => {
      prisma.users.findUnique.mockResolvedValue({ id: '1' });
      await expect(service.register(dto)).rejects.toThrow(BadRequestException);
    });

    it('should reject when email already registered', async () => {
      prisma.users.findUnique
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: '2' });
      await expect(service.register(dto)).rejects.toThrow('邮箱已注册');
    });

    it('should create user and return userId', async () => {
      prisma.users.findUnique.mockResolvedValue(null);
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashed');
      prisma.users.create.mockResolvedValue({ id: 'new-id' });

      const res = await service.register(dto);
      expect(res.userId).toBeDefined();
      expect(mockEmailCodeService.verify).toHaveBeenCalledWith(
        'zhangsan@example.com',
        'register',
        '123456',
      );
      expect(prisma.users.create).toHaveBeenCalled();
    });
  });

  describe('login', () => {
    const dto: LoginDto = {
      account: '13800138000',
      loginType: 'password',
      password: 'Password123',
    };

    it('should reject non-existent user', async () => {
      prisma.users.findFirst.mockResolvedValue(null);
      await expect(service.login(dto)).rejects.toThrow(UnauthorizedException);
    });

    it('should reject wrong password', async () => {
      prisma.users.findFirst.mockResolvedValue({ id: '1', password_hash: 'hash', status: true });
      (bcrypt.compare as jest.Mock).mockResolvedValue(false);
      await expect(service.login(dto)).rejects.toThrow(UnauthorizedException);
    });

    it('should return tokens on success', async () => {
      prisma.users.findFirst.mockResolvedValue({ id: '1', password_hash: 'hash', status: true });
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      prisma.refresh_tokens.create.mockResolvedValue({});
      const res = await service.login(dto);
      expect(res.accessToken).toBe('token');
      expect(res.refreshToken).toBe('token');
    });

    it('should login with email account', async () => {
      prisma.users.findFirst.mockResolvedValue({ id: '1', password_hash: 'hash' });
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      prisma.refresh_tokens.create.mockResolvedValue({});

      const res = await service.login({ ...dto, account: ' ZhangSan@QQ.com ' });

      expect(prisma.users.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { email: 'zhangsan@qq.com' } }),
      );
      expect(res.accessToken).toBe('token');
    });

    it('should reject unsupported login type', async () => {
      prisma.users.findFirst.mockResolvedValue({ id: '1', password_hash: 'hash', status: true });
      await expect(service.login({ ...dto, loginType: 'wechat' } as any)).rejects.toThrow(BadRequestException);
    });
  });

  describe('verifyResetPasswordCode', () => {
    it('should reject unregistered phone', async () => {
      prisma.users.findUnique.mockResolvedValue(null);
      await expect(service.verifyResetPasswordCode('13800138000', '123456')).rejects.toThrow(
        NotFoundException,
      );
      expect(mockSmsCodeService.verify).not.toHaveBeenCalled();
      expect(mockJwtService.sign).not.toHaveBeenCalled();
    });

    it('should reject wrong sms code without issuing reset token', async () => {
      prisma.users.findUnique.mockResolvedValue({ id: '1' });
      mockSmsCodeService.verify.mockRejectedValueOnce(new BadRequestException('验证码错误'));

      await expect(service.verifyResetPasswordCode('13800138000', '111111')).rejects.toThrow(
        BadRequestException,
      );
      expect(mockJwtService.sign).not.toHaveBeenCalled();
    });

    it('should verify sms code and issue reset token', async () => {
      prisma.users.findUnique.mockResolvedValue({ id: '1' });

      const res = await service.verifyResetPasswordCode(' 13800138000 ', '123456');

      expect(mockSmsCodeService.verify).toHaveBeenCalledWith(
        '13800138000',
        'reset_password',
        '123456',
      );
      expect(mockJwtService.sign).toHaveBeenCalledWith(
        { purpose: 'reset-password', sub: '1' },
        expect.objectContaining({ secret: 'secret:reset-password', expiresIn: '10m' }),
      );
      expect(res).toEqual({ resetToken: 'token' });
    });
  });

  describe('resetPassword', () => {
    const dto: ResetPasswordDto = {
      resetToken: 'reset-token',
      newPassword: 'NewPass123',
      confirmPassword: 'NewPass123',
    };

    it('should reject invalid reset token', async () => {
      mockJwtService.verify.mockImplementation(() => {
        throw new Error('bad token');
      });
      await expect(service.resetPassword(dto)).rejects.toThrow(BadRequestException);
      expect(prisma.users.findUnique).not.toHaveBeenCalled();
    });

    it('should reject token with wrong purpose', async () => {
      mockJwtService.verify.mockReturnValue({ sub: '1', purpose: 'wechat-bind' });
      await expect(service.resetPassword(dto)).rejects.toThrow(BadRequestException);
      expect(prisma.users.findUnique).not.toHaveBeenCalled();
    });

    it('should reject missing user', async () => {
      mockJwtService.verify.mockReturnValue({ sub: '1', purpose: 'reset-password' });
      prisma.users.findUnique.mockResolvedValue(null);
      await expect(service.resetPassword(dto)).rejects.toThrow(NotFoundException);
    });

    it('should reject new password equal to old password', async () => {
      mockJwtService.verify.mockReturnValue({ sub: '1', purpose: 'reset-password' });
      prisma.users.findUnique.mockResolvedValue({ id: '1', password_hash: 'hash' });
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);

      await expect(service.resetPassword(dto)).rejects.toThrow(BadRequestException);
      expect(prisma.users.update).not.toHaveBeenCalled();
    });

    it('should reset password with valid reset token', async () => {
      mockJwtService.verify.mockReturnValue({ sub: '1', purpose: 'reset-password' });
      prisma.users.findUnique.mockResolvedValue({ id: '1', password_hash: 'hash' });
      (bcrypt.compare as jest.Mock).mockResolvedValue(false);
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashed');
      prisma.users.update.mockResolvedValue({});
      prisma.refresh_tokens.deleteMany.mockResolvedValue({ count: 2 });

      await expect(service.resetPassword(dto)).resolves.toBeNull();

      expect(mockJwtService.verify).toHaveBeenCalledWith('reset-token', {
        secret: 'secret:reset-password',
      });
      expect(prisma.users.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: '1' } }),
      );
      expect(prisma.users.update).toHaveBeenCalled();
      expect(prisma.refresh_tokens.deleteMany).toHaveBeenCalledWith({
        where: { user_id: '1' },
      });
    });
  });

  describe('refresh', () => {
    const dto = { refreshToken: 'refresh-old' };

    it('should reject when session record was revoked (e.g. after change-password)', async () => {
      mockJwtService.verify.mockReturnValue({ sub: '1' });
      prisma.refresh_tokens.findUnique.mockResolvedValue(null);
      prisma.refresh_tokens.findMany.mockResolvedValue([]);

      await expect(service.refresh(dto)).rejects.toThrow(UnauthorizedException);
      expect(mockJwtService.sign).not.toHaveBeenCalled();
    });

    it('should reject when session record is expired or revoked', async () => {
      mockJwtService.verify.mockReturnValue({ sub: '1' });
      prisma.refresh_tokens.findUnique.mockResolvedValue({
        id: 'r1',
        user_id: '1',
        revoked_at: new Date(),
        expires_at: new Date(Date.now() + 3600_000),
        users: { status: true },
      });
      prisma.refresh_tokens.findMany.mockResolvedValue([]);

      await expect(service.refresh(dto)).rejects.toThrow(UnauthorizedException);
      expect(mockJwtService.sign).not.toHaveBeenCalled();
    });

    it('should issue access token when session record is valid', async () => {
      mockJwtService.verify.mockReturnValue({ sub: '1' });
      prisma.refresh_tokens.findUnique.mockResolvedValue({
        id: 'r1',
        user_id: '1',
        revoked_at: null,
        expires_at: new Date(Date.now() + 3600_000),
        users: { status: true },
      });

      const res = await service.refresh(dto);

      expect(res).toEqual({ accessToken: 'token', expiresIn: 7200 });
      expect(prisma.refresh_tokens.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { token_hash: expect.any(String) } }),
      );
    });

    it('should still accept legacy bcrypt-hashed sessions', async () => {
      mockJwtService.verify.mockReturnValue({ sub: '1' });
      prisma.refresh_tokens.findUnique.mockResolvedValue(null);
      prisma.refresh_tokens.findMany.mockResolvedValue([
        {
          id: 'r2',
          user_id: '1',
          revoked_at: null,
          expires_at: new Date(Date.now() + 3600_000),
          token_hash: 'legacy-bcrypt-hash',
          users: { status: true },
        },
      ]);
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);

      const res = await service.refresh(dto);

      expect(res.accessToken).toBe('token');
      expect(bcrypt.compare).toHaveBeenCalledWith('refresh-old', 'legacy-bcrypt-hash');
    });
    describe('sendResetPasswordCode', () => {
    it('should reject unregistered phone', async () => {
      prisma.users.findUnique.mockResolvedValue(null);
      await expect(service.sendResetPasswordCode('13800138000')).rejects.toThrow(
        NotFoundException,
      );
      expect(mockSmsCodeService.send).not.toHaveBeenCalled();
    });

    it('should send reset_password sms to the input phone and mask it', async () => {
      prisma.users.findUnique.mockResolvedValue({ id: '1' });
      mockSmsCodeService.send.mockResolvedValue({
        sent: true,
        expiresIn: 300,
        devCode: '123456',
      });

      const res = await service.sendResetPasswordCode(' 13800138000 ');

      expect(mockSmsCodeService.send).toHaveBeenCalledWith('13800138000', 'reset_password');
      expect(res).toEqual({
        sent: true,
        expiresIn: 300,
        devCode: '123456',
        phone: '138****8000',
      });
    });
  });

});

});
