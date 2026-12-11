import { Button, Card, Form, Input, Typography, message } from 'antd';
import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ApiError, api } from '../../lib/apiClient';
import { useAuthStore } from '../../lib/auth-store';

type LoginValues = {
  username: string;
  password: string;
};

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const setSession = useAuthStore((state) => state.setSession);
  const [submitting, setSubmitting] = useState(false);

  const isAdminEntry = location.pathname.startsWith('/admin');
  const from = (location.state as { from?: string } | null)?.from;

  const onFinish = async (values: LoginValues) => {
    setSubmitting(true);
    try {
      const result = await api.login(values.username, values.password);
      setSession(result.accessToken, result.user);
      const target =
        result.user.role === 'STUDENT' ? '/student' : (from ?? '/admin/questions');
      navigate(target, { replace: true });
    } catch (error) {
      message.error(error instanceof ApiError ? error.message : '登录失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100">
      <Card className="w-[380px] shadow-lg">
        <Typography.Title level={4} className="!mb-1">
          SAT 模考系统
        </Typography.Title>
        <Typography.Paragraph type="secondary" className="!mb-6">
          {isAdminEntry ? '教师登录' : '学生登录'}
        </Typography.Paragraph>
        <Form<LoginValues>
          layout="vertical"
          onFinish={onFinish}
          initialValues={{ username: isAdminEntry ? 'teacher' : '' }}
        >
          <Form.Item name="username" label="用户名" rules={[{ required: true, message: '请输入用户名' }]}>
            <Input autoComplete="username" placeholder={isAdminEntry ? 'teacher' : 'stu01'} />
          </Form.Item>
          <Form.Item name="password" label="密码" rules={[{ required: true, message: '请输入密码' }]}>
            <Input.Password autoComplete="current-password" placeholder="demo1234" />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={submitting}>
            登录
          </Button>
        </Form>
      </Card>
    </div>
  );
}
