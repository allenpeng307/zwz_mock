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
        <Layout.Header className="flex items-center justify-between bg-white px-6 shadow-sm">
          <Typography.Text strong>SAT 模考系统</Typography.Text>
          <Space>
            <Typography.Text type="secondary">{user?.displayName ?? ''}</Typography.Text>
            <Button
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
