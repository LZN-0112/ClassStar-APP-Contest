# 数据库说明

## 环境要求

- MySQL 8.0+
- 字符集：`utf8mb4`
- 排序规则：`utf8mb4_unicode_ci`
- 业务库名：`class_manage_db`

## 目录内容

| 文件 | 说明 |
|---|---|
| `backup.sh` | 定时备份脚本 |
| `restore.sh` | 数据恢复脚本 |
| `README.md` | 本文档 |

> 表结构以 `back/prisma/schema.prisma` 与 `back/prisma/migrations/` 为唯一事实来源，
> 本目录不再维护历史 `init.sql` / `init_db.sql`，避免与 Prisma 迁移产生分歧。

## 初始化步骤

### 1. 创建数据库与账号

```sql
CREATE DATABASE IF NOT EXISTS class_manage_db
  DEFAULT CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

CREATE USER IF NOT EXISTS 'class_app'@'localhost'
  IDENTIFIED BY '<强随机密码>';
GRANT ALL PRIVILEGES ON class_manage_db.* TO 'class_app'@'localhost';
FLUSH PRIVILEGES;
```

### 2. 执行迁移

```bash
cd back
npx prisma migrate deploy    # 全新库：执行 0_init 基线及后续迁移
npx prisma generate
```

已有旧库接入基线时，改用：

```bash
npx prisma migrate resolve --applied 0_init
```

### 3. 写入演示数据

```bash
cd back
node prisma/seed.js
```

### 4. 验证

```sql
USE class_manage_db;
SHOW TABLES;
SELECT COUNT(*) FROM users;
```

## 应用连接配置

连接串只存放在 `back/.env`（已加入 `.gitignore`，禁止提交）：

```env
DATABASE_URL=mysql://class_app:<URL编码后的密码>@localhost:3306/class_manage_db
DATABASE_READONLY_URL=mysql://class_readonly:<URL编码后的密码>@localhost:3306/class_manage_db
```

模板见 `back/.env.example` / `back/.env.template`，其中仅保留占位符。

## 性能优化建议（my.cnf）

```ini
[mysqld]
character-set-server=utf8mb4
collation-server=utf8mb4_unicode_ci

# InnoDB 缓冲池，建议设置为物理内存的 50%-70%
innodb_buffer_pool_size = 1G

# 连接数
max_connections = 200
wait_timeout = 600
interactive_timeout = 600

# 慢查询
slow_query_log = 1
slow_query_log_file = /var/log/mysql/slow.log
long_query_time = 1

# Binlog
server-id = 1
log_bin = /var/log/mysql/mysql-bin
binlog_format = ROW
expire_logs_days = 7
```

## 安全加固

1. 数据库密码使用强随机值，仅写入 `back/.env`，不得提交到 Git。
2. 生产环境将账号 Host 从 `%` 收紧到具体网段。
3. 应用账号 `class_app` 仅授予 `class_manage_db` 读写权限，遵循最小权限原则。
4. 移除匿名用户并删除测试库。
5. 生产环境启用 MySQL SSL 连接。
6. 使用 `backup.sh` 加入 crontab 定期备份。

## 备份与恢复

```bash
chmod +x backup.sh
./backup.sh

chmod +x restore.sh
./restore.sh /data/backups/class_manage_db/class_manage_db_20260101_020000.sql.gz
```