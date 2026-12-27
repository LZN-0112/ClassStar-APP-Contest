import PhoneFrame from '@/components/layout/PhoneFrame';
import { useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { GradientWave } from '@/components/ui/gradient-wave';
import PasswordToggleButton from '@/components/ui/PasswordToggleButton';
import { useStatusBarStyle } from '@/hooks/useStatusBarStyle';

const PHONE_REGEX = /^1[3-9]\d{9}$/;
const PASSWORD_REGEX = /^(?=.*[A-Za-z])(?=.*\d)[A-Za-z\d@$!%*#?&]{8,20}$/;

/** 手机号脱敏展示 */
function maskPhone(phone: string) {
  return phone.replace(/(\d{3})\d{4}(\d{4})/, '$1****$2');
}

export default function ResetPassword() {
  const navigate = useNavigate();
  useStatusBarStyle(false);
  /** 重置密码分两步：1 验证身份（短信验证码），2 设置新密码 */
  const [step, setStep] = useState<1 | 2>(1);
  const [phone, setPhone] = useState('');
  const [smsCode, setSmsCode] = useState('');
  const [sendingCode, setSendingCode] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = setTimeout(() => setCountdown((v) => v - 1), 1000);
    return () => clearTimeout(timer);
  }, [countdown]);

  /** 发送重置密码短信验证码 */
  const handleSendCode = async () => {
    if (sendingCode || countdown > 0) return;
    if (!PHONE_REGEX.test(phone.trim())) {
      toast.error('请输入正确的 11 位手机号');
      return;
    }
    setSendingCode(true);
    try {
      const res = await api.post('/auth/reset-password/send-code', { phone: phone.trim() });
      const data = res.data?.data || res.data;
      if (data?.devCode) {
        // 测试环境未接入短信服务商，后端回传验证码并自动填入
        setSmsCode(String(data.devCode));
        toast.success('测试环境验证码已自动填入');
      } else {
        toast.success(`验证码已发送至 ${data?.phone || maskPhone(phone.trim())}，请查收短信`);
      }
      setCountdown(60);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '验证码发送失败，请稍后重试');
    } finally {
      setSendingCode(false);
    }
  };

  /** 第一步：校验手机短信验证码，通过后获取重置密码凭证进入下一步 */
  const handleVerify = async () => {
    if (verifying) return;
    if (!PHONE_REGEX.test(phone.trim())) {
      toast.error('请输入正确的 11 位手机号');
      return;
    }
    if (!/^\d{6}$/.test(smsCode)) {
      toast.error('请输入 6 位短信验证码');
      return;
    }
    setVerifying(true);
    try {
      const res = await api.post('/auth/reset-password/verify-code', {
        phone: phone.trim(),
        code: smsCode,
      });
      const data = res.data?.data || res.data;
      const token = data?.resetToken;
      if (!token) throw new Error('身份验证失败，请重新获取验证码');
      setResetToken(String(token));
      setStep(2);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '验证失败，请检查验证码后重试');
    } finally {
      setVerifying(false);
    }
  };

  /** 第二步：设置并确认新密码 */
  const handleReset = async () => {
    if (loading) return;
    if (!PASSWORD_REGEX.test(newPassword)) {
      toast.error('新密码需 8-20 位且同时包含字母和数字');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('两次输入的新密码不一致');
      return;
    }
    setLoading(true);
    try {
      await api.post('/auth/reset-password', {
        resetToken,
        newPassword,
        confirmPassword,
      });
      toast.success('密码重置成功，请重新登录');
      navigate('/login', { replace: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : '重置失败，请稍后重试';
      toast.error(message);
      // 重置凭证过期或失效时退回第一步重新验证身份
      if (/凭证|验证|失效|过期/.test(message)) {
        setResetToken('');
        setSmsCode('');
        setCountdown(0);
        setStep(1);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleBack = () => {
    if (step === 2) {
      setResetToken('');
      setSmsCode('');
      setCountdown(0);
      setStep(1);
      return;
    }
    navigate('/login', { replace: true });
  };

  return (
    <PhoneFrame
      className="bg-white"
      background={
        <GradientWave colors={['#7dd3fc', '#ffffff', '#bfdbfe', '#ffffff', '#93c5fd', '#ffffff']} />
      }
    >
      <div
        data-pencil-name="Status Bar"
        className="box-border relative z-[1] flex h-[62px] w-full shrink-0 flex-row items-center justify-between gap-0 bg-[#FFFFFF] p-[12px_24px_0px_24px]"
      >
        <div
          data-pencil-name="Time"
          className="box-border text-left font-data text-[14px]/[normal] font-semibold text-[#1A1A1A] [white-space:nowrap]"
        >
          9:41
        </div>
        <div
          data-pencil-name="Status Icons"
          className="box-border flex h-fit w-fit shrink-0 flex-row items-center justify-start gap-[6px]"
        >
          <div
            data-pencil-name="Signal"
            className="box-border text-left font-caption text-[14px]/[normal] font-normal text-[#1A1A1A] [white-space:nowrap]"
          >
            ◉◉◉◉
          </div>
          <div
            data-pencil-name="Battery"
            className="box-border text-left font-data text-[14px]/[normal] font-normal text-[#1A1A1A] [white-space:nowrap]"
          >
            100%
          </div>
        </div>
      </div>
      <div
        data-pencil-name="Reset Content"
        className="relative z-[1] box-border flex w-full flex-1 flex-col px-4 pb-[calc(var(--safe-bottom,0px)+16px)]"
      >
        {/* 返回按钮：第二步返回上一步，第一步返回登录页 */}
        <button
          type="button"
          onClick={handleBack}
          className="box-border mt-3 flex h-10 w-10 shrink-0 items-center justify-center text-[#1A1A1A] transition-opacity active:opacity-70"
          aria-label={step === 2 ? '上一步' : '返回'}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-6 w-6"
          >
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>

        {/* 顶部弹性留白：正常机型把标题放在屏幕上部约 1/5 处，小屏/键盘弹起时自动压缩 */}
        <div aria-hidden className="min-h-[16px] flex-[12] shrink-0" />
        <div
          data-pencil-name="Title"
          className="box-border shrink-0 text-left font-heading text-[36px]/[normal] font-bold text-[#1A1A1A] [white-space:nowrap]"
        >
          {step === 1 ? '重置密码' : '设置新密码'}
        </div>
        <div
          data-pencil-name="Subtitle"
          className="box-border mt-2 shrink-0 text-left font-body text-[14px]/[normal] font-normal text-[#4B5563] [white-space:nowrap]"
        >
          {step === 1 ? '验证手机号后设置新密码' : '请输入新密码并再次确认'}
        </div>

        <div aria-hidden className="min-h-[12px] flex-[4] shrink-0" />

        <div
          data-pencil-name="Reset Form"
          className="box-border flex w-full shrink-0 flex-col gap-[12px]"
        >
          {/* 步骤指示 */}
          <div
            data-pencil-name="Step Indicator"
            className="box-border mb-[4px] flex flex-row items-center gap-[8px]"
          >
            <div className="flex items-center gap-[6px]">
              <span
                className={`flex h-[18px] w-[18px] items-center justify-center rounded-full text-[11px] ${
                  step === 1 ? 'bg-[#0062FF] text-[#FFFFFF]' : 'bg-[#E5E7EB] text-[#6B7280]'
                }`}
              >
                1
              </span>
              <span
                className={`text-[12px] ${
                  step === 1 ? 'font-medium text-[#0062FF]' : 'text-[#9CA3AF]'
                }`}
              >
                验证身份
              </span>
            </div>
            <div className="h-[1px] flex-1 bg-[#E5E7EB]" />
            <div className="flex items-center gap-[6px]">
              <span
                className={`flex h-[18px] w-[18px] items-center justify-center rounded-full text-[11px] ${
                  step === 2 ? 'bg-[#0062FF] text-[#FFFFFF]' : 'bg-[#E5E7EB] text-[#6B7280]'
                }`}
              >
                2
              </span>
              <span
                className={`text-[12px] ${
                  step === 2 ? 'font-medium text-[#0062FF]' : 'text-[#9CA3AF]'
                }`}
              >
                设置新密码
              </span>
            </div>
          </div>

          {step === 1 ? (
            <>
              {/* 手机号 */}
              <div
                data-pencil-name="Phone Input"
                className="box-border flex h-[56px] w-full flex-col items-start justify-center gap-2 rounded-lg border-[1px_solid_#E5E7EB] bg-[#FFFFFF] p-[0px_16px] [box-shadow:0px_2px_8px_0px_#0000000D]"
              >
                <input
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel"
                  maxLength={11}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 11))}
                  placeholder="请输入绑定的手机号"
                  className="box-border h-full w-full bg-transparent text-left font-body text-[14px]/[normal] font-normal text-[#1A1A1A] placeholder:text-[#9CA3AF] outline-none"
                />
              </div>

              {/* 短信验证码 */}
              <div
                data-pencil-name="Sms Code Input"
                className="box-border flex h-[56px] w-full flex-row items-center justify-between gap-2 rounded-lg border-[1px_solid_#E5E7EB] bg-[#FFFFFF] p-[0px_16px] [box-shadow:0px_2px_8px_0px_#0000000D]"
              >
                <input
                  type="tel"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={smsCode}
                  onChange={(e) => setSmsCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="请输入短信验证码"
                  className="box-border h-full flex-1 bg-transparent text-left font-body text-[14px]/[normal] font-normal text-[#1A1A1A] placeholder:text-[#9CA3AF] outline-none"
                />
                <button
                  type="button"
                  disabled={sendingCode || countdown > 0}
                  onClick={handleSendCode}
                  className="shrink-0 text-center font-body text-[13px]/[normal] font-medium text-[#0062FF] disabled:text-[#9CA3AF]"
                >
                  {countdown > 0 ? `${countdown}s 后重发` : sendingCode ? '发送中...' : '获取验证码'}
                </button>
              </div>

              {/* 下一步 */}
              <div
                data-pencil-name="Next Button"
                className={`box-border mt-[8px] flex h-[52px] w-full shrink-0 flex-col items-center justify-center gap-2 rounded-lg p-[0px_16px] [box-shadow:0px_4px_16px_0px_#0000000D] ${
                  verifying ? 'bg-[#93C5FD]' : 'bg-[#0062FF]'
                }`}
                onClick={handleVerify}
              >
                <div
                  data-pencil-name="Label"
                  className="box-border text-left font-body text-[16px]/[normal] font-semibold text-[#FFFFFF] [white-space:nowrap]"
                >
                  {verifying ? '验证中...' : '下一步'}
                </div>
              </div>

              {/* 返回登录 */}
              <div
                data-pencil-name="Login Link"
                className="box-border flex h-[20px] w-full flex-row items-center justify-center"
              >
                <button
                  type="button"
                  onClick={() => navigate('/login', { replace: true })}
                  className="text-[13px] text-[#4B5563]"
                >
                  想起密码了？
                  <span className="text-[#0062FF]">去登录</span>
                </button>
              </div>
            </>
          ) : (
            <>
              {/* 已验证手机号 */}
              <div className="box-border flex w-full flex-row items-center justify-between rounded-lg bg-[#EFF6FF] px-[12px] py-[10px]">
                <span className="font-body text-[12px]/[normal] text-[#4B5563]">
                  已验证手机号 {maskPhone(phone.trim())}
                </span>
                <button
                  type="button"
                  onClick={handleBack}
                  className="font-body text-[12px]/[normal] font-medium text-[#0062FF]"
                >
                  更换手机号
                </button>
              </div>

              {/* 新密码 */}
              <div
                data-pencil-name="New Password Input"
                className="box-border flex h-[56px] w-full flex-row items-center justify-between gap-2 rounded-lg border-[1px_solid_#E5E7EB] bg-[#FFFFFF] p-[0px_16px] [box-shadow:0px_2px_8px_0px_#0000000D]"
              >
                <input
                  type={showNewPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="请输入新密码"
                  className="box-border h-full flex-1 bg-transparent text-left font-body text-[14px]/[normal] font-normal text-[#1A1A1A] placeholder:text-[#9CA3AF] outline-none"
                />
                <PasswordToggleButton
                  visible={showNewPassword}
                  onToggle={() => setShowNewPassword((v) => !v)}
                  label="新密码"
                />
              </div>

              {/* 确认新密码 */}
              <div
                data-pencil-name="Confirm Password Input"
                className="box-border flex h-[56px] w-full flex-row items-center justify-between gap-2 rounded-lg border-[1px_solid_#E5E7EB] bg-[#FFFFFF] p-[0px_16px] [box-shadow:0px_2px_8px_0px_#0000000D]"
              >
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="请再次确认密码"
                  className="box-border h-full flex-1 bg-transparent text-left font-body text-[14px]/[normal] font-normal text-[#1A1A1A] placeholder:text-[#9CA3AF] outline-none"
                />
                <PasswordToggleButton
                  visible={showConfirmPassword}
                  onToggle={() => setShowConfirmPassword((v) => !v)}
                  label="确认密码"
                />
              </div>

              {/* 完成重置 */}
              <div
                data-pencil-name="Reset Button"
                className={`box-border mt-[8px] flex h-[52px] w-full shrink-0 flex-col items-center justify-center gap-2 rounded-lg p-[0px_16px] [box-shadow:0px_4px_16px_0px_#0000000D] ${
                  loading ? 'bg-[#93C5FD]' : 'bg-[#0062FF]'
                }`}
                onClick={handleReset}
              >
                <div
                  data-pencil-name="Label"
                  className="box-border text-left font-body text-[16px]/[normal] font-semibold text-[#FFFFFF] [white-space:nowrap]"
                >
                  {loading ? '处理中...' : '完成重置'}
                </div>
              </div>

              {/* 上一步 */}
              <div
                data-pencil-name="Back Link"
                className="box-border flex h-[20px] w-full flex-row items-center justify-center"
              >
                <button
                  type="button"
                  onClick={handleBack}
                  className="text-[13px] text-[#0062FF]"
                >
                  返回上一步
                </button>
              </div>
            </>
          )}
        </div>

        {/* 底部弹性留白：让按钮在正常机型上落在视口下部，同时保持一屏可容纳 */}
        <div aria-hidden className="min-h-[12px] flex-[10] shrink-0" />
      </div>
    </PhoneFrame>
  );
}
