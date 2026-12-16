import { BgColorsOutlined, LogoutOutlined } from '@ant-design/icons';
import { Button, Layout, Space, Tooltip, Typography } from 'antd';
import { useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../lib/auth-store';
import { LoginDunesWallpaper } from './LoginDunesWallpaper';
import './student-home.css';

export function StudentLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((state) => state.user);
  const clear = useAuthStore((state) => state.clear);
  const [wallpaperEnabled, setWallpaperEnabled] = useState(true);
  // 答题页与答卷复盘页占满整个视口，不显示系统栏，也不限制内容宽度
  const isExamPage = /^\/student\/attempts\/[^/]+(\/report)?$/.test(location.pathname);

  return (
    <Layout
      className={
        isExamPage
          ? 'h-dvh overflow-hidden bg-white'
          : `student-shell min-h-screen${wallpaperEnabled ? ' student-shell--wallpaper' : ''}`
      }
    >
      {isExamPage ? null : (
        <>
          {wallpaperEnabled ? (
            <div className="student-wallpaper" aria-hidden="true">
              <LoginDunesWallpaper />
            </div>
          ) : null}
          <Layout.Header className="student-topbar">
            <Space size={10}>
              <span className="student-logo">翥</span>
              <Typography.Text strong className="student-brand-name">
                知悟翥 模考系统
              </Typography.Text>
            </Space>
            <Space size={12}>
              <span className="student-user">{user?.displayName ?? user?.username ?? ''}</span>
              <Button
                icon={<LogoutOutlined />}
                className="student-logout"
                onClick={() => {
                  clear();
                  navigate('/login', { replace: true });
                }}
              >
                退出
              </Button>
            </Space>
          </Layout.Header>
        </>
      )}
      <Layout.Content className={isExamPage ? 'h-full w-full' : 'student-home'}>
        <Outlet />
      </Layout.Content>
      {isExamPage ? null : (
        <Tooltip title={wallpaperEnabled ? '关闭动态壁纸' : '开启动态壁纸'}>
          <button
            type="button"
            className={`student-wallpaper-toggle${
              wallpaperEnabled ? ' student-wallpaper-toggle--on' : ''
            }`}
            aria-label={wallpaperEnabled ? '关闭动态壁纸' : '开启动态壁纸'}
            aria-pressed={wallpaperEnabled}
            onClick={() => setWallpaperEnabled((current) => !current)}
          >
            <BgColorsOutlined />
          </button>
        </Tooltip>
      )}
    </Layout>
  );
}
