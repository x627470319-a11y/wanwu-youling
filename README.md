# 万物有灵

面向家庭和儿童的自然观察 PWA：拍照或上传照片，调用云端 AI 识别生物，保存到本地图鉴，并通过成长等级和观察徽章鼓励持续记录。

## 本地运行

```bash
npm install
npm run dev -- --port 5174
```

打开 `http://localhost:5174/`。

## 接入百度生物识别

复制配置文件：

```bash
cp .env.example .env.local
```

在 `.env.local` 中填写：

```bash
BAIDU_API_KEY=你的 API Key
BAIDU_SECRET_KEY=你的 Secret Key
```

重启本地服务后访问：

```bash
curl http://localhost:5174/api/health
```

返回 `{"ok":true,"baiduConfigured":true}` 表示后端已经读取到 Key。Key 只在服务端使用，不会打包进前端网页。

默认配置优先使用百度组合接口，一次请求动物、植物和通用识别：

```bash
BAIDU_IDENTIFY_MODE=combination
BAIDU_COMBINATION_SCENES=animal,plant,advanced_general
```

前端“识别对象”会把每次识别路由到不同百度接口：

| 识别对象 | 百度接口 | 建议用途 |
| --- | --- | --- |
| 自动 | 组合接口 `animal,plant,advanced_general` | 不确定拍到什么时使用 |
| 昆虫/动物 | 动物识别 `/image-classify/v1/animal` | 昆虫、鸟类、小动物 |
| 植物 | 植物识别 `/image-classify/v1/plant` | 花、叶、树、果实 |
| 通用 | 通用物体和场景识别 `/image-classify/v2/advanced_general` | 主体不明确、非典型自然照片 |
| 主体 | 图像主体检测 `/image-classify/v1/object_detect` | 判断照片主体是否清楚 |
| 多主体 | 图像多主体检测 `/image-classify/v1/multi_object_detect` | 一张图里有多个目标 |
| 理解 | 图像内容理解 `/image-classify/v1/image_understanding` | 生成观察描述和辅助判断 |
| 精确 | 看图识万物 `/image-classify/v1/object_recognition/stream` | 昆虫细分、低可信复核、家长确认 |
| 搜索增强 | 识万物搜索增强 `/image-classify/v1/object_recognition/stream` + `search_mode=required` | 需要联网信息辅助时使用 |
| 千问 | 阿里千问 Qwen-VL OpenAI 兼容接口 | 直接看图识别，适合和百度结果做对比测试 |
| DeepSeek | 百度视觉候选 + DeepSeek Chat API | 文本复核候选、降低误判和生成补拍建议 |

`精确` 模式通常额度更少，不建议作为默认模式。可以保持：

```bash
BAIDU_DEFAULT_TARGET=auto
```

DeepSeek 复核需要额外配置服务端环境变量。它不会直接看图片，而是根据百度返回的候选项、分类和可信度做文本复核：

```bash
DEEPSEEK_API_KEY=你的 DeepSeek Key
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-chat
```

千问 Qwen-VL 会直接读取图片，需要在阿里云百炼 / DashScope 里创建 API Key，然后配置：

```bash
QWEN_API_KEY=你的千问 Key
QWEN_API_HOST=控制台创建 Key 后显示的 API Host
QWEN_MODEL=qwen3-vl-plus
QWEN_MAX_TOKENS=1000
QWEN_ENABLE_THINKING=false
```

如果你拿到的是 OpenAI 兼容地址，也可以写到 `QWEN_BASE_URL`；服务端会自动补 `/chat/completions`。

如果组合接口不可用，服务端会自动回退到动物识别和植物识别的顺序请求，并取更适合的结果：

```bash
BAIDU_RECOGNITION_SCOPE=animal,plant
```

如果想减少兜底调用次数，可以改成 `animal` 或 `plant`。如果走顺序兜底，每张照片最多会产生 2 次百度识别请求；服务端会顺序请求两个接口，默认间隔 `900ms`，减少免费额度下的 QPS 限制。

## 正式运行

```bash
npm run build
npm start
```

默认端口是 `8787`，可以用 `PORT=3000 npm start` 指定端口。

## 域名和 HTTPS

手机端定位、PWA 安装体验、相册/摄像头权限稳定性都建议使用 HTTPS。上线域名前需要先准备：

- 一个域名，并把 DNS 的 `A` 记录解析到服务器公网 IP。
- 服务器安全组放行 `80` 和 `443`。
- nginx 或其他反向代理继续转发到本应用端口，默认是 `127.0.0.1:8787`。
- 证书工具，例如 `certbot` 或 `acme.sh`。
- 如果使用中国大陆云服务器对外提供域名访问，通常还需要完成 ICP 备案。

当前应用已兼容 HTTPS 反向代理：

- nginx 需要传递 `X-Forwarded-Proto $scheme`。
- 当请求来自 HTTPS 代理时，登录 Cookie 会自动加 `Secure`。
- `sw.js` 和 `index.html` 不做长期缓存，手机安装版更容易更新到最新版本。

nginx 路径部署示例：

```nginx
location = /wanwu-youling {
    return 301 /wanwu-youling/;
}

location /wanwu-youling/ {
    client_max_body_size 10m;
    proxy_pass http://127.0.0.1:8787/;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-Prefix /wanwu-youling;
}
```

## 账号、配额和后台

第一版支持昵称密码注册、游客体验、会员等级配额和后台邀请码。数据默认保存在服务端 SQLite：

- 游客：累计 5 次
- 普通会员：每日 10 次
- Plus 会员：每日 50 次
- Pro 会员：每日 200 次
- 特权账户：每日 1000 次，不包含后台管理权限
- 管理员：不限次数

```bash
ADMIN_USERNAME=admin
ADMIN_PASSWORD=你的后台密码
WANWU_DB_PATH=./data/wanwu-youling.sqlite
```

后台入口是 `/admin`。生产环境必须设置 `ADMIN_PASSWORD`；`ADMIN_USERNAME` 不设置时默认是 `admin`。如果需要迁移服务器，保留 `data/wanwu-youling.sqlite` 即可保留会员、邀请码和识别日志。

后台提供“数据备份”功能，可以生成并下载服务器 SQLite 备份。备份默认保存在：

```bash
./data/backups
```

也可以通过环境变量指定：

```bash
WANWU_BACKUP_DIR=/opt/wanwu-youling/data/backups
```

服务启动后会自动检查最近备份，默认超过 24 小时没有备份就生成一份。可以调整或关闭：

```bash
WANWU_AUTO_BACKUP_HOURS=24
# WANWU_AUTO_BACKUP_HOURS=0  # 关闭自动备份
```

恢复时先停止服务，再把备份文件替换为当前数据库文件：

```bash
systemctl stop wanwu-youling.service
cp /path/to/wanwu-youling-backup-YYYYMMDD-HHMMSS.sqlite /opt/wanwu-youling/data/wanwu-youling.sqlite
systemctl start wanwu-youling.service
```

注意：服务器 SQLite 备份包含会员、邀请码、识别日志等服务端数据；孩子手机本地保存的照片图鉴仍在浏览器本地，需要通过应用内导出功能单独导出。

当前额度规则：

- 游客：累计 5 次识别。
- 自主注册会员：每天 10 次。
- Plus 邀请会员：每天 50 次。
- Pro 邀请会员：每天 200 次。
- 管理员：不限制。

## 图鉴云端同步

注册会员登录后，应用会把本机图鉴和云端图鉴做一次合并，然后自动保存到服务器。这样换手机或清理浏览器缓存后，可以通过同一账号恢复观察记录。

同步范围：

- 观察记录
- 物种名称、分类、识别摘要
- 用户拍摄的压缩照片
- 观察备注和时间

第一版同步限制：

- 游客体验不参与云同步，只保存在当前设备。
- 单账号最多同步 500 条观察记录。
- 单次同步快照上限约 9MB。照片过多时建议先导出或清理旧记录。
- 云同步数据会进入服务器 SQLite，因此也会被后台“数据备份”包含。

## 图库策略

第一版不内置大型图片库，避免占用 PWA 空间。当前识别接口会读取百度动物/植物/通用识别返回的 `baike_info.image_url`、`baike_url` 和 `description`，作为识别结果页的参考图和说明。

后续如果要做更完整的图鉴图库，建议在服务端接入并缓存这些来源：

- [iNaturalist API](https://www.inaturalist.org/pages/api+reference)：自然观察照片丰富，适合生物图鉴，但需要保存授权和署名信息。
- [GBIF API](https://techdocs.gbif.org/en/openapi/)：物种和分布数据权威，也有 occurrence image，适合补充物种资料。
- [Wikimedia Commons / Wikidata](https://commons.wikimedia.org/wiki/Commons:API)：开放图片多，但每张图的许可和署名要求需要单独保存。

不要把外部图库图片直接批量塞进 PWA。更合适的方式是：识别到物种后，服务端按需拉取 1-3 张参考图，缓存 URL、来源、作者和许可信息。
