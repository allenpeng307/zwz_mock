import { PlusOutlined } from '@ant-design/icons';
import type { Student, UserStatus } from '@satmock/contracts';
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

type StudentFormValues = {
  username: string;
  displayName: string;
  password?: string;
  status?: UserStatus;
};

const PAGE_SIZE = 20;

export function StudentManagePage() {
  const [items, setItems] = useState<Student[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState('');
  const [status, setStatus] = useState<UserStatus | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<Student | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [form] = Form.useForm<StudentFormValues>();

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.listStudents({
        keyword: keyword.trim() || undefined,
        status,
        page,
        pageSize: PAGE_SIZE,
      });
      setItems(response.items);
      setTotal(response.total);
    } catch (error) {
      reportApiError(error, '加载学生失败');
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
    form.setFieldsValue({ status: 'ACTIVE' });
    setModalOpen(true);
  };

  const openEdit = (record: Student) => {
    setEditing(record);
    form.setFieldsValue({
      username: record.username,
      displayName: record.displayName,
      password: undefined,
      status: record.status,
    });
    setModalOpen(true);
  };

  const submit = async () => {
    let values: StudentFormValues;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await api.updateStudent(editing.id, {
          displayName: values.displayName,
          status: values.status,
          password: values.password?.trim() ? values.password : undefined,
        });
        message.success('已保存');
      } else {
        await api.createStudent({
          username: values.username.trim().toLowerCase(),
          displayName: values.displayName,
          password: values.password ?? '',
        });
        message.success('学生已创建');
        setPage(1);
      }
      setModalOpen(false);
      await reload();
    } catch (error) {
      if (error instanceof ApiError) message.error(error.message);
      else reportApiError(error, editing ? '保存学生失败' : '创建学生失败');
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (record: Student) => {
    setBusyId(record.id);
    try {
      const next: UserStatus = record.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
      await api.updateStudent(record.id, { status: next });
      message.success(next === 'ACTIVE' ? '已启用' : '已停用');
      await reload();
    } catch (error) {
      reportApiError(error, '修改状态失败');
    } finally {
      setBusyId(null);
    }
  };

  const columns: ColumnsType<Student> = [
    {
      title: '用户名',
      dataIndex: 'username',
      width: 180,
      render: (value: string) => <Typography.Text code>{value}</Typography.Text>,
    },
    { title: '姓名', dataIndex: 'displayName', width: 180 },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: (value: UserStatus) => (
        <Tag color={value === 'ACTIVE' ? 'green' : 'red'}>{USER_STATUS_LABELS[value]}</Tag>
      ),
    },
    {
      title: '答卷（已交 / 全部）',
      width: 160,
      render: (_, record) => `${record.submittedCount} / ${record.attemptCount}`,
    },
    {
      title: '最近登录',
      dataIndex: 'lastLoginAt',
      width: 180,
      render: (value: string | null) => (value ? formatDateTime(value) : '从未登录'),
    },
    {
      title: '创建时间',
      dataIndex: 'createdAt',
      width: 180,
      render: (value: string) => formatDateTime(value),
    },
    {
      title: '操作',
      width: 200,
      render: (_, record) => (
        <Space size={8}>
          <Button size="small" onClick={() => openEdit(record)}>
            编辑
          </Button>
          <Popconfirm
            title={record.status === 'ACTIVE' ? '停用这个学生账号' : '重新启用这个学生账号'}
            description={
              record.status === 'ACTIVE'
                ? '停用后无法再登录，已经开始的答卷仍可继续作答。'
                : '启用后可以正常登录并进入应考名单中的套题。'
            }
            okText={record.status === 'ACTIVE' ? '停用' : '启用'}
            cancelText="取消"
            onConfirm={() => void toggleStatus(record)}
          >
            <Button size="small" danger={record.status === 'ACTIVE'} loading={busyId === record.id}>
              {record.status === 'ACTIVE' ? '停用' : '启用'}
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <Card
      title="学生"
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
            新增学生
          </Button>
        </Space>
      }
    >
      <Table<Student>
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
        title={editing ? `编辑学生 · ${editing.username}` : '新增学生'}
        okText="保存"
        cancelText="取消"
        confirmLoading={saving}
        onOk={() => void submit()}
        onCancel={() => setModalOpen(false)}
        destroyOnHidden
        width={460}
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
            extra={editing ? '用户名是登录账号与应考名单的唯一标识，创建后不可修改' : '登录用，建议使用学号或姓名拼音'}
          >
            <Input disabled={editing !== null} placeholder="输入用户名，建议用学号或姓名拼音" />
          </Form.Item>
          <Form.Item
            label="姓名"
            name="displayName"
            rules={[{ required: true, message: '请填写姓名' }, { max: 40, message: '姓名最多 40 字' }]}
          >
            <Input placeholder="展示在后台与报告中的名字" />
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
            extra={editing ? '留空表示不修改密码' : '学生首次登录使用，请线下告知学生'}
          >
            <Input.Password autoComplete="new-password" placeholder={editing ? '不修改请留空' : '至少 6 位'} />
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
