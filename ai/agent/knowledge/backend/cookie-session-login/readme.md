# 登录方案

- 双token JWT 机制
- cookie/session
  1. 用户填写登录表单
  2. 账号验证，服务器将用户信息写入 session 中 sessionId -> 用户信息
  - 前后端通信传输字符串二进制
    jwt token 字符串编码 Bearer token （长）
    cookie 长度限制
    设置 cookie
  - cookie 字符串  格式 key=value&key2=value2
  - cookie 每次的请求浏览器会自动带上
  3. 服务端根据cookie 中的sessionId 从session 中获取用户信息

- 扫码登录 OAuth2.0 机制

- 巨大缺点
  1. session 存储在服务器，服务端需要占用大量（用户量）内存空间
     jwt verify 就能直接拿到用户信息对象
  2. session 不适合分布式
  3. cookie 不安全 httpOnly 防XSS 攻击  js不能拿到cookie 只能通过http 请求带上
     Security 设置true  只能在https 中传输
  4. cookie 依赖浏览器，不支持多端（电脑端、移动端手机、pad...）

- 存储
  - cookie 存储在浏览器端
    4kb 自动过期时间
    Security, HttpOnly, SameSite 安全策略
    SameSite 限制cookie 跨域传输，防止CSRF 攻击
    每次请求自动带上，cookie 比较大的话会影响http 请求性能
  - localStorage(token) 存储在浏览器端
    5mb 不会自动过期
    容易受XSS 攻击