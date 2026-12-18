# 构建、测试与发布

[在线体验](https://zhangruitang.github.io/city-pulse/) · [返回首页](../README.md) · [输入格式与算法细节](algorithms.md)

## 先跑起来

在含有 `package.json` 的目录下，用 Node.js 24 执行 `npm ci`。Windows PowerShell 中也可以把 `npm` 写成 `npm.cmd`。

| 要做的事 | 命令 | 需要的环境 |
| --- | --- | --- |
| 预览 GitHub Pages 版 | `npm run build:web` 后执行 `npm run preview:web` | Node.js，使用仓库内的 WebAssembly 模块 |
| 运行本机版 | `npm run build` 后执行 `npm start` | Node.js 和支持 C++17 的 g++ |
| 开发本机版界面 | `npm run engine` 后执行 `npm run dev` | 同上，前端由 Vite 提供热更新 |
| 制作 Windows 离线包 | `npm run build` 后执行 `npm run pack:win` | Windows x64，首次打包需下载当前 Node.js 的许可文本 |

预览网页版时，打开终端给出的地址，保留末尾的 `/city-pulse/`。直接双击 HTML 文件会影响 Worker 和数据文件的加载。本机服务只监听 `127.0.0.1`，默认端口为 5173。端口占用时以终端显示的地址为准。按 `Ctrl+C` 关闭。

打包后，`release/PULSE.zip` 内含 Node.js、原生计算程序和网页，完整解压后双击「启动城脉.cmd」。`PULSE-Source.zip` 供修改源码使用。两个压缩包的校验值在 `release/SHA256SUMS.txt`。

## 在哪里改代码

网页与本机版共用 [Vue 界面](../src/App.vue)和[交互逻辑](../src/useLab.ts)。[计算入口](../src/engine.ts)根据构建模式选择调用方式。

- **网页版**由 [Worker](../src/web/engine.worker.ts) 读取预置数据或用户选中的文件。[WebAssembly 接口](../src/web/wasm.ts)把 CSV 写入模块内存，调用 [C++ 入口](../web/bridge.cpp)，取回选边和断管结果。每张图有独立的实例。
- **本机版**由 [Node.js 服务](../server/api.mjs)把数据写到临时目录，启动独立的[原生进程](../server/bridge.cpp)。两端通过标准输入输出传递命令和结果，大图另用二进制文件传递数组。读完数据后清理临时目录。

两种入口都调用 [study.hpp](../cpp/study.hpp)，共用 [CityPipe.cpp](../cpp/CityPipe.cpp) 的存图、选边和断管函数。控制台原件以 GBK 保存。[构建脚本](../tools/engine-source.mjs)生成 UTF-8 副本 `build/CityPipe.inc`，只在副本中调整节点和管道容量。改算法请编辑原件，下一次构建会覆盖副本。

| 界面或数据 | 从这些文件开始 |
| --- | --- |
| 逐项推演、排序与时间轴 | [replay.ts](../src/replay.ts)、[useReplay.ts](../src/useReplay.ts)、[WeightSequence.vue](../src/WeightSequence.vue) |
| 建图和并查集 | [GraphArrival.vue](../src/GraphArrival.vue)、[regions.ts](../src/regions.ts)、[UnionView.vue](../src/UnionView.vue) |
| 三维管线、镜头和故障 | [render/](../src/render/)、[cut.ts](../src/render/cut.ts)、[FaultStrip.vue](../src/FaultStrip.vue) |
| 枢纽排名、拓扑布局和大图数组 | [metrics.worker.ts](../src/metrics.worker.ts)、[model.ts](../src/model.ts)、[packed.ts](../src/packed.ts) |
| 预置管网和地形 | [generate.mjs](../tools/generate.mjs)、[terrain.mjs](../tools/terrain.mjs)、[data/](../data/) |

`npm run sample` 会重写 `data/` 下的预置文件。网页版在选择「极昼大陆」或下载其 CSV 时，在浏览器内用相同的生成器和固定种子生成百万节点数据。其余场景按需读取静态文件。测试会逐字节核对极昼大陆的 CSV 和地形坐标。

## 改过 C++ 后

本机版用 `npm run engine` 重编。Windows 下如果程序正在使用旧的 exe，先关闭本机服务。切换编译器后可用 `npm run engine -- --force` 忽略构建缓存。自定义编译器用环境变量 `CXX` 指定。

网页版需要能编译 C++17 的 WASI 工具链。设置 `WASI_SDK_PATH` 指向 [WASI SDK 35](https://github.com/WebAssembly/wasi-sdk/releases/tag/wasi-sdk-35) 的解压目录，或将 `wasm32-wasip1-clang++` 放入 PATH。在 PowerShell 中可以这样做。

```powershell
$env:WASI_SDK_PATH = 'D:\tools\wasi-sdk'
npm.cmd run engine:web
npm.cmd run test:web
npm.cmd run build:web
```

[编译脚本](../tools/wasm.mjs)会先用四点样例验证规划和断管，再替换 `web/citypipe.wasm` 并写入 `web/engine.sha256`。提交改动时保留这两个文件。网页构建会核对源码和模块的校验值，防止页面继续使用旧算法。只改界面无需重编 C++。

## 验证改动

| 命令 | 检查内容 |
| --- | --- |
| `npm run check` | Vue 与 TypeScript 类型 |
| `npm run test:web` | 网页算法、连续断管、非法输入、各场景结果和百万节点数据，无需 g++ |
| `npm test` | 两种计算入口、回放和分析指标，需要 g++ |
| `npm run test:site` | 先构建网页版。脚本自动启动预览和 Chrome，比对预览图，实际点击断管、恢复，打开 README 里的两条推演链接，下载后重新导入 CSV |

浏览器检查使用本机 Chrome。找不到浏览器时设置 `CHROME_PATH` 指向可执行文件。需要验证已发布的网站时，将 `PULSE_URL` 设为完整网址并以 `/` 结尾。检查本地预览前清除该变量。

更新 [首页预览图](../public/share.jpg)时，先运行 `npm run build:web`，再运行 `npm run test:site -- --capture`。脚本在 1280 × 800、100% 缩放下跳过开场，等待字体和场景就绪，将实机画面保存到 `.qa/share-1280.jpg`。确认文字、按钮和管线显示正常后，再替换 `public/share.jpg` 并重新构建。其余检查截图留在 `.qa/`。

更完整的检查需要先启动本机版服务，另开终端执行下列命令。

```sh
node tests/examples.mjs
node tests/scale.mjs
node tests/benchmark.mjs 5
node tests/iteration.mjs
node tests/browser.mjs flow 1280 800
node tests/browser.mjs decision-layout 1440 900
node tests/browser.mjs faults 1440 900
node tests/browser.mjs fallback
```

前三项直接访问本机 API，分别核对样例、百万边导入和两组大图的多轮耗时。其余脚本操作真实页面。`iteration` 检查六个场景和百万节点导入导出，`faults` 依赖默认视角和指定窗口尺寸，`fallback` 用于检查关闭 WebGL 后的兼容绘制。

## 发布到 GitHub Pages

本仓库的源码在 [main](https://github.com/zhangruitang/city-pulse/tree/main)，站点读取 [gh-pages](https://github.com/zhangruitang/city-pulse/tree/gh-pages) 分支的根目录。只改 README 不需要重新发布网页。

1. 运行 `npm run build:web` 和 `npm run test:site`，确认首页、推演链接和导入都正常。
2. 将 `dist-web/` **里面的文件**同步到 `gh-pages` 根目录，包含 `.nojekyll`、`res/` 和 `samples/`。确认这次构建已移除的旧资源也从发布分支删除，再提交并推送。
3. 在 Pages 完成构建后，把 `PULSE_URL` 设为 `https://zhangruitang.github.io/city-pulse/`，再次执行 `npm run test:site`。

如果部署到其他路径，构建时传入对应前缀，例如 `npm run build:web -- /` 用于域名根目录。若换了域名，用环境变量 `PULSE_ORIGIN` 指定新的站点来源（例如 `https://example.org`），让分享卡片指向正确的图片。预览时也要指定相同的路径，例如 `npx vite preview --outDir dist-web --base /`。
