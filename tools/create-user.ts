import { hashPassword, prisma } from '@satmock/db';

// 首次部署时用它创建第一个管理员账号；之后教师与管理员都在后台「教师」页维护
async function main(): Promise<void> {
  const [username, displayName, password, roleArg] = process.argv.slice(2);
  const role = roleArg === 'ADMIN' ? 'ADMIN' : 'TEACHER';

  if (!username || !displayName || !password) {
    throw new Error('用法：pnpm user:create <用户名> <显示名> <密码> [TEACHER|ADMIN]');
  }
  if (password.length < 6) {
    throw new Error('密码至少 6 位');
  }

  const normalized = username.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { username: normalized } });
  if (existing) {
    throw new Error(`用户名 ${normalized} 已存在（角色 ${existing.role}）`);
  }

  const user = await prisma.user.create({
    data: {
      role,
      username: normalized,
      displayName: displayName.trim(),
      passwordHash: hashPassword(password),
    },
  });
  console.log(`已创建 ${user.role} ${user.username}（${user.displayName}）`);
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
