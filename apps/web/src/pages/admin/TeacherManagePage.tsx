import { PlusOutlined } from '@ant-design/icons';
import type { Teacher, UserStatus } from '@satmock/contracts';
import {
  Button,
  Card,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from '../../lib/apiClient';
import { USER_STATUS_LABELS, formatDateTime } from '../../lib/labels';
import { reportApiError } from '../../lib/report-error';

type TeacherFormValues = {
  username: string;
  displayName: string;
  password?: string;
  role: 'TEACHER' | 'ADMIN';
  status?: UserStatus;
};

const PAGE_SIZE = 20;

export function TeacherManagePage() {
  const [items, setItems] = useState<Teacher[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState('');
  const [status, setStatus] = useState<UserStatus | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<Teacher | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [form] = Form.useForm<TeacherFormValues>();

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.listTeachers({
        keyword: keyword.trim() || undefined,
        status,
        page,
        pageSize: PAGE_SIZE,
      });
      setItems(response.items);
      setTotal(response.total);
    } catch (error) {
      reportApiError(error, '加载教师失败');
    } finally {
      setLoading(false);
    }
  }, [keyword, status, page]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({ role: 'TEACHER', status: 'ACTIVE' });
    setModalOpen(true);
  };

  const openEdit = (record: Teacher) => {
    setEditing(record);
    form.setFieldsValue({
      username: record.username,
      displayName: record.displayName,
      password: undefined,
      role: record.role,
      status: record.status,
    });
    setModalOpen(true);
  };

  const submit = async () => {
    let values: TeacherFormValues;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await api.updateTeacher(editing.id, {
          displayName: values.displayName,
          status: values.status,
          role: values.role,
          password: values.password?.trim() ? values.password : undefined,
        });
        message.success('已保存');
      } else {
        await api.createTeacher({
          username: values.username.trim().toLowerCase(),
          displayName: values.displayName,
          password: values.password ?? '',
          role: values.role,
        });
        message.success('教师账号已创建');
        setPage(1);
      }
      setModalOpen(false);
      await reload();
    } catch (error) {
      if (error instanceof ApiError) message.error(error.message);
      else reportApiError(error, editing ? '保存教师失败' : '创建教师失败');
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (record: Teacher) => {
    setBusyId(record.id);
    try {
      const next: UserStatus = record.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
      await api.updateTeacher(record.id, { status: next });
      message.success(next === 'ACTIVE' ? '已启用' : '已停用');
      await reload();
    } catch (error) {
      if (error instanceof ApiError) message.error(error.message);
      else reportApiError(error, '修改状态失败');
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (record: Teacher) => {
    setBusyId(record.id);
    try {
      await api.deleteTeacher(record.id);
      message.success('账号已删除');
      await reload();
    } catch (error) {
      if (error instanceof ApiError) message.error(error.message);
      else reportApiError(error, '删除教师失败');
    } finally {
      setBusyId(null);
    }
  };

  const columns: ColumnsType<Teacher> = [
    {
      title: '用户名',
      dataIndex: 'username',
      width: 170,
      render: (value: string) => <Typography.Text code>{value}</Typography.Text>,
    },
    { title: '姓名', dataIndex: 'displayName', width: 160 },
    {
      title: '角色',
      dataIndex: 'role',
      width: 110,
      render: (value: Teacher['role']) => (
        <Tag color={value === 'ADMIN' ? 'purple' : 'blue'}>
          {value === 'ADMIN' ? '管理员' : '教师'}
        </Tag>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 90,
      render: (value: UserStatus) => (
        <Tag color={value === 'ACTIVE' ? 'green' : 'red'}>{USER_STATUS_LABELS[value]}</Tag>
      ),
    },
    {
      title: '最近登录',
      dataIndex: 'lastLoginAt',
      width: 170,
      render: (value: string | null) => (value ? formatDateTime(value) : '从未登录'),
    },
    {
      title: '创建时间',
      dataIndex: 'createdAt',
      width: 170,
      render: (value: string) => formatDateTime(value),
    },
    {
      title: '操作',
      width: 250,
      render: (_, record) => (
        <Space size={8}>
          <Button size="small" onClick={() => openEdit(record)}>
            编辑
          </Button>
          <Popconfirm
            title={record.status === 'ACTIVE' ? '停用这个账号' : '重新启用这个账号'}
            description={
              record.status === 'ACTIVE'
                ? '停用后无法登录，已经创建的套题与答卷不受影响。'
                : '启用后可以正常登录后台。'
            }
            okText={record.status === 'ACTIVE' ? '停用' : '启用'}
            cancelText="取消"
            onConfirm={() => void toggleStatus(record)}
          >
            <Button size="small" danger={record.status === 'ACTIVE'} loading={busyId === record.id}>
              {record.status === 'ACTIVE' ? '停用' : '启用'}
            </Button>
          </Popconfirm>
          <Popconfirm
            title="删除这个账号"
            description="删除后无法恢复，该账号创建的套题与题目仍保留。"
            okText="删除"
            cancelText="取消"
            okButtonProps={{ danger: true }}
            onConfirm={() => void remove(record)}
          >
            <Button size="small" danger loading={busyId === record.id}>
              删除
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <Card
      title="教师账号"
      extra={
        <Space size={12}>
          <Input.Search
            allowClear
            placeholder="搜索用户名或姓名"
            style={{ width: 220 }}
            onSearch={(value) => {
              setPage(1);
              setKeyword(value);
            }}
          />
          <Select<UserStatus | 'ALL'>
            style={{ width: 120 }}
            value={status ?? 'ALL'}
            onChange={(value) => {
              setPage(1);
              setStatus(value === 'ALL' ? undefined : value);
            }}
            options={[
              { value: 'ALL', label: '全部状态' },
              { value: 'ACTIVE', label: '启用' },
              { value: 'DISABLED', label: '停用' },
            ]}
          />
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            新增账号
          </Button>
        </Space>
      }
    >
      <Table<Teacher>
        rowKey="id"
        loading={loading}
        columns={columns}
        dataSource={items}
        pagination={{
          current: page,
          pageSize: PAGE_SIZE,
          total,
          showSizeChanger: false,
          onChange: (nextPage) => setPage(nextPage),
        }}
      />

      <Modal
        open={modalOpen}
        title={editing ? `编辑账号 · ${editing.username}` : '新增教师账号'}
        okText="保存"
        cancelText="取消"
        confirmLoading={saving}
        onOk={() => void submit()}
        onCancel={() => setModalOpen(false)}
        destroyOnHidden
        width={480}
      >
        <Form form={form} layout="vertical" className="mt-4" requiredMark={false}>
          <Form.Item
            label="用户名"
            name="username"
            rules={
              editing
                ? []
                : [
                    { required: true, message: '请填写用户名' },
                    { min: 3, max: 64, message: '用户名长度 3-64' },
                    {
                      pattern: /^[A-Za-z0-9._-]+$/,
                      message: '只能包含字母、数字、点、下划线和中划线',
                    },
                  ]
            }
            extra={editing ? '用户名是登录账号，创建后不可修改' : '登录用，建议使用姓名拼音'}
          >
            <Input disabled={editing !== null} placeholder="输入登录用户名" />
          </Form.Item>
          <Form.Item
            label="姓名"
            name="displayName"
            rules={[{ required: true, message: '请填写姓名' }, { max: 40, message: '姓名最多 40 字' }]}
          >
            <Input placeholder="展示在后台与报告中的名字" />
          </Form.Item>
          <Form.Item
            label="角色"
            name="role"
            rules={[{ required: true, message: '请选择角色' }]}
            extra="管理员可以管理教师账号并查看后台概览"
          >
            <Select
              options={[
                { value: 'TEACHER', label: '教师' },
                { value: 'ADMIN', label: '管理员' },
              ]}
            />
          </Form.Item>
          <Form.Item
            label={editing ? '重置密码' : '初始密码'}
            name="password"
            rules={
              editing
                ? [{ min: 6, max: 128, message: '密码至少 6 位' }]
                : [
                    { required: true, message: '请填写初始密码' },
                    { min: 6, max: 128, message: '密码至少 6 位' },
                  ]
            }
            extra={editing ? '留空表示不修改密码' : '首次登录使用，请线下告知本人'}
          >
            <Input.Password
              autoComplete="new-password"
              placeholder={editing ? '不修改请留空' : '至少 6 位'}
            />
          </Form.Item>
          {editing ? (
            <Form.Item label="状态" name="status">
              <Select
                options={[
                  { value: 'ACTIVE', label: '启用' },
                  { value: 'DISABLED', label: '停用' },
                ]}
              />
            </Form.Item>
          ) : null}
        </Form>
      </Modal>
    </Card>
  );
}
