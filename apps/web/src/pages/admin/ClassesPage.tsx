import { PlusOutlined } from '@ant-design/icons';
import type { ClassGroup, ClassMember, Student } from '@satmock/contracts';
import {
  Button,
  Card,
  Empty,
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
import { USER_STATUS_LABELS } from '../../lib/labels';
import { reportApiError } from '../../lib/report-error';

type ClassFormValues = { name: string };

export function ClassesPage() {
  const [classes, setClasses] = useState<ClassGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [members, setMembers] = useState<ClassMember[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [memberKeyword, setMemberKeyword] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const [classModalOpen, setClassModalOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<ClassGroup | null>(null);
  const [savingClass, setSavingClass] = useState(false);
  const [classForm] = Form.useForm<ClassFormValues>();

  const [addOpen, setAddOpen] = useState(false);
  const [studentKeyword, setStudentKeyword] = useState('');
  const [studentOptions, setStudentOptions] = useState<Student[]>([]);
  const [studentSearching, setStudentSearching] = useState(false);
  const [pickedStudentIds, setPickedStudentIds] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);

  const selected = classes.find((item) => item.id === selectedId) ?? null;

  const reloadClasses = useCallback(async (keepSelection = true) => {
    setLoading(true);
    try {
      const response = await api.listClasses();
      setClasses(response.items);
      setSelectedId((current) => {
        if (keepSelection && current && response.items.some((item) => item.id === current)) {
          return current;
        }
        return response.items[0]?.id ?? null;
      });
    } catch (error) {
      reportApiError(error, '加载班级失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reloadClasses();
  }, [reloadClasses]);

  const reloadMembers = useCallback(async () => {
    if (!selectedId) {
      setMembers([]);
      return;
    }
    setMembersLoading(true);
    try {
      const response = await api.listClassMembers(selectedId, memberKeyword.trim() || undefined);
      setMembers(response.items);
    } catch (error) {
      reportApiError(error, '加载班级成员失败');
    } finally {
      setMembersLoading(false);
    }
  }, [selectedId, memberKeyword]);

  useEffect(() => {
    void reloadMembers();
  }, [reloadMembers]);

  const openCreateClass = () => {
    setEditingClass(null);
    classForm.resetFields();
    setClassModalOpen(true);
  };

  const openRenameClass = (record: ClassGroup) => {
    setEditingClass(record);
    classForm.setFieldsValue({ name: record.name });
    setClassModalOpen(true);
  };

  const submitClass = async () => {
    let values: ClassFormValues;
    try {
      values = await classForm.validateFields();
    } catch {
      return;
    }
    setSavingClass(true);
    try {
      if (editingClass) {
        await api.renameClass(editingClass.id, { name: values.name });
        message.success('已重命名');
      } else {
        const created = await api.createClass({ name: values.name });
        message.success('班级已创建');
        setSelectedId(created.id);
      }
      setClassModalOpen(false);
      await reloadClasses();
    } catch (error) {
      if (error instanceof ApiError) message.error(error.message);
      else reportApiError(error, editingClass ? '重命名班级失败' : '创建班级失败');
    } finally {
      setSavingClass(false);
    }
  };

  const removeClass = async (record: ClassGroup) => {
    setBusyId(record.id);
    try {
      await api.deleteClass(record.id);
      message.success('班级已删除');
      if (selectedId === record.id) setSelectedId(null);
      await reloadClasses(false);
    } catch (error) {
      if (error instanceof ApiError) message.error(error.message);
      else reportApiError(error, '删除班级失败');
    } finally {
      setBusyId(null);
    }
  };

  const searchStudents = useCallback(async (keyword: string) => {
    setStudentSearching(true);
    try {
      const response = await api.listStudents({
        keyword: keyword.trim() || undefined,
        status: 'ACTIVE',
        page: 1,
        pageSize: 30,
      });
      setStudentOptions(response.items);
    } catch (error) {
      reportApiError(error, '搜索学生失败');
    } finally {
      setStudentSearching(false);
    }
  }, []);

  const openAddMembers = () => {
    setPickedStudentIds([]);
    setStudentKeyword('');
    setAddOpen(true);
    void searchStudents('');
  };

  const addMembers = async () => {
    if (!selectedId) return;
    if (pickedStudentIds.length === 0) {
      message.warning('请选择要加入的学生');
      return;
    }
    setAdding(true);
    try {
      const response = await api.addClassMembers(selectedId, pickedStudentIds);
      setMembers(response.items);
      message.success(`已加入 ${pickedStudentIds.length} 名学生`);
      setAddOpen(false);
      await reloadClasses();
    } catch (error) {
      if (error instanceof ApiError) message.error(error.message);
      else reportApiError(error, '加入班级失败');
    } finally {
      setAdding(false);
    }
  };

  const removeMember = async (studentId: string) => {
    if (!selectedId) return;
    setBusyId(studentId);
    try {
      await api.removeClassMember(selectedId, studentId);
      message.success('已移出班级');
      await reloadMembers();
      await reloadClasses();
    } catch (error) {
      if (error instanceof ApiError) message.error(error.message);
      else reportApiError(error, '移出班级失败');
    } finally {
      setBusyId(null);
    }
  };

  const memberIds = new Set(members.map((item) => item.id));
  const memberColumns: ColumnsType<ClassMember> = [
    {
      title: '用户名',
      dataIndex: 'username',
      width: 180,
      render: (value: string) => <Typography.Text code>{value}</Typography.Text>,
    },
    { title: '姓名', dataIndex: 'displayName' },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: (value: ClassMember['status']) => (
        <Tag color={value === 'ACTIVE' ? 'green' : 'red'}>{USER_STATUS_LABELS[value]}</Tag>
      ),
    },
    {
      title: '操作',
      width: 110,
      render: (_, record) => (
        <Popconfirm
          title="将该学生移出班级"
          description="学生将失去这个班级带来的应考资格，已开始的答卷与已交卷的结果不受影响。"
          okText="移出"
          cancelText="取消"
          okButtonProps={{ danger: true }}
          onConfirm={() => void removeMember(record.id)}
        >
          <Button size="small" danger loading={busyId === record.id}>
            移出
          </Button>
        </Popconfirm>
      ),
    },
  ];

  return (
    <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
      <Card
        title="班级"
        loading={loading && classes.length === 0}
        extra={
          <Button type="primary" size="small" icon={<PlusOutlined />} onClick={openCreateClass}>
            新建班级
          </Button>
        }
      >
        {classes.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="还没有班级，新建一个后把学生编进来"
          />
        ) : (
          <div className="space-y-2">
            {classes.map((item) => {
              const active = item.id === selectedId;
              return (
                <div
                  key={item.id}
                  onClick={() => setSelectedId(item.id)}
                  className={`flex cursor-pointer items-center justify-between rounded-md border px-3 py-2 transition ${
                    active
                      ? 'border-blue-500 bg-blue-50'
                      : 'border-slate-200 bg-white hover:border-slate-400'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-slate-900" title={item.name}>
                      {item.name}
                    </div>
                    <div className="text-xs text-slate-500">{item.memberCount} 名学生</div>
                  </div>
                  <Space size={4} onClick={(event) => event.stopPropagation()}>
                    <Button size="small" onClick={() => openRenameClass(item)}>
                      重命名
                    </Button>
                    <Popconfirm
                      title="删除这个班级"
                      description="套题将失去通过该班级获得的应考资格，已开考学生的答卷不受影响。"
                      okText="删除"
                      cancelText="取消"
                      okButtonProps={{ danger: true }}
                      onConfirm={() => void removeClass(item)}
                    >
                      <Button size="small" danger loading={busyId === item.id}>
                        删除
                      </Button>
                    </Popconfirm>
                  </Space>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Card
        title={selected ? `成员 · ${selected.name}` : '成员'}
        extra={
          <Space size={12}>
            <Input.Search
              allowClear
              disabled={!selected}
              placeholder="搜索用户名或姓名"
              style={{ width: 220 }}
              onSearch={(value) => setMemberKeyword(value)}
            />
            <Button type="primary" disabled={!selected} icon={<PlusOutlined />} onClick={openAddMembers}>
              添加学生
            </Button>
          </Space>
        }
      >
        {selected ? (
          <Table<ClassMember>
            rowKey="id"
            size="small"
            loading={membersLoading}
            columns={memberColumns}
            dataSource={members}
            pagination={false}
            locale={{ emptyText: '这个班级还没有学生' }}
          />
        ) : (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="先在左侧选择或新建一个班级" />
        )}
      </Card>

      <Modal
        open={classModalOpen}
        title={editingClass ? `重命名班级 · ${editingClass.name}` : '新建班级'}
        okText="保存"
        cancelText="取消"
        confirmLoading={savingClass}
        onOk={() => void submitClass()}
        onCancel={() => setClassModalOpen(false)}
        destroyOnHidden
        width={420}
      >
        <Form form={classForm} layout="vertical" className="mt-4" requiredMark={false}>
          <Form.Item
            label="班级名称"
            name="name"
            rules={[
              { required: true, message: '请填写班级名称' },
              { max: 60, message: '班级名称最多 60 字' },
            ]}
          >
            <Input placeholder="例如 2026 春季周六班" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        open={addOpen}
        title="添加学生到班级"
        okText="加入班级"
        cancelText="取消"
        confirmLoading={adding}
        onOk={() => void addMembers()}
        onCancel={() => setAddOpen(false)}
        destroyOnHidden
        width={520}
      >
        <Input.Search
          allowClear
          placeholder="搜索学生用户名或姓名"
          loading={studentSearching}
          onSearch={(value) => {
            setStudentKeyword(value);
            void searchStudents(value);
          }}
          className="mt-2"
        />
        <Select
          mode="multiple"
          showSearch={false}
          className="mt-3 w-full"
          placeholder="选择要加入的学生"
          value={pickedStudentIds}
          onChange={setPickedStudentIds}
          optionFilterProp="label"
          options={studentOptions
            .filter((student) => !memberIds.has(student.id) || pickedStudentIds.includes(student.id))
            .map((student) => ({
              value: student.id,
              label: `${student.username} · ${student.displayName}`,
              disabled: memberIds.has(student.id),
            }))}
        />
        <Typography.Paragraph type="secondary" className="!mb-0 mt-2 text-xs">
          只列出状态为启用的学生；搜索「{studentKeyword || '全部'}」最多显示 30 条。
        </Typography.Paragraph>
      </Modal>
    </div>
  );
}
