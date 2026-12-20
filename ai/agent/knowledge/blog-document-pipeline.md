# 企业知识库文档处理链路：上传、MinerU 解析与双库落库

> 项目：Knowledge Hub（NestJS 11 + TypeORM + PostgreSQL + MongoDB + RustFS + MinerU）
> 范围：文件上传、格式分流、MinerU 异步解析、zip 解包与图片外链化、S3 对象存储、PG / MongoDB 双写
> 状态：上传 → 解析 → 原件存储 → 正文存储 → 元数据存储的主链路已打通；审核接口、RAG 索引、RabbitMQ 异步化为下一步。

## 怎么用这篇笔记

按数据流走，六条主线：

| 顺序 | 主线 | 对应章节 | 面试怎么讲 |
|---|---|---|---|
| 1 | 存储分工 | 二、三 | “为什么一份文档要拆成 PG、Mongo、RustFS 三份数据” |
| 2 | 上传入口 | 四、五 | “Multer 怎么工作、200MB 限制在哪、文件名乱码怎么修” |
| 3 | 格式分流 | 六 | “为什么 PDF 和 Markdown 走不同解析器” |
| 4 | 外部解析 | 七 | “MinerU 三段式 API、预签名直传、轮询与超时” |
| 5 | 结果加工 | 八 | “zip 里怎么找 full.md、图片怎么外链化” |
| 6 | 落库 | 九、十、十一 | “S3 key 怎么设计、跨库没有事务怎么办、状态机怎么流转” |

复习方法：先看每章末尾的 **面试锚点**，能复述就跳过；卡住再回正文。第十三章是追问清单，留到最后自测。

---

## 一、这个模块解决什么问题

用户上传一个 PDF，系统要把它变成“可检索、可展示、可追溯”的知识资产。中间有三类产物：

```
原始文件（PDF/DOCX/图片）
  → 解析出的正文（Markdown）
    → 分块后的检索片段（下一步：向量 + 全文索引）
```

三类产物的读写特征完全不同：

| 产物 | 特征 | 适合存哪 |
|---|---|---|
| 原始文件 | 二进制、大、按 key 取、需要 CDN 直出 | 对象存储（RustFS） |
| 解析正文 | 文本长、整篇读写、结构可能嵌套 | 文档数据库（MongoDB） |
| 元数据 | 结构化、强过滤、要和权限/审核联动 | 关系库（PostgreSQL） |

这就是为什么一份文档要拆成三份存——**不是技术堆砌，而是三种访问模式各用各的存储**。

---

## 二、整体链路

```
POST /document/upload/parse  (multipart/form-data)
  │
  ├─ 全局守卫链         JWT → 加载用户 → 角色 → 权限（document:create）
  ├─ FileInterceptor    收文件到内存，200MB 上限
  ├─ ValidationPipe     校验 UploadParseDto（分类、团队、是否公开）
  │
  └─ DocumentService.uploadAndParse
       ├─ 文件名解码     latin1 → utf8
       ├─ 扩展名校验     isSupported()
       ├─ FileParserService.parse
       │    ├─ PDF/Office/图片 → MineruParser
       │    │    ├─ 申请上传链接（batch）
       │    │    ├─ PUT 直传原文件
       │    │    ├─ 轮询解析状态（3s / 最长 10min）
       │    │    ├─ 下载结果 zip
       │    │    ├─ 解压找 full.md
       │    │    ├─ 图片逐张上传 RustFS
       │    │    └─ 替换 Markdown 里的图片地址
       │    └─ md/txt → 本地直接 utf8 解码
       ├─ 原文件上传 RustFS（documents/ 前缀）
       └─ 落库
            ├─ MongoDB 写正文（先写，拿 _id）
            └─ PostgreSQL 写元数据（失败则删 Mongo 记录）
```

**组件职责**

| 组件 | 职责 | 不负责 |
|---|---|---|
| `DocumentController` | 接请求、限大小、注入当前用户 | 业务逻辑 |
| `DocumentService` | 编排：校验 → 解析 → 存储 → 落库 | 具体的解析/存储细节 |
| `FileParserService` | 按扩展名分流 | 解析实现 |
| `MineruParser` | 调 MinerU、解包、图片外链化 | 落库 |
| `RustfsService` | S3 上传、key 生成、建桶 | 业务语义 |
| `DocumentContent`（Mongoose） | 正文结构与索引 | 权限、状态 |

> **面试锚点**：一次上传经过四段——“守卫验权限 → Multer 收文件 → 分流解析 → 双库落库”。每一段只做一件事，解析和存储可以独立替换。

---

## 三、三份数据的分工

### 3.1 PostgreSQL：元数据与状态

[init.sql](backend/init-scripts/postgresql/init.sql#L1-L44) 里 `kh_document` 的关键字段：

| 字段 | 作用 |
|---|---|
| `id` | 雪花 ID，业务主键 |
| `content_id` | **指向 MongoDB 的 `_id`**，唯一 |
| `status` | 0 草稿 / 1 已发布 / 2 归档 / 3 待审核 |
| `team_id` / `author_id` / `is_public` | 数据权限过滤依据 |
| `word_count` | 字数，列表页展示 |
| `deleted` | 软删除 |

正文不在这里，这里只存“这篇文档是谁的、什么状态、正文在哪”。

### 3.2 MongoDB：整篇正文

集合 `documentContent`，一篇文档一条：

```ts
@Schema({ collection: 'documentContent', timestamps: true, versionKey: false })
export class DocumentContent {
  _id: Types.ObjectId;
  @Prop({ type: String, required: true, index: true })
  documentId: string;        // 对应 kh_document.id
  @Prop({ type: String, required: true, default: '' })
  content: string;           // 完整 Markdown
  @Prop({ type: Number, default: 0 })
  contentLength: number;
  @Prop({ type: String, default: '' })
  contentSummary: string;    // 列表页预览
  @Prop({ type: Number, default: 1 })
  version: number;
  @Prop({ type: Boolean, default: false })
  deleted: boolean;
}
```

为什么不是切片：`documentId` 做了索引，且一篇文档只有一条正文。切片是检索单元，会写到向量库 / ES；正文要能整篇读出来给详情页和编辑器，切片有重叠、丢结构，拼不回去。

### 3.3 RustFS：原件与图片

- 原文件：`documents/2026/12/20/xxx-uuid.pdf`
- 解析出的图片：`document-images/2026/12/20/xxx-uuid.png`

Markdown 里的图片引用会被替换成 RustFS 的公网地址，正文因此可以“自包含”地展示。

> **面试锚点**：PG 管“谁的、什么状态”，Mongo 管“写了什么”，RustFS 管“原始文件长什么样”。三者的关联键是 `kh_document.content_id → Mongo._id`，原件地址暂存在上传结果里（尚未落到 PG 字段）。

---

## 四、上传入口

### 4.1 权限先于文件

```ts
@RequirePermission(PermissionCode.documentCreate)   // document:create
@UseInterceptors(FileInterceptor('file', {
  limits: { fileSize: 1024 * 1024 * 200 },
}))
@Post('upload/parse')
uploadAndParse(
  @UploadedFile() file: Express.Multer.File,
  @Body() meta: UploadParseDto,
  @CurrentUser() user: AuthUser,
) { ... }
```

执行顺序是 **守卫 → 拦截器 → 管道 → 方法**。所以未登录/无权限的请求在 Multer 之前就被拦下，不会白白把 200MB 读进内存。如果只在前端限制文件大小，攻击者用 curl 就能绕过——真正的上限必须在这里。

### 4.2 `FileInterceptor` 做了什么

`FileInterceptor` 是 Multer 的 Nest 封装，等价于：

```ts
multer({ limits: { fileSize: 200 * 1024 * 1024 } }).single('file')
```

它做了三件事：

1. 解析 `multipart/form-data`，把 `file` 字段的文件读出来；
2. 默认用**内存存储**，内容挂在 `file.buffer` 上；
3. 把非文件字段挂到 `req.body`，供 `@Body()` 使用。

内存存储的代价是：**上传期间文件会完整占用进程内存**。200MB 的单文件 + 并发几路，内存压力很直观。生产上大文件更常用磁盘存储（`multer.diskStorage`）或前端直传对象存储，服务端只收元数据。

### 4.3 表单字段的类型转换

`multipart` 里所有字段都是字符串，`isPublic` 传过来是 `"true"`。DTO 里用 `@Transform` 转：

```ts
@Transform(({ value }) => {
  if (value === 'true' || value === true || value === '1') return true;
  if (value === 'false' || value === false || value === '0') return false;
  return value;
})
@IsBoolean()
isPublic?: boolean;
```

顺序不能反：`@Transform` 先转，`@IsBoolean` 后校验。全局 `ValidationPipe` 里的 `transform: true` 才会让这些装饰器真正执行。

> **面试锚点**：权限守卫在文件读取之前，所以越权请求不会消耗带宽和内存；Multer 默认内存存储，`file.buffer` 就是字节；表单字段全是字符串，布尔值必须 `@Transform` 后再校验。

---

## 五、文件名乱码

浏览器上传中文文件名，服务端可能收到 `æµ‹è¯•.pdf`。原因是 Multer 按 **latin1** 解析 `Content-Disposition` 里的文件名，而实际字节是 UTF-8。

修复思路是“按错误编码读进来，再按正确编码解出来”：

```ts
const decoded = Buffer.from(filename, 'latin1').toString('utf8');
if (decoded.includes('\uFFFD')) return filename;  // 出现替换字符说明转错了
return decoded;
```

`\uFFFD` 是解码失败的替换字符（�）。出现它就说明原始字节本来就不是 UTF-8，这时候保留原值比强行转换更安全。

> **面试锚点**：乱码不是“编码丢了”，而是“解码用错了表”。把字符串按 latin1 还原成字节，再按 utf8 解一次即可；用替换字符判断转换是否成功。

---

## 六、格式分流

```ts
const MINERU_EXTENSIONS = new Set(['pdf','png','jpg','jpeg','webp','jp2','gif','bmp','doc','docx','ppt','pptx','xls','xlsx']);
const LOCAL_TEXT_EXTENSIONS = new Set(['md','txt']);
const SUPPORTED_EXTENSIONS = new Set([...MINERU_EXTENSIONS, ...LOCAL_TEXT_EXTENSIONS]);
```

分流只有一行：

```ts
const result = MINERU_EXTENSIONS.has(ext)
  ? await this.mineru.parse(file)
  : parsePlainText(file.buffer);
```

设计点：

- **两个集合分开维护**：`SUPPORTED_EXTENSIONS` 是“能不能上传”，`MINERU_EXTENSIONS` 是“怎么解析”，合并成一个会在加格式时把两件事绑死；
- **本地文本不调外部服务**：md/txt 本来就是 UTF-8，直接 `buffer.toString('utf-8')`，省一次网络往返；
- **解析耗时写日志**：解析是整条链路里最慢的一步，有了耗时数据才能判断要不要异步化（这就是下一步 RabbitMQ 的动机）。

> **面试锚点**：按扩展名做策略分流，本地能解析的不走外部服务；解析耗时必须埋点，它是决定“同步还是异步”的依据。

---

## 七、MinerU 三段式 API

MinerU 的在线 API 不是“上传文件就返回结果”，而是三段：

```
① POST /api/v4/file-urls/batch     申请上传地址 + 创建批次
      ← { batch_id, file_urls: ["https://..."] }
② PUT  file_urls[0]                把文件字节直接传到对象存储
③ GET  /api/v4/extract-results/batch/{batch_id}   轮询状态
      ← { extract_results: [{ status, full_zip_url }] }
```

### 7.1 为什么要“申请上传地址”

文件不经过 MinerU 的应用服务器，而是由客户端直接 PUT 到对象存储。好处是：

- 大文件不占应用服务器带宽和内存；
- 上传地址是**预签名 URL**，自带权限和有效期；
- 应用服务器只负责发号（创建批次），不搬运字节。

请求体里的 `data_id` 用 `randomUUID()`，是本次任务的业务标识；`is_ocr` 对图片类型默认开启。

### 7.2 轮询与超时

```ts
const interval = 3000;
const deadline = Date.now() + 600_000;

while (Date.now() < deadline) {
  const result = await this.requestJson<BatchResult>(`${base}/api/v4/extract-results/batch/${batchId}`, ...);
  const item = result.extract_results?.[0];
  if (item?.status === 'done') return item.full_zip_url;
  if (item?.status === 'failed') throw new BadRequestException('MinerU API 解析失败');
  await sleep(interval);
}
```

三个必须有的东西：

1. **间隔**：3 秒一次，避免把对方接口打爆；
2. **截止时间**：用 `deadline` 而不是计数器，因为单次请求耗时不固定；
3. **终态判断**：`done` / `failed` 明确退出，不能只靠超时。

状态变化时才打日志，避免每 3 秒刷一行同样的内容。

### 7.3 请求封装

所有 JSON 请求走同一个方法，统一做四件事：

```ts
const response = await fetch(url, {
  ...init,
  signal: init.signal ?? AbortSignal.timeout(30_000),
});
const text = await response.text();
// 解析成 { code, msg, data } 信封
if (!response.ok || !body || body.code !== 0 || body.data == null) {
  throw new BadRequestException(`MinerU API 请求失败(${response.status}): ${reason}`);
}
return body.data;
```

- **超时**：`AbortSignal.timeout(30s)`，外部传入的 signal 优先；
- **信封解包**：MinerU 用 `{ code, msg, data }`，`code !== 0` 也算失败；
- **错误带原文片段**：`text.slice(0, 180)` 打印前 180 个字符，排查时不用再复现；
- **下载单独超时**：zip 下载给 120 秒，比普通接口宽松。

> **面试锚点**：外部解析服务用“申请地址 → 直传 → 轮询”三段式，文件字节不经过业务服务器；轮询必须有间隔、截止时间和明确终态；所有请求统一封装超时和错误信息。

---

## 八、zip 解包与图片外链化

MinerU 返回的 zip 里通常有 `full.md`、`content_list.json` 和 `images/`。

### 8.1 找 `full.md`

```ts
const mdEntry = Object.values(zip.files).find(
  (entry) => !entry.dir && /(^|\/)full\.md$/.test(entry.name),
);
```

正则 `(^|\/)` 兼容 `full.md` 在根目录或子目录两种情况；`!entry.dir` 排除目录条目。

### 8.2 只挑“被引用”的图片

```ts
const imageEntries = Object.values(zip.files).filter((entry) => {
  if (!isZipImage(entry.name, entry.dir)) return false;
  const rel = relativeImagePath(mdEntry.name, entry.name);
  return markdown.includes(rel) || markdown.includes(`./${rel}`);
});
```

`isZipImage` 做三层过滤：

1. 跳过目录；
2. 跳过 macOS 打包垃圾（`__MACOSX/`、`.DS_Store`）；
3. 必须位于 `images/` 下且扩展名在图片白名单里（正则 `(^|\/)images\/[^/]+$/i`）。

**注意**：`filter` 的回调返回布尔值，但 `filter` 整体返回的是**通过条件的元素数组**，`imageEntries` 就是“需要处理的那几张图”。

### 8.3 相对路径的两种算法

Markdown 里的引用是相对 `full.md` 写的，所以要算相对路径：

```ts
const mdDir = path.posix.dirname(mdPath);
const rel = path.posix.relative(mdDir === '.' ? '' : mdDir, imagePath);
if (rel && !rel.startsWith('..')) return rel;
```

正常情况下 `relative` 就够了。如果结果以 `..` 开头，说明目录结构不符合预期，走兜底：

```ts
const idx = imagePath.toLowerCase().lastIndexOf('images/');
return idx >= 0 ? imagePath.slice(idx) : path.posix.basename(imagePath);
```

有 `images/` 就截成 `images/xxx.png`（MinerU 最常见的写法），没有就只留文件名。

要区分两件事：`..` 判断的是**路径能不能用**，不是“图片有没有被引用”。是否被引用由 `markdown.includes(rel)` 负责。

### 8.4 上传后替换地址

```ts
const urlByPath = new Map<string, string>();
for (const entry of imageEntries) {
  const bytes = await entry.async('nodebuffer');
  const url = await this.rustfs.uploadBytes(bytes, {
    fileName: path.posix.basename(entry.name),
    contentType: IMAGE_CONTENT_TYPES[ext] ?? 'application/octet-stream',
    prefix: 'document-images',
  });
  urlByPath.set(rel, url);
}
return rewriteImageUrls(markdown, urlByPath);
```

替换有两个细节：

```ts
// 1. 长路径优先：避免 images/a.png 误伤 xxximages/a.png
const entries = [...urlByPath.entries()].sort(([a], [b]) => b.length - a.length);

// 2. ./ 前缀先替换：否则 ./images/a.png 会变成 ./https://...
result = result.replaceAll(`./${rel}`, url).replaceAll(rel, url);
```

> **面试锚点**：zip 解包后只处理 `full.md` 引用过的图片，避免无用上传；相对路径用 `path.posix` 计算并做兜底；替换时“长路径优先、`./` 优先”，否则会误伤和留下残片。

---

## 九、RustFS：S3 兼容对象存储

### 9.1 为什么能用 AWS SDK

RustFS、MinIO、阿里云 OSS、腾讯云 COS 都实现了 S3 协议的子集。所以代码只依赖 `@aws-sdk/client-s3`，换实现只需改 `endpoint` 和凭证。

一个关键配置：

```ts
this.client = new S3Client({
  endpoint,
  region,
  credentials: { accessKeyId, secretAccessKey },
  forcePathStyle: true,
});
```

AWS 默认是 virtual-hosted-style（`https://bucket.host/key`），需要 DNS 支持泛域名。RustFS/MinIO 用 path-style（`http://host/bucket/key`），所以必须 `forcePathStyle: true`，否则会去解析 `knowledge-hub.localhost` 这种不存在的域名。

### 9.2 初始化与建桶

`onModuleInit` 里创建客户端，然后**异步**检查桶：

```ts
this.ensureBucket().catch((err) => {
  this.logger.warn('RustFS 初始化bucket失败(首次上传会重试)...');
});
```

不在启动时 `await`，是因为对象存储暂时不可用不应该阻止整个应用启动。

`ensureBucket` 的关键是区分错误：

```ts
try {
  await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
  return;
} catch (err) {
  const status = err.$metadata?.httpStatusCode;
  if (status !== 404) {
    throw new ServiceUnavailableException(`RustFS 连接失败（HTTP ${status}）`);
  }
}
// 只有 404 才继续 CreateBucket
```

- `404`：桶不存在，可以创建；
- `403`：凭证或权限问题，创建也会失败，必须抛出；
- 无状态码：网络不通。

如果把所有错误都当“桶不存在”，就会在凭证错误时反复尝试建桶，把真正的配置问题掩盖掉。

### 9.3 key 设计与文件名清洗

```
{prefix}/{yyyy}/{mm}/{dd}/{safeBase}-{uuid}{ext}
```

例如：`documents/2026/12/20/财报-3f2a...-uuid.pdf`

三个设计点：

1. **日期分层**：对象多了以后便于按时间归档、清理、迁移；
2. **`safeBase`**：去掉扩展名后只保留中文、字母、数字、`._-`，截断 64 字符，防止路径穿越和非法字符；
3. **UUID**：同名文件不会互相覆盖，天然幂等。

返回的公网地址是：

```ts
const url = `${this.publicBaseUrl}/${this.bucket}/${key}`;
```

> **面试锚点**：S3 是协议不是产品，RustFS/MinIO 都兼容；自建必须 `forcePathStyle`；建桶逻辑要区分 404 和 403；key 用“业务前缀 + 日期 + 清洗后的文件名 + UUID + 扩展名”，兼顾可读性、防重和防穿越。

---

## 十、双库落库

### 10.1 Mongoose 三件套

Mongoose 和 TypeORM 的心智模型不同，三个东西要分清：

| Mongoose | TypeORM 对应 | 作用 |
|---|---|---|
| `@Schema` / `@Prop` | `@Entity` / `@Column` | 给类贴字段元数据 |
| `SchemaFactory.createForClass(X)` | （自动完成） | 把类转成真正的 Schema 实例 |
| `MongooseModule.forFeature([{ name, schema }])` | `forFeature([Entity])` | 在模块内注册 Model provider |
| `@InjectModel(X.name)` | `@InjectRepository(Entity)` | 注入 Model / Repository |

`@InjectModel(DocumentContent.name)` 本质是 `@Inject(getModelToken('DocumentContent'))`，所以 **`forFeature` 里必须注册同名 provider**，否则启动报 `Nest can't resolve dependencies`。

### 10.2 先写 Mongo，拿到 `_id`

```ts
const contentDoc = await this.documentContentModel.create({
  documentId: id,
  content: dto.content,
  contentSummary,
  contentLength: dto.content.length,
  version: 1,
  deleted: false,
});
const contentId = String(contentDoc._id);
```

`_id` 由 Mongo 生成，PG 的 `content_id` 存它的字符串形式，这是两库之间唯一的关联键。

### 10.3 再写 PG，失败补偿

```ts
try {
  const doc = this.documentRepository.create({ id, title, contentId, status, ... });
  const saved = await this.documentRepository.save(doc);
  return { ...saved, content: dto.content };
} catch (error) {
  // PG 失败：删掉刚写的 Mongo 正文，避免孤儿
  await this.documentContentModel.deleteOne({ _id: contentDoc._id });
  throw error;
}
```

这段代码体现了跨库一致性的现实取舍：**没有分布式事务，只能靠“写入顺序 + 补偿删除”**。

| 顺序 | 失败时 | 后果 |
|---|---|---|
| 先 Mongo 后 PG | 删 Mongo | 可能残留孤儿（删除本身也可能失败），但查询侧查不到 |
| 先 PG 后 Mongo | 无法回滚 PG | 元数据存在但正文缺失，详情页直接 500 |

先写“从属数据”（Mongo 正文），再写“主数据”（PG 元数据），失败时清理从属数据，是更常见的选择。真正严格的做法是 Outbox 模式或引入消息队列——这也正是下一步 RabbitMQ 要解决的。

> **面试锚点**：Mongoose 的 `SchemaFactory + forFeature + InjectModel` 三件套缺一不可；跨库没有事务，靠“先写从属、后写主数据、失败补偿删除”保证最终一致；严格场景用 Outbox 或消息队列。

---

## 十一、状态机与审核

`kh_document.status` 四个状态：

| 值 | 状态 | 含义 |
|---|---|---|
| 0 | `Draft` | 草稿，不可检索 |
| 1 | `Published` | 已发布，可检索 |
| 2 | `Archived` | 已归档，不检索，保留正文 |
| 3 | `PendingReview` | 待审核，不进索引 |

审核记录在 `kh_document_review`，一次提审一行：

| 字段 | 含义 |
|---|---|
| `review_result` | `NULL` 待审 / `1` 通过 / `2` 驳回 |
| `before_status` | 提审前状态，驳回时回退用 |
| `review_comment` | 驳回原因 |

发布流程的设计原则在上一阶段已经确定：**审核放在解析处理之后、发布之前**；向量化和索引可以提前写，但检索必须按 `status = 1` 过滤，所以审核通过只是切一个状态位，不用重跑解析。

> **面试锚点**：审核的对象是“处理完成的成品”，不是原始文件；状态机让“草稿 → 待审 → 发布/驳回”可追溯；检索侧用状态过滤，审核通过不触发重跑。

---

## 十二、当前进度与下一步

已完成：

- 上传入口：权限校验、200MB 限制、DTO 校验；
- 文件名 latin1 乱码修复、扩展名分流；
- MinerU 三段式调用、轮询、超时、错误封装；
- zip 解包、`full.md` 提取、图片筛选与上传、地址替换；
- RustFS S3 客户端、建桶、key 设计、对象上传；
- MongoDB 正文 Schema 与 PG / Mongo 双写补偿；
- 文档状态枚举与审核记录表结构。

下一步（引入 RabbitMQ 之前要先补齐的）：

1. **补完落库分支**：目前 `uploadAndParse` 的 `create` 只在 RustFS 未启用分支里调用，启用分支还缺“原文件 URL + 正文 + 元数据”的统一落库；
2. **`fileUrl` 落库**：`kh_document` 还没有原文件地址字段，需要补列或单独表；
3. **引入 RabbitMQ**：把“解析 + 图片转存 + 落库”从请求链路里拆出去，接口只负责收文件、写任务、返回任务 ID；
4. **审核接口**：提交审核、通过、驳回；
5. **索引同步**：解析完成后写 pgvector / ES，只索引 `status = 1` 的文档。

同步解析的问题很直接：一个 100 页 PDF 可能要几十秒到几分钟，HTTP 请求一直挂着，网关超时、用户以为失败反复重试、服务实例被长请求占满。消息队列把“接收”和“处理”解耦，是这条链路必然的演进方向。

---

## 十三、面试追问

**Q1：为什么一份文档要存三个地方？**
PG 存元数据和状态，用于权限过滤和列表查询；Mongo 存整篇正文，用于详情和编辑；RustFS 存原件和图片，用于下载和 CDN 直出。访问模式不同，强行放一个库里总有一边别扭。

**Q2：为什么正文不放 PG？**
可以放（`TEXT` + `JSONB`），中小规模完全够。拆 Mongo 的收益是正文结构可以随文档类型变化（富文本树、OCR 页块、表格），且读写不占业务库的连接池。代价是多一套存储和一致性问题，要按实际体量决定。

**Q3：Mongo 里为什么存整篇而不是切片？**
详情页和编辑器要完整正文；切片有重叠、丢结构，拼不回去。切片属于检索索引，写到向量库和 ES，用 `documentId` 关联回正文。

**Q4：Multer 内存存储的风险？**
上传期间整个文件在进程内存里，200MB × 并发数很容易打爆。生产上大文件走前端直传对象存储（预签名 URL），服务端只收元数据；或者用磁盘存储。

**Q5：为什么 MinerU 要先申请上传地址？**
文件直接 PUT 到对象存储，不经过应用服务器，省带宽省内存；预签名 URL 自带权限和有效期；应用只负责创建批次和轮询结果。

**Q6：轮询怎么避免死循环和打爆对方？**
固定间隔（3s）+ 绝对截止时间（10min）+ 明确终态（done/failed）。缺一个都可能出问题：没间隔会打爆，没截止会挂死，没终态只能等超时。

**Q7：图片为什么要替换成 RustFS 地址？**
MinerU 返回的 zip 是临时的，Markdown 里的相对路径离开 zip 就失效。把图片转存到自己的对象存储并替换成公网地址，正文才能长期可展示。

**Q8：替换地址时最容易出什么错？**
短路径先替换会误伤长路径（`images/a.png` 命中 `xxximages/a.png`）；先替换不带 `./` 的写法会留下孤立的 `./`。所以“长路径优先、`./` 优先”。

**Q9：RustFS 建桶时把所有异常都当“桶不存在”会怎样？**
凭证错误（403）也会去建桶，失败后报一个不相关的错误，真正的配置问题被掩盖。必须只对 404 执行创建。

**Q10：PG 和 Mongo 没有事务，怎么保证一致？**
先写从属数据（Mongo），再写主数据（PG）；PG 失败就删掉 Mongo 记录。这是补偿式最终一致，删除本身也可能失败，残留孤儿靠定时清理。严格场景用 Outbox + 消息队列。

**Q11：为什么下一步要上 RabbitMQ？**
解析是分钟级操作，同步接口会被网关超时、实例被长请求占满、失败无法重试。消息队列把“上传”和“处理”解耦，支持失败重试、削峰、水平扩容消费者。

---

## 十四、小结

这条链路真正的难点不在“调通 MinerU 的接口”，而在四个决策：

1. **数据放哪**：元数据、正文、原件三种访问模式，对应三种存储。
2. **错误怎么分**：404 和 403 必须分开处理，否则配置问题会被伪装成业务问题。
3. **路径怎么对**：解析器给的相对路径和真实的 zip 结构不保证一致，必须有兜底和“是否被引用”的判断。
4. **跨库怎么办**：没有事务就承认没有事务，用顺序加补偿换取最终一致，再逐步演进到消息队列。

把这四件事想清楚，上传、解析、落库的代码只是自然结果；面试时也能从“我调通了一个解析接口”升级为“我设计了一条可演进的文档处理链路”。
