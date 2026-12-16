import { LockOutlined, UserOutlined } from '@ant-design/icons';
import { Button, Form, Input, message } from 'antd';
import { useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { LoginDunesWallpaper } from '../../components/LoginDunesWallpaper';
import { ApiError, api } from '../../lib/apiClient';
import { useAuthStore } from '../../lib/auth-store';
import { useLiquidGlass } from '../../lib/glass-lens';
import '../login-glass.css';

type LoginValues = {
  username: string;
  password: string;
};

type LoginViewProps = {
  submitting: boolean;
  onFinish: (values: LoginValues) => Promise<void>;
};

function LoginView({ submitting, onFinish }: LoginViewProps) {
  const pageRef = useRef<HTMLDivElement | null>(null);
  useLiquidGlass(pageRef);

  return (
    <div ref={pageRef} className="login-page">
      <div className="login-wallpaper" aria-hidden="true">
        <LoginDunesWallpaper />
      </div>

      <main className="login-shell">
        <div className="login-layout">
          <section className="glass login-hero" data-kind="light" aria-label="系统介绍">
            <div>
              <div className="login-brand">
                <span className="login-logo">翥</span>
                <div>
                  <div className="login-brand-name">知悟翥 模考系统</div>
                  <div className="login-brand-sub">DIGITAL MOCK EXAM</div>
                </div>
              </div>

              <p className="login-kicker">专注 · 清晰 · 从容</p>
              <h1 className="login-title">
                把每一次练习，
                <br />
                变成看得见的进步。
              </h1>
              <p className="login-desc">
                清晰的全真做题体验，配合离线作答、完整计时与逐题回顾，让备考更专注、更从容。
              </p>
            </div>

            <div>
              <div className="login-features">
                <span className="login-feature">全真计时</span>
                <span className="login-feature">离线作答</span>
                <span className="login-feature">逐题回顾</span>
              </div>
              <p className="login-footnote">Practice with clarity.</p>
            </div>
          </section>

          <section className="glass login-card" data-kind="light" aria-labelledby="login-title">
            <span className="login-card-eyebrow">ACCOUNT LOGIN</span>
            <h2 id="login-title" className="login-card-title">
              账号登录
            </h2>
            <p className="login-card-desc">使用已分配的账号和密码登录模考系统</p>

            <Form<LoginValues> layout="vertical" requiredMark={false} onFinish={onFinish}>
              <Form.Item
                name="username"
                label="用户名"
                rules={[{ required: true, message: '请输入用户名' }]}
              >
                <Input
                  size="large"
                  autoComplete="username"
                  prefix={<UserOutlined />}
                  placeholder="请输入用户名"
                />
              </Form.Item>
              <Form.Item
                name="password"
                label="密码"
                rules={[{ required: true, message: '请输入密码' }]}
              >
                <Input.Password
                  size="large"
                  autoComplete="current-password"
                  prefix={<LockOutlined />}
                  placeholder="请输入登录密码"
                />
              </Form.Item>
              <Button
                type="primary"
                htmlType="submit"
                block
                loading={submitting}
                autoInsertSpace={false}
                className="login-submit"
              >
                登录
              </Button>
            </Form>

            <p className="login-note">账号由管理员或任课老师统一创建与维护，如遇登录问题请联系管理员。</p>
          </section>
        </div>
      </main>
    </div>
  );
}

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const setSession = useAuthStore((state) => state.setSession);
  const [submitting, setSubmitting] = useState(false);

  const from = (location.state as { from?: string } | null)?.from;

  const onFinish = async (values: LoginValues) => {
    setSubmitting(true);
    try {
      const result = await api.login(values.username, values.password);
      setSession(result.accessToken, result.user);
      const target =
        result.user.role === 'STUDENT'
          ? '/student'
          : (from ??
            (result.user.role === 'ADMIN' ? '/admin/dashboard' : '/admin/questions'));
      navigate(target, { replace: true });
    } catch (error) {
      message.error(error instanceof ApiError ? error.message : '登录失败');
    } finally {
      setSubmitting(false);
    }
  };

  return <LoginView submitting={submitting} onFinish={onFinish} />;
}
