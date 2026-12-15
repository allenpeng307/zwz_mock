import {
  ApartmentOutlined,
  DashboardOutlined,
  LogoutOutlined,
  ProfileOutlined,
  ReadOutlined,
  TeamOutlined,
  UserSwitchOutlined,
} from '@ant-design/icons';
import { Button, Layout, Menu, Space, Typography } from 'antd';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../lib/auth-store';

const BASE_ITEMS = [
  { key: '/admin/questions', icon: <ReadOutlined />, label: '题库' },
  { key: '/admin/exams', icon: <ProfileOutlined />, label: '套题' },
  { key: '/admin/students', icon: <TeamOutlined />, label: '学生' },
  { key: '/admin/classes', icon: <ApartmentOutlined />, label: '班级' },
];

const ADMIN_ITEMS = [
  { key: '/admin/dashboard', icon: <DashboardOutlined />, label: '概览' },
  { key: '/admin/teachers', icon: <UserSwitchOutlined />, label: '教师' },
];

export function AdminLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((state) => state.user);
  const clear = useAuthStore((state) => state.clear);

  const isAdmin = user?.role === 'ADMIN';
  const menuItems = isAdmin
    ? [ADMIN_ITEMS[0], ...BASE_ITEMS, ADMIN_ITEMS[1]]
    : BASE_ITEMS;

  const selectedKey =
    menuItems.find((item) => location.pathname.startsWith(item.key))?.key ?? '/admin/questions';

  return (
    <Layout className="min-h-screen">
      <Layout.Sider theme="light" width={200} className="border-r border-slate-200">
        <div className="px-4 py-5 text-base font-semibold text-slate-800">SAT 模考后台</div>
        <Menu
          mode="inline"
          selectedKeys={[selectedKey]}
          items={menuItems}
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
