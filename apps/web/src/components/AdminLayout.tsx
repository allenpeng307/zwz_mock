import { LogoutOutlined, ProfileOutlined, ReadOutlined, TeamOutlined } from '@ant-design/icons';
import { Button, Layout, Menu, Space, Typography } from 'antd';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../lib/auth-store';

const MENU_ITEMS = [
  { key: '/admin/questions', icon: <ReadOutlined />, label: '题库' },
  { key: '/admin/exams', icon: <ProfileOutlined />, label: '套题' },
  { key: '/admin/students', icon: <TeamOutlined />, label: '学生' },
];

export function AdminLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((state) => state.user);
  const clear = useAuthStore((state) => state.clear);

  const selectedKey = MENU_ITEMS.find((item) => location.pathname.startsWith(item.key))?.key ?? '/admin/questions';

  return (
    <Layout className="min-h-screen">
      <Layout.Sider theme="light" width={200} className="border-r border-slate-200">
        <div className="px-4 py-5 text-base font-semibold text-slate-800">SAT 模考后台</div>
        <Menu
          mode="inline"
          selectedKeys={[selectedKey]}
          items={MENU_ITEMS}
          onClick={({ key }) => navigate(key)}
        />
      </Layout.Sider>
      <Layout>
        <Layout.Header className="flex items-center justify-between bg-white px-6 shadow-sm">
          <Typography.Text className="text-slate-500">
            {user ? `${user.displayName}（${user.role}）` : ''}
          </Typography.Text>
          <Space>
            <Button
              icon={<LogoutOutlined />}
              onClick={() => {
                clear();
                navigate('/admin/login', { replace: true });
              }}
            >
              退出
            </Button>
          </Space>
        </Layout.Header>
        <Layout.Content className="p-6">
          <Outlet />
        </Layout.Content>
      </Layout>
    </Layout>
  );
}
