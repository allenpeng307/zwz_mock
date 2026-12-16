import { LogoutOutlined } from '@ant-design/icons';
import { Button, Layout, Space, Typography } from 'antd';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../lib/auth-store';

export function StudentLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((state) => state.user);
  const clear = useAuthStore((state) => state.clear);
  // 答题页与答卷复盘页占满整个视口，不显示系统栏，也不限制内容宽度
  const isExamPage = /^\/student\/attempts\/[^/]+(\/report)?$/.test(location.pathname);

  return (
    <Layout className={isExamPage ? 'h-dvh overflow-hidden bg-white' : 'min-h-screen bg-slate-100'}>
      {isExamPage ? null : (
        <Layout.Header
          className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 px-6 shadow-none"
          style={{ background: '#ffffff' }}
        >
          <Space size={10}>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-sm font-semibold text-white">
              S
            </span>
            <Typography.Text strong className="!text-slate-900">
              SAT 模考系统
            </Typography.Text>
          </Space>
          <Space size={12}>
            <span className="text-sm font-medium text-slate-700">
              {user?.displayName ?? user?.username ?? ''}
            </span>
            <Button
              icon={<LogoutOutlined />}
              onClick={() => {
                clear();
                navigate('/login', { replace: true });
              }}
            >
              退出
            </Button>
          </Space>
        </Layout.Header>
      )}
      <Layout.Content
        className={isExamPage ? 'h-full w-full' : 'mx-auto w-full max-w-5xl p-6'}
      >
        <Outlet />
      </Layout.Content>
    </Layout>
  );
}
