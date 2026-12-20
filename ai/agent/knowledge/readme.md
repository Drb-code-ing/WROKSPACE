# 企业知识库全栈项目

## 目的
- 完整的将全栈Agent 项目 流程和工程理一遍

## 需求
一家本土千人规模的大型装修集团公司，其中300人是销售。
企业资料分散在不同的系统中(erp系统、网站、各部门电脑、纸质文档)，公司内部没有统一的知识库，沟通、培训成本高，一个销售新人需要培训2周才能了解公司业务，服务顾客...
1. AI 提效
   员工在权限范围内，检索资料，完成工作
2. 数据资产
   打造企业知识库、企业AI 大脑

## 原型设计
后台管理系统
前端 react + ts
后端 nestjs
AI Agent 全栈项目

- 图1
  企业智能知识库登录页
  - 路由守卫
  <guard>
    <guanli />
  </guard>
  - 页面布局
  layout 组件
  ui 组件库
  antd 企业级 后台管理系统打造
  - nestjs login api token

### 项目初始化
- react + ts 前端
  组件思维 70% 来自组件库  30% 自定义组件
  shadcn/ui 组件库
  后台管理系统  antd
  Ant Design 是一套开箱即用、规范统一的企业级组件库
  它大幅降低后台管理系统的开发成本、统一UI交互，让开发者聚焦业务而非基础界面
  pnpm i antd
- 全局样式配置 国际化
- 路由配置
  - 路由懒加载
  用户系统，要做，每天很多新用户，用户体验非常重要
  后台管理系统，自己人用，自己人每天用，前端缓存解决了，没那么必要
- 路由守卫
  - Guard 组件
  - hook useAuth
  - 配置路由
- 自定义组件 BrandLogo
  SVG 图标 数学图形绘制，不会失真

### nestjs 后端
- docker-compose.yml
Docker Compose 通过 yaml 文件定义多容器服务，一键编排、启停整套应用。
 1. psql + vector
 关系型数据存储(用户、文档元数据、权限等) 和向量存储(embedding)
 psql 容器启动 + 初始化
 psql 官方镜像约定 容器首次启动时(数据目录为空)，会自动执行挂载到 /docker-entrypoint-initdb.d 目录下的所有 .sql/.sh 文件 映射到项目目录 init-scripts/postgresql/init.sql 文件
 init.sql 做了三件事
 - 建表
 - 预制种子数据 seeds
 2. mongodb
 psql 关系型数据库
 mongodb 非关系型数据库 NoSQL
 擅长存储非结构化数据(长文档、图片、视频等)
 psql 关联高频查询，如果原文档(kb/mb 比较大) 也放，性能不好
 文档原数据放psql，内容放mongodb 通过id 关联查询文章详情
 init.js 建了文件表

## 表关系
### RBAC 权限管理(Role-Based Access Control，基于角色的访问控制)
- kh-user 用户表
- kh-role 角色表
- kh-role_user 角色权限关联表
  多对多关系
  一个用户可以有多个角色，一个角色也可以有多个用户
- kh_permission 权限表 和用户表解耦
  parent_id 树状结构 用于多级权限展示，sort 排序
  permission_type 不同类型的权限
  1. 菜单权限
     menu_url  null
  2. 接口权限
     api_url  null
  3. 操作权限
- kh_role_permission 角色权限关联表
- kh_user_permission 用户权限关联表 单独给某用户配置权限

## dto 效验
data transfer object 数据传输对象
路由 -> 控制器 之前，会根据dto 效验用户输入
class-validator 提供类型效验的装饰器

## 双token 机制
- 单token 机制 JWT
用户，提交登录表单  username + password
后端验证成功user 对象 -> jwt 颁发一个token(加盐) -> bearer + token -> 前端存储
前端每次请求，都会在请求头中添加 bearer + token
后端验证token 有效，verify token 解析出用户对象

- cookie + session 传统的登录机制
cookie 请求头 每次请求时候会自动带上sessionId
sessionId -> session 存储在后端内存中
后端根据sessionId 查找session 对象，解析出用户对象

为什么有cookie 还要用jwt？
- **客户端适配**：Cookie 受浏览器同源限制；JWT 放请求头，适配 APP、小程序、前后端分离跨域场景
- **状态**：Cookie-Session 是有状态的，服务端要存会话；JWT 无状态，服务端不维护会话，分布式部署简单
- **信息携带**：Session 只传id，每次需要查缓存；JWT payload 可直接带上用户、角色信息，减少查询次数

## ORM
Entity(实体类) 是ORM 中**映射数据库表的类，类的实例对应数据库表的一条记录**
- @nestjs/config
- @nestjs/typeorm
  useFactory 从环境变量中读取数据库配置
  注册实体类 entities: [UserEntity]

- auth 模块 鉴权模块
  独立模块，处理jwt 登录，以后换、加任何的鉴权机制
- user 模块 拥护模块
  - CRUD user.entity.ts
  - 注册

## ORM 流程
- Enntity 实体类  数据库表在代码里的镜像
  typeorm 提供了装饰器定义实体的字段和约束
- DTO(数据传输对象)
  出入接口的表单效验器，指定前端能传什么、后端返回什么，挡掉脏数据。
  class-validator + class-transformer
  ValidationPipe 全局配置 报错
- Repository 仓库
  跟数据库对话的“专属服务员”，封装增删改查，不用手写SQL
  - 在Module 里TypeOrmModule.forFeature([UserEntity]) 注册实体类，提供Repository 实例
  - 在Service 里通过@InjectRepository 注入Repository 实例
  - Service 调用 repository 方法(find, findOne, save, update, delete...)

- nestjs 提供了丰富的错误处理机制
  - 状态码
  - 错误信息

## 角色
1. role entity
role-code 角色编码 和 role-name 解耦
role-name 可以改变 role-code 不能改变
status 角色状态 1 正常 0 禁用

## 模块划分的准则
- 每个模块负责一个功能
  entity
- 如果业务复杂，我们可以划分多个模块
  auth 鉴权，token 从user 模块剥离出来
  permission 有路由守卫，从user 模块剥离出来
- 依赖注入 模块间相互调用

## 基于角色的权限管理
- user
- role
- permission
- role_permission
- user_permission
基于角色做权限管理，把权限和用户解耦，用户只绑定角色，角色绑定权限，方便批量管控权限
- id & parent_id 树状结构 用于多级权限展示，sort 排序
- 既可以基于角色分配权限，也可以基于用户分配权限（慎用）

## team 模块
- team.entity.ts
- team-member.entity.ts
把公司的组织架构搭建起来了。

## JWT
- 简单流程
登录验证用户名、密码 成功 -> 得到user 对象 -> 准备一个payload(userId, username, ....) -> 加盐，由jwt 生成 token -> 颁发给用户 -> 前端存储localStorage
之后请求 -> header Authorization 带上 Bearer + token -> 后端验证verify token 解析出用户对象

不太安全
令牌，不是cookie(请求头 httpOnly | secure 自动带上) / session
sessionId 去 session 存储里获取用户信息
分布式，session 不太适合？或者麻烦
登录用户越多，内存中用于存储session 对象的空间越多，会占用大量的内存空间
jwt 颁发的token 有优势，可以在客户端存储，服务端不用维护会话，分布式部署更简单
token -> verify -> 得到payload对象(此过程只需要解密，不需要安排会话空间)

单accessToken 不太安全
假如被中间人攻击得到token
1. 让它失效
2. accessToken 有效期设短一点 15 分钟  频繁重新登录

单token 想让它失效只能等过期，没办法主动注销，一旦泄密能一直用。
为了安全，只能把有效期设很短，用户就得频繁登录，体验很差。

### 双token 机制
双token 本质是把"身份" 和 "续期" 分开，AccessToken(身份，有效期短一些，15分钟) 和 RefreshToken(续期，有效期长一些，7天)
这样既能秒级注销权限，又不用每次请求都查库，兼顾了安全和性能

用户登录 -> 服务器效验账号密码 -> 签发accessToken(15min) 和 refreshToken(7天) -> 前端localStorage 保存accessToken，httpOnly 保存refreshToken -> 每次请求业务接口，header 带上 accessToken -> 服务器端验证 accessToken 有效，解析出用户对象，执行业务

accessToken 过期 -> 401 -> 前端拦截，带上refreshToken 调用刷新接口 -> 服务器端验证 refreshToken 有效，重新签发 accessToken -> 重试请求

refreshToken 过期 -> 重新登录

前端可以拿到新的Token，重试原请求，用户无感知属性

- accessToken 怎么失效？
- 访问需要登录的接口，acessToken verify ?

### 守卫
如果接口需要权限，没有accessToken 或者过期，直接拒绝访问，到不了控制器
用户 -> AuthGuard(中间件) authorization -> verify user -> /play

## 权限守卫
- 是否登录
  - /auth/login ... 不需要鉴权
  - /auth/me ... 需要鉴权
### 步骤
1. auth module 配置全局守卫 JwtAuthGuard
2. passport 策略
3. canActivate 方法 true/false 是否放行
4. 新增策略文件 jwt.strategy.ts


- 是否有权限
  /user/:id delete 需要检查permission

- decorators 自定义装饰器
  - public 免登录守卫，metadata 标记为public
  - current-user 基于 createParamDecorator
    context.switchToHttp().getRequest<{ user: AuthUser }>().user

## permission 守卫
- 鉴权升级

## 注册功能
1. redis 结合 ？
phone, email 验证 ？
string  emaildrb2007@163.com:code  key: code
2. dto
3. service

## Agent 相关
### 文件模块
### 文件上传 存储模块
- 腾讯云对象存储 & minio
  基于s3 协议的，亚马逊aws 云对象存储
  S3 = Simple Storage Service
- RustFS 用rust 开发的开源分布式对象存储，兼容s3 接口，minio的替代品
  适合存放文件、图片这类非结构化数据

## curl shell 命令

## pdf 格式化
比如你上传一份财报：问“2025年净利润多少？”
里面有一个表格：

项目     2024年     2025年
营业收入  1000万元   1200万元
净利润    200万元   300万元

如果用普通PDF 提取工具，可能读出来是：
营业收入 1000万元   1200万元
净利润    200万元   300万元

问题来了，数字都在，但每项属于哪一年？哪一项？已经看不清了。
拿去分块、向量化，就可能搜错内容，甚至答反。
复杂排版里，可能遇到左右两栏顺序错乱，表格打散的问题。

把上面的表格格式化如：
净利润  2024 年 100万元  2025 年 200万元
营业收入  2024 年 1000万元  2025 年 1200万元

不用重新发明轮子，去调研（AI）

## MinerU 工具

上海人工智能实验室OpenDataLab 开源的**高精度**文档解析工具，可将 PDF, word, ppt, 图片和网页转为结构化markdown 或json 格式
能识别版面和阅读顺序，处理多栏排版、提取表格、图片和公式，并支持扫描件OCR。
适合知识库、RAG、文档数据处理和AI Agent 应用。

用户资料 -> RustFS(源文件) -> 消息队列rabbitmq -> MinerU 解析(结构化数据) -> mongodb(data 文本) -> 切片 -> pg(meta) -> embedding + es + neo4j -> 检索(待审核)

## mongodb 
NOSQL 数据库，适合存储非结构化数据，文档、图片、视频等
mongoose 数据库驱动，以ODM 方式（类似ORM）高效操作数据库
typeorm 不管他，mongoose 来处理

mysql   mongodb
table   collection
row     document
column  field

## 文档解析
- rag 之前，交由mineru 解析文档
- 解析流程三步
  1. 申请上传地址和batchId
  /api/v4/file-urls/batch
  2. 上传文件到mineru 服务器上传地址
  3. 轮询解析状态
  /api/v4/extract-results/batch/:batchId
- 得到zipUrl
  待解压缩的zip 文件夹
  full.md
  images/*
- images/* 所有图片上传到 RustFS
- 改写full.md 中图片路径，为RustFS 中的url（绝对路径）

## RabbitMQ 消息队列
异步处理的标配方案

RAG 流程中，pdf\doc\ppt 等各类文档上传后会解析为markdown 格式。
消息生产者 -> 往MQ 发一条消息
分片 -> mulvus
es 全文检索
neo4j 图数据库
没有必要同步做，异步来做，消息队列 MQ 消费者
Connection 客户端与RabbitMQ 访问之间的TCP 物理连接
Connection 内部划分多条逻辑通道，就是Channel

生产者和消费者都是绑定到具体的channel 来收发消息

Queue 队列，是真正存放消息的容器，消息最终存在队列中等待消费者处理。
整套承载消息接收、路由、转发的RabbitMQ 服务实例，统称为Broker。

Exchange 交换机。把消息放到不同的队列里用的。

Queue 放的就是消息