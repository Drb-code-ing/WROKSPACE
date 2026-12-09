# 企业知识库 RBAC 设计与落地：从建表、ORM 到 JWT 鉴权

> 项目：Knowledge Hub（NestJS 11 + TypeORM + PostgreSQL/pgvector + Redis + React 19 + antd 6）
> 范围：用户 / 角色 / 权限 / 团队 四块数据模型，以及注册、登录、鉴权、权限计算、邮箱激活的完整链路。
> 状态：RBAC 数据层、权限计算、JWT 双 Token、四层全局守卫、注册 + 邮箱激活均已完成；refreshToken 白名单、权限版本号、前端拦截器为下一步。

## 怎么用这篇笔记

按学习顺序走，五条主线：

| 顺序 | 主线 | 对应章节 | 面试怎么讲 |
|---|---|---|---|
| 1 | 数据层 | 二、三、四 | “八张表怎么拆、为什么用角色做模板、权限树怎么存” |
| 2 | 代码落地 | 五、六 | “Entity / Repository / Module 各是什么，DTO 挡在哪一层” |
| 3 | 身份 | 七 7.1、八 | “登录校验顺序、双 token 怎么分工、payload 放什么” |
| 4 | 授权 | 七 7.2 ~ 7.4 | “权限怎么算、APP_GUARD 怎么装配四层守卫链、数据权限和角色权限的区别” |
| 5 | 新用户 | 七 7.5、八 8.8 | “MailerModule 与 Redis 怎么配置、注册状态机、激活令牌为什么用 Redis 而不是 JWT” |

复习方法：先看每章末尾的 **面试锚点**，能复述就跳过；卡住再回正文看细节。第十章是追问清单，留到最后自测。

---

## 一、为什么知识库必须做 RBAC

企业知识库和普通博客最大的区别是：**内容有归属，用户有身份，操作有边界**。

- 一份文档属于某个**团队**，只有同团队或有授权的人能看到；
- 文档发布要经过**审核**，审核员和管理员的权限不同；
- 后台菜单、按钮、接口三层都要控制，不能只藏前端按钮；
- 人员会转岗、离职、临时借调，权限必须能**批量调整**。

如果直接把权限挂在用户身上（`user_permission` 一张表打天下），100 人 × 20 权限就是 2000 行；新增一个“导出 PDF”权限要执行 100 次 INSERT。于是引入角色作为**权限的模板**：

```
用户 --(N:N)--> 角色 --(N:N)--> 权限
```

一句话：**用户只绑定角色，角色绑定权限，权限与用户解耦。**

> **面试锚点**：为什么不把权限直接挂用户，而要引入角色？——为了批量管理。100 人 × 20 权限是 2000 行，新增一个“导出 PDF”权限要写 100 条 INSERT；引入角色后只改角色一行，用户的权限随之变化。

---

## 二、表结构总览

### 2.1 八张核心表

| 表 | 定位 | 关键字段 |
|---|---|---|
| `kh_user` | 用户主数据 | `id`、`username`（未删除唯一）、`password`(bcrypt)、`status`、`deleted` |
| `kh_role` | 角色字典 | `role_code`(唯一)、`role_name`、`status` |
| `kh_user_role` | 用户-角色关系 | `user_id`、`role_id`，`UNIQUE(user_id, role_id)` |
| `kh_permission` | 权限字典（树） | `parent_id`、`permission_code`(唯一)、`permission_type`、`menu_url`、`api_url`、`method`、`sort` |
| `kh_role_permission` | 角色-权限关系 | `role_id`、`permission_id`，联合唯一 |
| `kh_user_permission` | 用户直授权限（例外通道） | `user_id`、`permission_id`，联合唯一 |
| `kh_team` | 团队（树） | `leader_id`、`parent_id`、`team_name` |
| `kh_team_member` | 团队成员 | `team_id`、`user_id`、`member_role`(leader/member) |

### 2.2 关系图

```
                    ┌──────────────┐
                    │   kh_user    │
                    └──────┬───────┘
             ┌─────────────┼────────────────┐
             │             │                │
   kh_user_role      kh_user_permission   kh_team_member
             │             │                │
             ▼             ▼                ▼
       ┌──────────┐   ┌────────────┐   ┌───────────┐
       │ kh_role  │   │kh_permission│  │ kh_team   │
       └────┬─────┘   └─────▲──────┘   └───────────┘
            │               │
   kh_role_permission ──────┘
```

三条链路要分清：

1. **认证链**：`kh_user` → 校验密码 → 得到身份；
2. **授权链**：`kh_user` → `kh_user_role` → `kh_role` → `kh_role_permission` → `kh_permission`（函数式：角色权限并集）；
3. **数据权限链**：`kh_user` → `kh_team_member` / `kh_team.leader_id` → 可见的 `team_id` 集合，用于文档过滤。

> **面试锚点**：八张表怎么分？——四张主数据（user / role / permission / team）+ 四张关系表（三张授权关系 + 团队成员）。三条链路要能立刻说出：认证链、授权链、数据权限链。

---

## 三、表怎么拆：设计取舍

### 3.1 主数据、关系数据、树数据分开

- **主数据**（user/role/permission/team）：一行一个实体，带 `status`、`deleted`、审计时间；
- **关系数据**（三张关联表）：只存外键 + 时间，绝不放冗余字段，靠 JOIN 取；
- **树数据**（permission/team）：统一用 `parent_id`，`0` 表示根。

### 3.2 `role_code` 与 `role_name` 必须解耦

```sql
(2000...001, '管理员', 'ROLE_ADMIN', '系统管理')
```

- `role_name` 是展示文案，可以改成“系统管理员”，可以做多语言；
- `role_code` 是**唯一契约**，代码里只认它：`RoleCode.Admin = 'ROLE_ADMIN'`。

同理，`permission_code` 是运行时校验的唯一依据，`permission_name` 只用于展示。

### 3.3 关联表也要有自己的主键

三张关联表都有独立 `id`（雪花），并加 `UNIQUE(user_id, role_id)`：

- 独立主键便于单独删除某条授权、便于审计日志引用；
- 唯一约束防止重复授权（前端重复点击、并发请求）；
- 只对 `user_id` 建索引，支撑“查我的角色”这类高频查询。

### 3.4 软删除与唯一索引的坑

用户表用 `deleted` 软删除，但 `username` 需要“未删除时唯一”：

```sql
CREATE UNIQUE INDEX uk_kh_user_username ON kh_user(username) WHERE deleted = false;
```

普通 `UNIQUE(username)` 会导致“删掉的用户名不能再用”。**部分唯一索引**是 PostgreSQL 处理这种需求的标准做法，MySQL 没有，这一点在面试里经常被追问。

### 3.5 雪花 ID 与 JS 精度

数据库 `BIGINT`（雪花 ID，19 位）超过 JS 安全整数 `2^53-1`，直接读会**精度丢失**。项目统一用 TypeORM 转换器解决：

```ts
export const bigintTransformer: ValueTransformer = {
  to: (v) => v,                                  // 入库保持 bigint
  from: (v) => (v == null ? v : String(v)),      // 出库转 string
};
```

Entity 里所有 `bigint` 字段都标注 `transformer: bigintTransformer`，TS 类型用 `string`。这样接口 JSON 里也是字符串，前端不需要 `BigInt`。

### 3.6 每个表都有的“公共字段”

`status`（0 禁用 / 1 正常）、`deleted`、`created_at`、`updated_at`。统一的好处是：所有查询都能套同一套过滤规则，权限校验也统一判断 `status = 1 AND deleted = false`。

> **面试锚点**：设计取舍说三点就够——`code` 与 `name` 解耦（契约稳定）、关联表用独立主键 + 联合唯一（既能审计又能防重）、软删除用 PostgreSQL 部分唯一索引（MySQL 没有）。

---

## 四、树状权限机制

### 4.1 为什么权限需要树

权限天然是分层的：

```
系统管理 (菜单, parent=0)
├─ 用户管理 (菜单)
├─ 角色管理 (菜单)
├─ 权限管理 (菜单)
│   ├─ 新增权限 (按钮)
│   ├─ 编辑权限 (按钮)
│   └─ 删除权限 (按钮)
└─ 团队管理 (菜单)
```

三个直接收益：

1. **前端菜单可以递归渲染**（antd `Menu` 的 `items` 需要 children）；
2. **授权页可以勾选级联**：勾“权限管理”，三个按钮自动勾上；
3. **接口级权限可以挂在菜单下**，形成“菜单 → 按钮 → 接口”的完整链路。

### 4.2 `permission_type` 三层含义

| 值 | 类型 | 控制对象 | 谁来校验 |
|---|---|---|---|
| 1 | 菜单 | 侧边栏、前端路由 | 前端按权限列表动态生成路由；后端不拦 |
| 2 | 按钮 | 页面操作按钮 | 前端 `v-permission` / 条件渲染 |
| 3 | 接口 | HTTP API | 后端 Guard 按 `permission_code` 校验 |

设计思想：**前端可见性只是体验，接口校验才是安全边界**。菜单和按钮负责“少让用户困惑”，接口权限负责“防越权”。

### 4.3 树的两种实现方式

**方案 A：邻接表（本项目采用）** —— 只存 `parent_id`。

- 优点：写入简单、改层级只改一行、符合直觉；
- 缺点：查整棵子树需要递归。

用 PostgreSQL 递归 CTE：

```sql
WITH RECURSIVE sub AS (
  SELECT id FROM kh_permission WHERE id = $1
  UNION ALL
  SELECT p.id FROM kh_permission p JOIN sub ON p.parent_id = sub.id
)
SELECT id FROM sub;
```

但**权限树规模很小**（几十到几百条），工程上更常见的做法是：

1. 一次查出全部 `status=1 AND deleted=false` 的权限；
2. 在内存里按 `parent_id` 建树（`Map<id, node>`）；
3. 前端拿到的就是嵌套结构，勾选/回显都在内存完成。

这比每次递归查库简单得多，也不需要额外索引。

**方案 B：闭包表 / 物化路径** —— 适合层级深、频繁查子树的大规模组织架构。权限表没必要，属于过度设计。

### 4.4 `sort` 与稳定排序

前端菜单顺序不能依赖 `id`（雪花不保证业务顺序）或创建时间，必须显式 `sort` 字段，`ORDER BY sort ASC, id ASC` 保证稳定。

> **面试锚点**：权限树怎么存、怎么查最快？——邻接表 `parent_id` 存储；权限量小，所以全量查库后在内存按 `parent_id` 建树，不搞递归 CTE。`permission_type` 分菜单/按钮/接口三层，其中**只有接口权限是安全边界**。

---

## 五、ORM 落地：Entity / Repository / Module

### 5.1 Entity 是什么

Entity 是**数据库表在代码里的类型化声明**，不执行查询，只提供元数据：

```ts
@Entity('kh_permission')
export class PermissionEntity {
  @PrimaryColumn({ type: 'bigint', transformer: bigintTransformer })
  id: string;

  @Column({ name: 'parent_id', type: 'bigint', default: '0', transformer: bigintTransformer })
  parentId: string;

  @Column({ name: 'permission_code', type: 'varchar', length: 100, unique: true })
  permissionCode: string;

  /** 1 菜单 2 按钮 3 接口 */
  @Column({ name: 'permission_type', type: 'smallint' })
  permissionType: number;
}
```

三条约定：

- **属性名用 camelCase，列名用 snake_case**，靠 `name` 显式映射，不依赖命名策略魔法；
- **类型必须显式写**（`type: 'varchar', length: 100`），因为 TS 类型编译后被擦除，运行时拿不到长度；
- **可空字段用 `nullable: true` + `?:`**，避免 `strictNullChecks` 下到处报错。

### 5.2 Repository 与 Module

`TypeOrmModule.forFeature([...])` 负责在**本模块**注册 `Repository<T>` 这个 provider；Controller/Service 里用 `@InjectRepository(T)` 领取：

```ts
@Module({
  imports: [
    TeamModule, // 需要用 TeamService，导入整个模块
    TypeOrmModule.forFeature([
      UserEntity, UserRoleEntity, RoleEntity,
      RolePermissionEntity, UserPermissionEntity, PermissionEntity,
    ]),
  ],
  providers: [UserService, PermissionService],
  exports: [UserService],
})
export class UserModule {}
```

注意两点：

- `exports: [UserService]` 才能被 `AuthModule` 注入；
- 模块间依赖用**模块导入**，不要直接 import 别的模块的 Service 类来 new。

### 5.3 QueryBuilder：联表查角色编码

抽象方法（`find`）表达不了“三表联查只要一列”，这时候用 QueryBuilder：

```ts
const rows = await this.userRoleRepo
  .createQueryBuilder('ur')
  .innerJoin(RoleEntity, 'r', 'r.id = ur.role_id')
  .where('ur.user_id = :userId', { userId })
  .andWhere('r.status = 1')
  .select('r.role_code', 'roleCode')
  .getRawMany<{ roleCode: string }>();

return rows.map((item) => item.roleCode);
```

四个要点：

1. `createQueryBuilder('ur')` 决定 **FROM 哪张表**（别名 `ur`）；
2. `innerJoin(RoleEntity, ...)` 的第一个参数是**实体**（表的定义），不是 Repository；
3. `:userId` 是**参数占位符**，TypeORM 会编译成 `$1`，天然防 SQL 注入；
4. `getRawMany()` 返回扁平对象 `[{ roleCode }]`，所以别名要起成 camelCase，最后 `map` 成 `string[]`。

### 5.4 避免 N+1：批量 IN + 并行

“查用户能访问的团队”需要两个来源：成员关系 + 负责人身份。如果写成循环查详情，就是典型 N+1。项目里的做法：

```ts
// ① 两个来源并行查：成员关系 + 负责人身份
const [memberRows, ledRows] = await Promise.all([
  this.teamMemberRepo.createQueryBuilder('tm')
    .select('tm.team_id', 'teamId')
    .where('tm.user_id = :userId', { userId })
    .getRawMany<{ teamId: string }>(),
  this.teamRepo.find({ where: { leaderId: userId, deleted: false }, select: ['id'] }),
]);

// ② 合并去重：负责人通常也在成员表里
const ids = [...new Set([...memberRows.map((r) => r.teamId), ...ledRows.map((r) => r.id)])];
if (ids.length === 0) return [];

// ③ 回表批量查，顺带过滤已解散的团队
const teams = await this.teamRepo.find({ where: { id: In(ids), deleted: false }, select: ['id', 'teamName'] });
return teams.map((t) => String(t.id));
```

设计点：

- **两个不相干的查询并行**（`Promise.all`），把两次往返压成一次等待；
- **必须去重**：负责人通常也在成员表里，两个结果天然重叠；
- **最后一次回表**用 `IN` 批量查，并过滤 `deleted`（成员关系可能还在，但团队已解散）；
- `select` 只取需要的列，减少 IO 与序列化成本。

> **面试锚点**：Entity 是“表在代码里的类型化声明”，Repository 是“操作这张表的工具”；`forFeature` 在本模块注册 Repository，`exports` 之后才能被别的模块注入；联表只取一列用 QueryBuilder + `getRawMany`，多来源合并用 `Promise.all` + `Set` 去重避免 N+1。

---

## 六、DTO 与校验：把脏数据挡在 Service 之外

三层数据对象要分清：

| 类型 | 面向 | 例子 | 能不能带 password |
|---|---|---|---|
| DTO | HTTP 请求/响应 | `LoginDto` | 只带明文入参，绝不回传 |
| Entity | 数据库表 | `UserEntity` | 带 hash |
| VO/AuthUser | 业务内部传递 | `AuthUser` | 不带 |

全局校验管道注册在 `AppModule`（`APP_PIPE`），等效于 `app.useGlobalPipes()`，但对 DI 和测试更友好。`APP_PIPE` 与 7.3 的 `APP_GUARD` 是同一套机制：都是 Nest 预定义的 provider token，`provide` 指定增强器类型，`useValue` 直接给实例、`useClass` 让 Nest 自己实例化。配置如下：

```ts
{
  provide: APP_PIPE,
  useValue: new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    transformOptions: { enableImplicitConversion: true },
  }),
}
```

- `transform`：把裸 JSON 变成 DTO 实例，装饰器才生效；
- `whitelist` + `forbidNonWhitelisted`：**多传字段直接 400**，从根上防“前端偷偷传 `roles: ['ROLE_ADMIN']`”这类越权赋值；
- `enableImplicitConversion`：`"1"` → `1` 这类类型转换。

> **面试锚点**：三层对象要分清——DTO 是接口边界（只带明文入参，绝不回传密码）、Entity 是表映射（带 hash）、VO 是业务对象。`whitelist` + `forbidNonWhitelisted` 能从根上挡住“前端偷偷传 `roles`”这类越权赋值。

---

## 七、权限计算的完整流程

### 7.1 登录链路（已实现）

```
POST /auth/login { username, password }
  │
  ├─ ValidationPipe 校验 LoginDto（400 直接返回）
  ├─ AuthService.login
  │    └─ UserService.validateCredentials
  │         ├─ findByUsername（WHERE username AND deleted = false）
  │         ├─ status !== 1        → 401 用户已被禁用
  │         ├─ emailVerified === 0 → 401 邮箱未验证
  │         ├─ bcrypt.compare      → 失败统一 401 用户名或密码错误
  │         ├─ getRoleCodes        → ['ROLE_ADMIN', ...]
  │         ├─ PermissionService.getUserPermissionCodes
  │         └─ TeamService.listAccessibleTeamIds
  ├─ touchLastLogin 更新 last_login_at
  └─ 返回 LoginResult：accessToken + refreshToken + userInfo + expiresIn
```

两个安全细节：

1. **“用户不存在”和“密码错误”用同一句提示**，防止用户枚举；
2. 用户不存在时也执行一次假 hash 比较，可以抹平响应时间差异（进阶）。

### 7.2 权限集合怎么算

```
最终权限 = (该用户所有启用角色的权限并集) ∪ (用户直授权限)
```

`PermissionService` 里两条查询分别取：

```ts
// ① 直授
FROM kh_user_permission up
JOIN kh_permission p ON up.permission_id = p.id
WHERE up.user_id = $1 AND p.status = 1 AND p.deleted = false

// ② 角色链路（DISTINCT 去重：多角色可能有同一权限）
SELECT DISTINCT p.permission_code
FROM kh_user_role ur
JOIN kh_role_permission rp ON ur.role_id = rp.role_id
JOIN kh_permission p ON rp.permission_id = p.id
WHERE ur.user_id = $1 AND p.status = 1 AND p.deleted = false
```

合并用 `Set`，天然去重。此外还有一个**管理员兜底**：

```ts
const isAdmin = roleCodes.some((r) =>
  (ADMIN_ROLES as readonly string[]).includes(r.roleCode),
);
if (isAdmin) {
  for (const code of ADMIN_OPERATION_PERMISSIONS) set.add(code);
}
```

为什么要有这一步：管理员权限涉及系统配置类接口，如果漏配一条 `kh_role_permission` 数据，管理员会被“锁在门外”；用常量兜底，保证超管永远可用，同时避免把上百条权限逐条插库。

### 7.3 守卫链：认证 → 加载用户 → 角色 → 权限（已实现）

Nest 的 `APP_GUARD` 是**按注册顺序依次执行**的，全部返回 `true` 才进入 Controller。项目把一次请求拆成四段，每段只解决一个问题：

```
请求
 ├─ JwtAuthGuard      验签：你是谁？             失败 → 401
 ├─ UserLoaderGuard   查库：加载完整用户          失败 → 401
 ├─ RolesGuard        角色：岗位够不够？          失败 → 403
 └─ PermissionGuard   权限点：这个操作能做吗？    失败 → 403
 → Controller
```

注册在 `AuthModule`，数组顺序就是执行顺序：

```ts
// auth.module.ts
providers: [
  AuthService,
  { provide: APP_GUARD, useClass: JwtAuthGuard },      // 1. 认证
  { provide: APP_GUARD, useClass: UserLoaderGuard },   // 2. 加载用户
  { provide: APP_GUARD, useClass: RolesGuard },        // 3. 角色
  { provide: APP_GUARD, useClass: PermissionGuard },   // 4. 权限
]
```

为什么拆成四个而不是塞进一个类里？每层职责单一，能单独测试、单独替换。以后要加“租户隔离”“IP 白名单”，只是再插一个守卫，不用改已有逻辑。

#### 7.3.1 先把四个 API 串起来

守卫链看起来只是几个 `if`，真正让它们生效的是一套固定的协作机制。先看它在整个请求生命周期里的位置：

```
请求
 → Middleware        最外层，拿不到认证结果
 → Guard             认证 / 授权  ← 本章主角
 → Interceptor (前)
 → Pipe              DTO 校验 / 类型转换
 → Controller 方法
 → Interceptor (后)
 → ExceptionFilter   统一错误响应
```

这个顺序解释了三件常被问的事：

- **中间件在守卫之前**：拿不到 `request.user`，所以认证不能写在中间件里；
- **守卫在管道之前**：没带 token 的请求返回 401，而不是 DTO 校验失败 400；
- **管道在守卫之后**：未登录请求根本不会触发 DTO 校验，省一次无意义的解析。

守卫链本身由四个 API 组成，缺一环就只剩“写了但没跑”：

| API | 来源 | 职责 |
|---|---|---|
| `APP_GUARD` | `@nestjs/core` | DI token，把类注册成**全局守卫** |
| `SetMetadata` | `@nestjs/common` | 把业务标记挂到**路由的元数据**上 |
| `CanActivate` | `@nestjs/common` | 约定守卫的入口方法 `canActivate` |
| `Reflector` | `@nestjs/core` | 在运行时**读回**元数据 |

一次请求的完整数据流：

```
@Roles('ROLE_ADMIN')                        ← 写法：装饰器
   └─ SetMetadata('roles', [...])           ← 实际执行：向路由写元数据
        └─ 元数据挂在 handler / class 上
                                        ↓ 请求到达
APP_GUARD 注册的 RolesGuard                 ← Nest 自动调用，不需要 @UseGuards
   └─ canActivate(context)                  ← 约定入口，返回 boolean
        ├─ context.getHandler() / getClass() ← 定位当前路由
        ├─ reflector.getAllAndOverride(...)  ← 读出 'ROLE_ADMIN'
        └─ true 放行 / false 抛 403
```

**1）`APP_GUARD` 是 token，不是装饰器**

```ts
// auth.module.ts
providers: [
  { provide: APP_GUARD, useClass: JwtAuthGuard },
]
```

`APP_GUARD` 是 Nest 预定义的 DI token。启动时 Nest 扫描所有模块的 providers，把带这个 token 的实例收集进“全局守卫列表”，之后**每个请求**都会先过它们。Controller 上不用写 `@UseGuards()`——这就是“全局”的含义，也是它和 `@UseGuards()` 的唯一区别。

**2）执行顺序：全局 → 控制器 → 路由**

```
APP_GUARD 注册的全局守卫（按 providers 数组顺序）
  → @UseGuards() 挂在 Controller 上
    → @UseGuards() 挂在方法上
```

全局守卫之间**严格按注册顺序**执行，前一个返回 `false` 或抛异常，后面的根本不执行。这就是为什么数组顺序必须是“验签 → 查库 → 角色 → 权限”：顺序反了，后面的守卫拿不到前面挂上去的 `request.user`。

**3）`SetMetadata` 写、`Reflector` 读**

```ts
// 写：装饰器本质就是一行 SetMetadata
export const Roles = (...roles: RoleCodeValue[]) =>
  SetMetadata(ROLES_KEY, roles);   // ROLES_KEY = 'roles'
```

`SetMetadata(key, value)` 把键值挂到**被装饰的方法或类**上，底层是 `Reflect.defineMetadata`。它不参与运行时逻辑，纯粹“留个记号”。`@Public()` 就是同一套写法：`SetMetadata(IS_PUBLIC_KEY, true)`，只不过读它的是 `JwtAuthGuard` 而不是 `RolesGuard`。

```ts
// 读：守卫里用 Reflector 取回来
const required = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
  context.getHandler(),   // 方法
  context.getClass(),     // 类
]);
```

`getAllAndOverride` 的两个关键行为：

- **从两个位置找**：先在方法上找，找到就返回；方法上没有，再看类。所以 `@Roles()` 标在 Controller 类上，对整个控制器生效；
- **override**：两处都有值时，**方法优先**，不是合并。

两处都没标时返回 `undefined`，守卫据此判断“这个接口没有角色要求，直接放行”。

**4）`CanActivate` 与 `ExecutionContext`**

```ts
interface CanActivate {
  canActivate(context: ExecutionContext): boolean | Promise<boolean> | Observable<boolean>;
}
```

- 返回 `true` → 放行；返回 `false` → Nest 抛 `ForbiddenException`（403）；
- 直接 `throw` → 用你抛的异常（401/403 自己控制）；
- 支持 Promise，所以守卫里可以查库（`UserLoaderGuard` 就是 `async`）。

`ExecutionContext` 是“当前请求的上下文句柄”，守卫里最常用的三个方法：

| 方法 | 拿到什么 | 用途 |
|---|---|---|
| `getHandler()` | 当前路由处理函数的引用 | 读方法上的元数据 |
| `getClass()` | 当前 Controller 类 | 读类上的元数据 |
| `switchToHttp().getRequest()` | 原始 `req` 对象 | 取 header、挂 `request.user` |

**5）参数装饰器：`createParamDecorator`**

`@CurrentUser()` 是另一类装饰器——不写元数据，而是在**方法执行时**从 `ExecutionContext` 取值，注入到参数上：

```ts
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest();
    return request.user;   // 守卫链已经挂好的用户
  },
);

// 用法
@Get('me')
getMe(@CurrentUser() user: AuthUser) { ... }
```

两类装饰器的区别要分清：

| | 元数据装饰器（`@Roles`） | 参数装饰器（`@CurrentUser`） |
|---|---|---|
| 执行时机 | 路由注册时写入元数据 | 每次请求、方法调用前 |
| 谁来读 | 守卫里的 `Reflector` | Nest 的参数解析器 |
| 作用 | 告诉守卫“要求什么” | 把 `request.user` 取出来当参数 |

所以 `@Roles()` 必须配合守卫才有意义，`@CurrentUser()` 则直接省掉手写 `@Req() req` 再取 `req.user`。

> **一句话**：`SetMetadata` 贴标签，`Reflector` 撕标签，`canActivate` 是检查标签的入口，`APP_GUARD` 让这套检查对所有请求自动执行。

#### 7.3.2 JwtAuthGuard：只负责验签

```ts
canActivate(context: ExecutionContext): boolean {
  // 1. @Public() 标记的接口直接放行（登录、刷新、健康检查）
  const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
    context.getHandler(),
    context.getClass(),
  ]);
  if (isPublic) return true;

  // 2. 只接受 Authorization: Bearer <token>
  const token = context.switchToHttp().getRequest().headers.authorization
    ?.replace(/^Bearer\s+/i, '');
  if (!token) throw new UnauthorizedException('未登录');

  // 3. 验签 + 过期校验
  let payload: AccessTokenPayload;
  try {
    payload = this.jwtService.verify<AccessTokenPayload>(token);
  } catch {
    throw new UnauthorizedException('登录状态已失效');
  }

  // 4. 防止把 refreshToken 当 accessToken 用
  if (payload.type !== 'access') {
    throw new UnauthorizedException('令牌类型错误');
  }

  request.user = payload;   // 只挂身份，不查库
  return true;
}
```

两个关键设计：

1. **顺序不能反**：先认证再授权，否则权限校验拿不到用户身份；
2. **`@Public()` 是必须的**：全局守卫会把 `/auth/login` 也拦住，没有这个装饰器就会“登录需要先登录”的死循环。

`getAllAndOverride` 会依次在**方法**和**类**上找标记，第一个有值的生效，所以 `@Public()` 既能标在单个接口上，也能标在整个 Controller 上。

#### 7.3.3 UserLoaderGuard：把 sub 换成完整用户

这是整套守卫链里**唯一查库的一层**。

JWT 是无状态的，验签后手里只有：

```ts
{ sub: '1000000000000000001', username: 'admin', type: 'access' }
```

没有角色、没有权限、没有团队。而后面两个守卫要读的恰恰是这些，所以中间必须有一个“把身份证换成完整档案”的环节：

```ts
@Injectable()
export class UserLoaderGuard implements CanActivate {
  constructor(
    private readonly userService: UserService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // @Public() 接口没有登录态，直接跳过，避免多余查库
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<LoaderRequest>();
    const payload = request.user as AccessPayload | undefined;
    if (!payload?.sub) throw new UnauthorizedException('未登录');

    // 按 sub 查库：角色、权限、团队一次拿全，直接覆盖 payload
    request.user = await this.userService.buildAuthUser(payload.sub);
    return true;
  }
}
```

三个细节：

1. **必须判断 `@Public()`**，否则登录接口没有 `user`，会被这里直接 401；
2. `buildAuthUser` 内部会校验 `status !== 1`，**被禁用的人即使 token 还没过期也进不来**，这是纯 JWT 做不到的；
3. 覆盖后，`request.user` 的类型从 `AccessTokenPayload` 变成了 `AuthUser`，后面的守卫只读内存对象，不再查库。

代价：每个受保护请求约 5 次查询（用户 1 + 角色 1 + 权限 2 + 团队 2）。优化见 7.3.7。

#### 7.3.4 RolesGuard：岗位级粗粒度

`@Roles` 把角色码写进路由元数据：

```ts
export const ROLES_KEY = 'roles';
export const Roles = (...roles: RoleCodeValue[]) =>
  SetMetadata(ROLES_KEY, roles);
```

```ts
@Get('reviewer-ids')
@Roles(RoleCode.Admin, RoleCode.REVIEWER)
getReviewerIds() { ... }
```

守卫的核心只有一行：

```ts
const ok = requiredRoles.some((role) => user.roles.includes(role));
```

`some` 表示**满足其一即可**（`ROLE_ADMIN` 或 `ROLE_REVIEWER` 都行）。如果业务要求“必须同时具备”，要改成 `every`。这个选择直接决定装饰器的语义，写之前先想清楚，别到联调时才发现理解不一致。

#### 7.3.5 PermissionGuard：权限点级细粒度

```ts
@Delete(':id')
@RequirePermission('system:user')
deleteUser(@Param('id') id: string) { ... }
```

```ts
if (!required) return true;                            // 没标注 → 不拦
if (user.roles.includes(RoleCode.Admin)) return true;  // 超管兜底
const owned = new Set(user.permissions ?? []);
const ok = required.some((p) => owned.has(p));
if (!ok) throw new ForbiddenException('用户权限不足');
```

这里最容易误解的是 `some` 这一行：它比较的是**两个不同的集合**。

| 变量 | 含义 | 来源 |
|---|---|---|
| `required` | 这个**接口**要求的权限 | `@RequirePermission(...)` |
| `owned` | 这个**用户**拥有的权限 | 登录时算出的 `user.permissions` |

所以不是“用户没权限才拦”，而是“**接口要的权限，用户一个都没有**才拦”。用户有 10 个权限，但这 10 个都不是当前接口要的，照样 403。

角色与权限的分工：

- 角色适合“整块”控制（审核员能不能进审核台）；
- 权限点适合“单个操作”（能不能删用户）；
- 两者可以叠加，但**不要用两种方式定义同一件事**，否则改一处忘另一处，排查成本极高。

#### 7.3.6 守卫链上踩过的三个坑

**坑 1：`request.user` 的类型在三个文件里不一致**

```ts
// jwt-auth.guard.ts
type AuthedRequest = Request & { user?: AccessTokenPayload };  // { sub, username, type }
// roles.guard.ts / permission.guard.ts
getRequest<{ user?: AuthUser }>()                              // { userId, roles, permissions, ... }
```

TypeScript 不会报错，因为每个文件都只相信自己写的类型。但运行时只有一个 `request.user`，在 `UserLoaderGuard` 之前它里面根本没有 `roles`。

后果很隐蔽：代码能编译、能启动，一调用就发现**管理员也被 403**。这就是为什么 7.3.3 那一层不是可选项。

**坑 2：守卫忘了 `@Injectable()`**

```ts
// 错误
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
```

能编译，但启动 schema 初始化时会报：

```
Nest can't resolve dependencies of the RolesGuard (?).
Please make sure that the argument Reflector at index [0] is available
```

原因：Nest 靠装饰器生成的 `design:paramtypes` 元数据才知道构造函数要注入什么。没有 `@Injectable()` 就没有这份元数据。**Guard、Pipe、Interceptor 全都是这个规则。**

**坑 3：`@Public()` 要在每个守卫里判断**

`@Public()` 只是一个元数据标记，**不会自动生效**。每个守卫都得自己读一次 `IS_PUBLIC_KEY`，否则新加的守卫会把登录接口拦下来。这也是为什么四个守卫里前三层都有一段相同的 `isPublic` 判断——重复是必要的，因为它保护的是不同的执行阶段。

#### 7.3.7 每请求查库的代价与优化

`UserLoaderGuard` 让每个受保护请求多出约 5 次查询。学习和小流量阶段完全够用，QPS 上来后按这个顺序优化：

| 方案 | 做法 | 权限一致性 |
|---|---|---|
| 短 TTL 缓存 | `Redis: user:auth:{sub}`，TTL 30~60 秒 | 最多延迟 1 分钟 |
| 权限版本号 | 用户表加 `perm_version`；token 带版本，不一致才重建缓存 | 改权限即时生效 |
| 事件驱动失效 | 改角色/权限时主动删缓存 | 即时，但要多写一份失效逻辑 |

注意一个容易走偏的思路：**不能只把权限塞进 token 就完事**。那样改了权限要等 token 过期才生效，正好抵消双 token“短期凭证 + 可撤销”的设计初衷。缓存 + 版本号才是兼顾性能和一致性的做法。

### 7.4 数据权限（第三种维度）

角色权限回答“能不能做这个操作”，数据权限回答“能操作谁的数据”。文档表里的 `team_id`、`author_id`、`is_public` 就是数据权限的过滤依据：

```ts
where: {
  deleted: false,
  ...(isAdmin ? {} : { teamId: In(teamIds) }),
}
```

**过滤必须发生在 SQL 层**，不能查出来再在内存里删，否则日志、缓存、分页都会泄露。

### 7.5 注册与邮箱激活（已实现）

登录解决“老用户怎么进来”，注册解决“新用户怎么进来”。它比登录多两件事：**账号初始状态**和**邮箱归属确认**。

#### 7.5.1 前置：两条全局基础设施

注册链路能跑起来，前提是两个全局依赖已经在 `AppModule` 装好。它们都只注册一次，业务模块直接注入。

**① 邮件：`MailerModule.forRootAsync`**

```ts
// app.module.ts
MailerModule.forRootAsync({
  inject: [ConfigService],
  useFactory: (config: ConfigService) => ({
    transport: {
      host: config.get<string>('MAIL_HOST'),
      port: Number(config.get<string>('MAIL_PORT')),
      secure: config.get<string>('MAIL_SECURE') === 'true',
      auth: {
        user: config.get<string>('MAIL_USER'),
        pass: config.get<string>('MAIL_PASS'),
      },
    },
    defaults: { from: config.get<string>('MAIL_FROM') },
  }),
}),
```

这个模块底层是 **nodemailer**，`transport` 的字段和 `nodemailer.createTransport()` 完全一致，配置项忘了可以直接查 nodemailer 文档。

三个容易忘的点：

- **`forRootAsync` + `inject: [ConfigService]`**：配置在容器启动后解析，适合从 `.env` 读；`ConfigModule.forRoot({ isGlobal: true })` 必须排在它前面，否则注入不到；
- **`secure` 必须和端口配套**：465 是 SSL 直连（`secure: true`），587 是 STARTTLS（`secure: false`）；
- **它是全局模块**：`@nestjs-modules/mailer` 内部的 `MailerCoreModule` 标了 `@Global()`，所以 `EmailService` 在 `AuthModule` 里直接注入 `MailerService` 就行，不用 import `MailerModule`。

**② Redis：`RedisModule` 包一层 ioredis**

```ts
// redis.module.ts
@Global()
@Module({ providers: [RedisService], exports: [RedisService] })
export class RedisModule {}
```

`RedisService` 做了三件事：

```ts
this.client = new Redis({
  host: config.get('REDIS_HOST', 'localhost'),
  port: config.get('REDIS_PORT', 6379),
  password: password || undefined,   // 空串 → undefined，否则 ioredis 会当成“有密码”去认证
  db: config.get('REDIS_DB', 0),
});

async set(key: string, value: string, ttl?: number) {
  if (ttl) {
    await this.client.set(key, value, 'EX', ttl);  // EX 的单位是秒
    return;
  }
  await this.client.set(key, value);
}
```

两个坑：

- **端口**：docker-compose 把容器内 `6379` 映射到宿主机 `6380`，本机跑 Nest 必须写 `REDIS_PORT=6380`；
- **`EX` 的单位是秒**：`set(key, value, 300)` 就是 5 分钟，别按毫秒算。

#### 7.5.2 完整链路

```
POST /auth/register { username, password, email?, realName? }   @Public
  ├─ ValidationPipe 校验 RegisterDto（密码 ≥6 位、邮箱格式）
  └─ AuthService.register
       ├─ requireEmailVerification()   读 REQUIRE_EMAIL_VERIFICATION
       └─ UserService.register
            ├─ findByUsername → 已存在 409
            ├─ findByEmail    → 已存在 409
            ├─ nextSnowFlakeId()  生成雪花 ID
            ├─ status / emailVerified 按是否需要验证取 0 或 1
            ├─ bcrypt hash(password, 10) → save
            └─ assignRole(userId, RoleCode.USER)   默认给普通用户角色
       └─ 需要验证且填了邮箱？
            ├─ EmailActivationService.createToken(userId)
            └─ EmailService.sendActivationEmail(email, username, token)

GET /auth/verify-email?token=xxx   @Public
  ├─ EmailActivationService.consumeToken(token) → 取 userId 并删除令牌
  │    └─ 查不到 → 400 激活令牌无效或已过期
  └─ UserService.activateEmail(userId)
       ├─ emailVerified === 1 → “已激活，请直接登录”
       └─ emailVerified = 1; status = 1; save
```

#### 7.5.3 账号状态机

| 阶段 | `status` | `email_verified` | 能否登录 |
|---|---|---|---|
| 注册后（需验证） | 0 | 0 | 否，`validateCredentials` 直接 401 |
| 激活后 | 1 | 1 | 能 |
| 注册时没填邮箱 | 1 | 1 | 能，跳过验证 |

两个字段各管一件事：`status` 是“账号是否启用”，`email_verified` 是“邮箱是否本人”。激活时一起置 1，是因为“没验证邮箱的账号本来就不该启用”，两者在注册那一刻同生共死；分开存的意义是将来能表达“邮箱已验证但被管理员停用”。

#### 7.5.4 激活令牌为什么放 Redis

令牌只活 5 分钟、用一次就作废，这是典型的“临时凭证”场景：

```ts
// EmailActivationService.createToken
const token = randomBytes(32).toString('hex');   // 256 位随机，不可预测
await this.redisService.set(this.tokenKey(token), userId, ACTIVATION_TOKEN_TTL);  // token → userId
await this.redisService.set(this.userKey(userId), token, ACTIVATION_TOKEN_TTL);    // userId → token
```

存了**双向索引**，各有用处：

| Key | 方向 | 用途 |
|---|---|---|
| `email:activation:token:{token}` | token → userId | 用户点链接时换出要激活的账号 |
| `email:activation:user_id:{userId}` | userId → token | 重新发信时，先把旧令牌删掉 |

两个 key 是**同一份数据的两个方向**：创建时写两次，消费时读一次、删两次。TTL 相同，一起过期。

为什么不用 JWT：JWT 是“自包含 + 只能等过期”，做不了“用后即焚”，而激活链接天生要求**一次性**。这是 JWT 与 Redis 的经典分工——**长期身份用 JWT，短期一次性凭证用 Redis**。

`consumeToken` 的实现是“先 get 再 del”：

```ts
const userId = await this.redisService.get(this.tokenKey(token));
if (!userId) return null;
await this.redisService.del(this.tokenKey(token));
await this.redisService.del(this.userKey(userId));
return userId;
```

一次性做到了，但严格说 get + del **不是原子操作**，并发下理论上两个请求能同时读到 userId。生产环境应改用 Redis 6.2 的 `GETDEL`，或用 Lua 把两步合并。面试被问“你怎么保证令牌只能用一次”，诚实答案就是：现在是应用层保证，真正原子要靠 GETDEL。

#### 7.5.5 发信失败的处理

```ts
try {
  await this.emailService.sendActivationEmail(dto.email, dto.username, token);
} catch (error) {
  throw new BadRequestException('发送邮箱验证邮件失败', error);
}
```

现状：用户已经写库、角色已分配，只是邮件没发出去，接口返回 400。

这会留下一个**孤儿账号**——库里存在、邮箱被占用，用户却拿不到激活链接。生产环境通常二选一：

- **事务回滚**：注册失败就当没注册。公开注册场景更干净；
- **保留账号**：接口返回成功，前端引导“没收到？点此重发”，并加**发信限流**防止被当发信炸弹。内部系统体验更好。

#### 7.5.6 三个服务的职责边界

| 服务 | 依赖 | 职责 |
|---|---|---|
| `EmailActivationService` | `RedisService` | 只管令牌：生成、双向存储、一次性消费 |
| `EmailService` | `MailerService` + `ConfigService` | 只管发信：拼激活链接、渲染邮件 |
| `UserService` | 多个 Repository | 只管用户数据：查重、建号、分配角色、激活状态 |

一个容易犯的错是把“激活用户”也写进 `EmailService`。但 `auth.service` 调的是 `userService.activateEmail`——**改用户表的事必须回到 `UserService`**，否则同一个写操作会在两个地方各写一遍。

> **面试锚点**：一次请求四层守卫（验签 → 按 `sub` 查库 → 角色 → 权限点）；权限集合 = 角色并集 ∪ 直授 ∪ 管理员兜底；注册走“先禁用、后激活”的状态机，激活令牌放 Redis 而不是 JWT。

---

## 八、JWT 双 Token 设计（与 RBAC 结合）

### 8.1 为什么用双 Token

| | accessToken | refreshToken |
|---|---|---|
| 有效期 | 15~30 分钟 | 7~30 天 |
| 用途 | 访问业务接口 | 只用于换新 accessToken |
| 存储 | 前端内存/localStorage | HttpOnly Cookie 或安全存储 |
| 内容 | 用户 id、角色、权限、团队 id | 只放 `sub`、`jti`、过期时间 |
| 可撤销 | 不撤销（短命） | 服务端可撤销（Redis 白名单/黑名单） |

单 token 的两难：有效期短则频繁登录，有效期长则泄露后长期可用。双 token 把“长期凭证”和“短期凭证”分开，刷新接口还能做**轮换与重放检测**。

### 8.2 payload 里到底放什么

payload 是“身份卡片”，不是“用户对象”。分四类内容：

| 类别 | 字段 | 说明 |
|---|---|---|
| 标准声明 | `sub`、`iat`、`exp`、`iss`、`aud`、`jti` | `@nestjs/jwt` 自动填 `iat/exp` |
| 身份信息 | `username`、`realName` | 只放展示需要、且不敏感、不常变的 |
| 授权信息 | `roles`、`perms`、`teamIds` | 放进去 = 鉴权零查库；代价是变更延迟 |
| 令牌元信息 | `type`、`permVersion` | 区分 access/refresh；控制权限即时生效 |

本项目当前实现只放最小集合：

```ts
interface TokenPayload {
  sub: string;                    // 用户 id（BIGINT 转字符串）
  username: string;
  type: 'access' | 'refresh';
}
```

accessToken：

```json
{
  "sub": "1000000000000000001",
  "username": "admin",
  "type": "access",
  "iat": 1763600000,
  "exp": 1763600900
}
```

refreshToken 只多一个语义（`type: 'refresh'`），**不放任何权限**——刷新时会重新查库，保证拿到最新权限。

#### “payload 只有 sub，业务怎么执行？”

这是最容易晕的点。答案是：**token 只负责证明“你是谁”，业务数据永远去数据库查。**

```
请求 → Guard 验签 → req.user = { sub, username, type }
     → 业务代码用 req.user.sub 去查数据
        DocumentService.list(req.user.sub, teamIds)
```

两种取值方式，按 payload 内容决定：

| payload | 请求进入后拿到什么 | 需要额外查询吗 |
|---|---|---|
| 只有 `sub` | `{ userId }` | 需要角色/权限时查库或 Redis 缓存 |
| 带 `roles/perms/teamIds` | 完整身份上下文 | 不需要 |

主流折中方案：payload 放 `sub + roles`，权限点放 Redis（`user:perms:{id}`，TTL 5 分钟），兼顾体积与即时性。

#### 绝对不能放的

密码、密码 hash、身份证/手机号、几百条权限点、频繁变化的数据——因为 payload 只是 Base64，**谁都能解开看**，签名只保证“没被篡改”。

### 8.3 签发实现

```ts
// AuthService
async login(dto: LoginDto): Promise<LoginResult> {
  const user = await this.userService.validateCredentials(dto.username, dto.password);
  await this.userService.touchLastLogin(user.userId);

  return {
    accessToken: this.signAccessToken(user),   // 15m
    refreshToken: this.signRefreshToken(user), // 7d
    tokenType: 'Bearer',
    userInfo: user,                            // 前端渲染菜单/按钮用
    expiresIn: this.accessExpiresSeconds(),    // 秒，供前端设置刷新定时器
  };
}
```

有效期从 `.env` 读（`JWT_ACCESS_EXPIRES=15m`、`JWT_REFRESH_EXPIRES=7d`），并额外提供一个“把 `15m` 转成 900 秒”的解析方法——因为前端需要的是秒数，而 JWT 接受的是带单位字符串。

### 8.4 刷新流程（已实现）

```ts
async refresh(dto: RefreshTokenDto): Promise<LoginResult> {
  let payload: TokenPayload;
  try {
    payload = this.jwtService.verify<TokenPayload>(dto.refreshToken);
  } catch {
    throw new UnauthorizedException('refresh token 无效或已过期');
  }
  // 重新查库：状态、角色、权限、团队都取最新的
  const user = await this.userService.buildAuthUser(payload.sub);
  return this.buildLoginResult(user);
}
```

三个必须做的动作：

1. **重新查库算权限**，不能直接复用旧 payload；
2. **校验用户状态**（`status !== 1` 直接拒绝），离职/禁用的人不能靠 refresh 续命；
3. **轮换**（生产建议）：旧 refreshToken 作废；同一个 token 用两次视为泄露，吊销全部会话。

### 8.5 登出

accessToken 无状态、无法即时删除，所以登出要做两件事：

1. `refreshToken` 从 Redis 白名单删除，保证不能再换新 token；
2. accessToken 等它自然过期（≤15 分钟）；安全要求高的系统把 `jti` 放入 Redis 黑名单（TTL = 剩余有效期）。

### 8.6 三个常被混淆的概念

| 概念 | 作用对象 | 是否保密 | 类比 |
|---|---|---|---|
| 密码盐（bcrypt salt） | 密码哈希 | 不保密，存在 hash 串里 | 每人不同的调料 |
| JWT `secret` | token 签名 | **绝密**，泄露即可伪造身份 | 只有服务器有的公章 |
| 密码本身 | 登录那一次校验 | 绝密，禁止入日志/token | 入场券 |

bcrypt 的哈希串 `$2a$10$<22字符盐><31字符摘要>` 自带盐：验证时从串里取出盐，用同样的盐和轮数重算，再比较摘要。所以**盐是“随哈希存下来的随机串”，不是每次重新生成**。

### 8.7 Cookie-Session 与单 Token 的对比

| 维度 | Cookie-Session | 单 JWT Token |
|---|---|---|
| 服务端存储 | 必须存 session | 不存 |
| 传递 | 浏览器自动带 Cookie | 前端手动加 `Authorization` |
| 撤销 | 删 session 立即生效 | 只能等过期 |
| 跨域/多端 | 受同源限制，移动端差 | 天然适配 |
| 主要风险 | CSRF | XSS（token 被 JS 读到） |

结论：**双 Token 是唯一同时拿到“免查库 + 可撤销”的方案**——短命的 accessToken 负责性能，可撤销的 refreshToken 负责安全。生产环境推荐 refreshToken 放 `HttpOnly + Secure + SameSite` Cookie，accessToken 放前端内存。

#### 顺带：Cookie 到底怎么“删除”

做 cookie-session 演示时最容易卡住的一点：**HTTP 协议里没有“删除 Cookie”这条指令**。

服务端的 session 存在普通对象里，可以直接删：

```js
delete sessionStore[sid];   // 真删除
```

但浏览器里的 Cookie 只能靠“覆盖”：

```js
res.writeHead(302, {
  Location: '/login',
  'Set-Cookie': 'sid=; HttpOnly; Max-Age=0; Path=/',
});
```

浏览器收到一条 `name`、`Path`、`Domain` 都相同的 `Set-Cookie`，且 `Max-Age=0`，才会把它从存储里移除。三者缺一个，浏览器就当成“另一个 Cookie”，旧的根本删不掉。

所以登出必须两件事一起做：服务端 `delete` 让钥匙作废，浏览器 `Max-Age=0` 让它别再随身携带。只做前者是“假登出”（旧 sid 被别人复制后仍可使用），只做后者是“钥匙扔了但锁还开着”。这也正是无状态 JWT 难以“立即登出”的根源——服务端没有那个可以 `delete` 的对象。

### 8.8 一次性凭证 vs 长期凭证：JWT 与 Redis 的分工

注册激活把两种“令牌”的分工讲清楚了：

| | JWT（accessToken） | Redis 一次性令牌（激活） |
|---|---|---|
| 生命周期 | 15 分钟 | 5 分钟 |
| 能否撤销 | 不能，只能等过期 | 能，`del` 一下就没了 |
| 是否一次性 | 否，可反复用 | 是，消费即删 |
| 校验方式 | 验签（无状态） | 查 key（有状态） |
| 存在哪 | 前端拿着 | 服务端 Redis |
| 适合场景 | “我是谁”的长期身份 | “这件事是你刚做的”的短期确认 |

一句话：**JWT 回答“你是谁”，一次性令牌回答“这件事是不是你刚做的”**。前者不需要服务端存储，后者必须服务端说了算。

同理，refreshToken 想做登出、踢人，也得落 Redis 存 `jti` 白名单——因为“能主动撤销”这件事天然需要服务端有状态。

> **面试锚点**：双 token 把“身份”和“续期”分开（15 分钟 + 7 天）；payload 只放身份不放权限，权限每次查库或查缓存；长期凭证用 JWT，短期一次性凭证（激活令牌、refreshToken 白名单）用 Redis。

---

## 九、一整套流程演示

### 9.1 注册与邮箱激活

```bash
curl -X POST http://localhost:3000/auth/register \
  -H "Content-Type: application/json" \
  -d '{"username":"zhangsan","password":"123456","email":"zs@example.com"}'
```

```json
{ "userId": "1000000000000000002", "message": "注册成功", "emailVerificationRequired": true }
```

此刻数据库里是 `status = 0`、`email_verified = 0`，直接登录会被拦：

```bash
curl -i -X POST http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"zhangsan","password":"123456"}'
# → 401 用户邮箱未验证
```

点开邮件里的链接（有效期 5 分钟）：

```
http://localhost:3000/auth/verify-email?token=6f1c...（64 位十六进制）
```

```json
{ "message": "邮箱账户激活成功，请登录" }
```

四种结果：

| 情况 | 返回 |
|---|---|
| 令牌正常 | `邮箱账户激活成功，请登录` |
| 令牌已用过 | `激活令牌无效或已过期`（Redis 里已被删） |
| 超过 5 分钟 | 同上（TTL 到期自动清除） |
| 账号本来就激活了 | `邮箱账户已激活，请直接登录` |

之后 `status` 与 `email_verified` 都是 1，可以正常登录。

### 9.2 登录

```bash
curl -X POST http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"123456"}'
```

```json
{
  "accessToken": "eyJhbGciOi...",
  "refreshToken": "eyJhbGciOi...",
  "tokenType": "Bearer",
  "expiresIn": 900,
  "userInfo": {
    "userId": "1000000000000000001",
    "username": "admin",
    "realName": "系统管理员",
    "roles": ["ROLE_ADMIN", "ROLE_REVIEWER"],
    "permissions": ["document:list", "document:review", "system:user"],
    "teamIds": ["8000000000000000001", "8000000000000000002"]
  }
}
```

`userInfo` 是给前端渲染菜单/按钮用的；后端鉴权只依赖 token，不依赖这个字段。

### 9.3 携带 token 访问

```bash
curl http://localhost:3000/auth/me \
  -H "Authorization: Bearer eyJhbGciOi..."
```

`/auth/me` 会走完整守卫链：`JwtAuthGuard` 验签 → `UserLoaderGuard` 按 `sub` 查库 → Controller 返回完整用户：

```json
{
  "userId": "1000000000000000001",
  "username": "admin",
  "realName": "系统管理员",
  "roles": ["ROLE_ADMIN", "ROLE_REVIEWER"],
  "permissions": ["document:list", "document:review", "system:user"],
  "teamIds": ["8000000000000000001", "8000000000000000002"]
}
```

注意它返回的**不是 token 里的 payload**。早期版本这里直接回显 `{ sub, username, type }`，那样只能看到登录那一刻的旧数据；现在每次请求都重新查库，用户被禁用、角色被调整都会立刻反映出来。

不带 token 或 token 过期：

```json
{ "statusCode": 401, "message": "未登录" }
```

### 9.4 角色与权限守卫

装饰器写法见 7.3.4 / 7.3.5，这里只列实测结果：

```bash
# ① 不带 token → 401（JwtAuthGuard 直接拦下，到不了角色校验）
curl -i http://localhost:3000/auth/reviewer-ids

# ② 普通用户 → 403（认证通过，但角色不匹配）
curl -i http://localhost:3000/auth/reviewer-ids \
  -H "Authorization: Bearer <user_token>"

# ③ 管理员 → 200
curl -i http://localhost:3000/auth/reviewer-ids \
  -H "Authorization: Bearer <admin_token>"
```

状态码本身就是排查线索：

| 状态 | 含义 | 卡在哪一层 |
|---|---|---|
| 401 | 未登录 / token 无效 / 已过期 | JwtAuthGuard |
| 403 | 已登录，但角色或权限不够 | RolesGuard / PermissionGuard |
| 200 | 四层全过 | Controller |

**401 和 403 不能混用**：401 是“我不知道你是谁”，403 是“我知道你是谁，但你不能干这个”。前端拦截器正是靠这个区分——401 去刷新 token，403 直接提示无权限。

### 9.5 刷新

```bash
curl -X POST http://localhost:3000/auth/refresh \
  -H "Content-Type: application/json" \
  -d '{"refreshToken":"eyJhbGciOi..."}'
```

刷新会**重新查库**计算角色/权限/团队，所以返回的 `userInfo` 是最新的；用户被禁用时此接口直接 401。

### 9.6 权限变更后的效果

- 管理员在后台给“审核员”角色新增 `document:export` → 写 `kh_role_permission` 一行；
- 该角色下所有用户在下一次刷新 token 后获得新权限；
- 如果要求“立即生效”，把 `permVersion` 放进 token 并在 Guard 比对（多一次 Redis 读）。

### 9.7 前端如何使用

1. 登录成功后存 token（access 放内存，refresh 放安全存储）；
2. axios 拦截器统一加 `Authorization`；
3. 401 → 调 refresh → 成功后重放原请求；refresh 也失败 → 跳登录；
4. 用返回的 `permissions` 渲染菜单与按钮（前端只做体验，后端仍要校验）。

---

## 十、面试高频追问

**Q1：RBAC 和 ABAC 的区别？**
RBAC 按“角色”授权，适合岗位稳定的企业系统；ABAC 按“属性”（部门、文档密级、时间、IP）动态计算，更细但更难维护。企业知识库常用 **RBAC 为主 + 数据属性过滤为辅**（本项目的 `team_id`、`is_public` 就属于数据权限）。

**Q2：权限为什么放 JWT 里，不怕过期？**
放进去是为了零查库、低延迟；过期问题靠短有效期 + refresh 刷新 + 权限版本号解决。权限敏感的系统可以不放 payload，每次查 Redis 缓存（`user:perms:{id}`，TTL 5 分钟）。

**Q3：前端隐藏了按钮，后端还要校验吗？**
必须。前端只防误操作，攻击者可以直接 curl。所以 `permission_type = 3`（接口）才是安全边界。

**Q4：树形权限怎么存、怎么查最快？**
邻接表 `parent_id` 存储、全量加载内存建树（权限量小）。深层级大表用闭包表或递归 CTE。

**Q5：软删除下用户名唯一怎么做？**
PostgreSQL 部分唯一索引：`UNIQUE (username) WHERE deleted = false`。

**Q6：雪花 ID 前端精度问题怎么解？**
后端 `bigint` → `string`（TypeORM transformer 或全局序列化配置），前端一律按字符串处理，不要 `Number()`。

**Q7：多角色权限冲突怎么办？**
默认**并集**（union）；不要做“拒绝优先”，否则排查成本极高。需要“收回某权限”时，用显式的禁用状态或专门的黑名单机制，而不是靠缺省。

**Q8：关联表为什么不用复合主键？**
可以，但独立 `id` 更利于审计、日志引用、单条删除；复合唯一索引负责防重，两者并不冲突。

**Q9：为什么全局守卫要拆成四个，不能一个类写完？**
可以写成一个，但会变成上帝类：验签、查库、角色、权限四件事耦合在一起，改任何一处都得动它。拆开后每层可单独测试、单独替换，加新维度（租户、IP、限流）只是再插一个守卫。代价是注册顺序必须维护好：认证 → 加载用户 → 角色 → 权限，顺序错了要么拿不到 `user`，要么权限校验形同虚设。

**Q10：`request.user` 里到底该放什么？**
要分清“身份”和“档案”。JWT 验签只能给你身份（`sub`），完整的角色/权限必须查库或查缓存。常见做法是：认证守卫挂 `sub`，紧跟一个加载守卫把它替换成完整用户对象，后续守卫和 Controller 读同一份。**最容易踩的坑是几个守卫各自声明不同的 `request.user` 类型**——TS 不报错，运行时全是 `undefined`。

**Q11：RolesGuard 和 PermissionGuard 有必要同时存在吗？**
看系统规模。小系统只有角色就够；一旦出现“角色相同但个别操作要单独授权”，就需要权限点。两者叠加时，角色管“进不进得去”，权限点管“进去后能不能做具体动作”。关键是**不要用两种方式定义同一件事**，否则改一处忘另一处，最后没人说得清某个按钮为什么是灰的。

**Q12：为什么守卫忘了 `@Injectable()` 编译能过、启动才报错？**
Nest 靠装饰器生成的 `design:paramtypes` 元数据判断构造函数要注入什么。没有 `@Injectable()` 就没有这份元数据，依赖解析发生在启动阶段，所以 TS 和编译都不报错，直到容器初始化才抛 `Nest can't resolve dependencies`。Guard、Pipe、Interceptor 都是同一规则。

**Q13：注册后为什么要把 `status` 和 `email_verified` 都设成 0？**
两个字段管两件事：`status` 表示账号是否启用，`email_verified` 表示邮箱是否本人。注册时都没验证，自然都不能给 1；激活时一起置 1，因为“没验证邮箱的账号本来就不该启用”。分开存的意义是将来能表达“邮箱已验证但被管理员停用”这种组合。

**Q14：激活令牌为什么不用 JWT？**
JWT 的特点是自包含、验签即可、无法主动撤销、只能等过期；而激活链接要求**一次性**——点过就作废，防止链接被转发后二次使用。Redis 能 `del`，天然支持“用后即焚”。所以分工是：长期身份用 JWT，短期一次性凭证用 Redis。

**Q15：注册成功但邮件发失败，你怎么处理？**
现状是抛 400，但用户已落库、角色已分配，会留下“占着邮箱却拿不到激活链接”的孤儿账号。两种改法：事务回滚（公开注册更干净），或保留账号 + 返回成功 + 提供“重新发送”入口 + 发信限流（内部系统体验更好）。选哪种取决于业务怎么定义“注册成功”。

**Q16：你怎么保证激活令牌只能用一次？**
现在靠应用层的“先 get 再 del”，能用但**不是原子**的，并发下理论上两个请求会同时读到 userId。真正可靠的做法是 Redis 6.2 的 `GETDEL`，或用 Lua 脚本把“读 + 删”合并成一次原子操作。这个追问考察的是你有没有意识到“删除”和“读取”之间存在竞态窗口。

---

## 十一、当前进度与下一步

已完成：

- 8 张表建表 + 种子数据（`init.sql`）；
- 6 个 RBAC 实体 + 2 个团队实体，统一 `bigintTransformer`；
- `UserModule` / `TeamModule` / `AuthModule` / `RedisModule` 拆分与依赖注入；
- 登录校验链路：状态、邮箱、bcrypt、角色编码、权限编码、可访问团队；
- 权限计算：角色并集 ∪ 直授 ∪ 管理员兜底；
- JWT 双 token 签发与刷新，有效期从 `.env` 读取并换算秒数；
- 四层全局守卫：`JwtAuthGuard` → `UserLoaderGuard` → `RolesGuard` → `PermissionGuard`；
- 四个自定义装饰器：`@Public()` / `@Roles()` / `@RequirePermission()` / `@CurrentUser()`；
- 接口级鉴权已落地：`/auth/reviewer-ids`（角色）与 `DELETE /user/:id`（权限点）；
- 注册 + 邮箱激活：查重、雪花 ID、默认角色、Redis 双向令牌、SMTP 发信、一次性消费；
- 雪花 ID 生成器（`workerId` 与时间偏移可配置）；
- cookie-session 演示：原生 Node 实现登录、鉴权、登出，用于对比有状态会话。

下一步：

1. **refreshToken 落 Redis**：存 `jti` 白名单，实现登出、踢人、轮换与重放检测；
2. **`permVersion` + 权限缓存**：把 `UserLoaderGuard` 的多次查询压到 0~1 次；
3. **激活令牌改 `GETDEL`**：把“读 + 删”换成原子操作，堵住并发窗口；
4. **发信失败的事务处理**：回滚或保留账号 + 重发入口 + 发信限流；
5. **登录限流**：失败次数限制 / 验证码，防在线爆破；
6. **前端 axios 拦截器**：401 自动刷新并重放请求；
7. **接口文档**：Swagger 标注鉴权方式；
8. **数据权限落地**：文档查询按 `teamIds` 在 SQL 层过滤。

---

## 十二、小结

RBAC 不难在“表怎么建”，难在四个地方：

1. **边界**：菜单/按钮只是体验，接口校验才是安全；查询过滤必须在 SQL 层。
2. **稳定契约**：`role_code`、`permission_code` 一经确定就不能改，展示名随便改。
3. **例外管理**：用户直授权限是补丁，必须可控、可审计、最好带过期时间。
4. **凭证分层**：长期身份用 JWT（无状态、验签即可），短期一次性凭证用 Redis（可撤销、用后即焚）。激活令牌、refreshToken 白名单都属于后者。

把这四件事想清楚，表结构和守卫链自然就出来了；再配上 DTO 校验、ORM 映射、JWT 短期凭证，才是一套能上线、也能在面试里讲明白的权限体系。
