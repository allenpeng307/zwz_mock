import {
  ApartmentOutlined,
  DashboardOutlined,
  LogoutOutlined,
  ProfileOutlined,
  ReadOutlined,
  TeamOutlined,
  UserSwitchOutlined,
} from '@ant-design/icons';
import { Button, Layout, Menu, Space } from 'antd';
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
  const currentLabel = menuItems.find((item) => item.key === selectedKey)?.label ?? '后台';
  const roleLabel = user?.role === 'ADMIN' ? '管理员' : '教师';
  const displayName = user?.displayName ?? user?.username ?? '';

  return (
    <Layout className="min-h-screen">
      <Layout.Sider theme="light" width={200} className="border-r border-slate-200">
        <div className="flex items-center gap-2.5 px-4 py-5">
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[#111111] text-[17px] font-bold leading-none text-white"
            style={{ fontFamily: '"Songti SC", STSong, SimSun, serif' }}
          >
            翥
          </span>
          <span className="text-base font-semibold text-slate-800">知悟翥 模考后台</span>
        </div>
        <Menu
          mode="inline"
          selectedKeys={[selectedKey]}
          items={menuItems}
          onClick={({ key }) => navigate(key)}
        />
      </Layout.Sider>
      <Layout>
        <Layout.Header
          className="flex items-center justify-between border-b border-slate-200 px-6 shadow-none"
          style={{ background: '#ffffff' }}
        >
          <span className="text-base font-semibold text-slate-900">{currentLabel}</span>
          <Space size={12}>
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-900 text-sm font-semibold text-white">
              {displayName.slice(0, 1).toUpperCase()}
            </div>
            <div className="leading-tight">
              <div className="text-sm font-medium text-slate-800">{displayName}</div>
              <div className="text-xs text-slate-500">{roleLabel}</div>
            </div>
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
        <Layout.Content className="p-6">
          <Outlet />
        </Layout.Content>
      </Layout>
    </Layout>
  );
}
