# 城脉 PULSE · [在线体验](https://zhangruitang.github.io/city-pulse/)

[四点选边对照](https://zhangruitang.github.io/city-pulse/?scene=tiny) · [Prim 逐项推演](https://zhangruitang.github.io/city-pulse/?scene=classic&algorithm=prim&detail=1) · [Kruskal 逐项推演](https://zhangruitang.github.io/city-pulse/?scene=classic&algorithm=kruskal&detail=1)

江湾新区有 1,200 个节点、14,400 条候选管道。怎样选，才能用最低的成本把所有节点连起来？如果一条管道断了，其余管道都保留，修复后的方案会比原来贵多少？

城脉是我的数据结构课程设计。我把最小生成树画成了一张三维管网，方便对照 Prim 和 Kruskal 的选边顺序，也能在同一张图上反复试验断管和重连。

[![江湾新区的最小生成树，共选中 1,199 条管道，总成本 32,621。点击进入在线演示。](public/share.jpg)](https://zhangruitang.github.io/city-pulse/)

## 试着断开 13428 号管道

1. 打开[江湾新区](https://zhangruitang.github.io/city-pulse/)，按 `Esc` 跳过建图动画。默认显示 Prim 的完整方案。
2. 点击右下角的「查看选边列表」，输入 `13428`，选中第一行，点「模拟断裂」。
3. 把进度条拖到中间。原来的树分成两块，一侧有 **535** 个节点，另一侧有 **665** 个。
4. 点「跳至结果」，查看接替的管道和新的总成本。

能跨过断口的管道共有 855 条。画面只标出成本最低的 8 条，计算时会比较全部候选。接替的是 `#4534`，权重为 26。断掉的管道权重为 19，两者相差 7。总成本从 32,621 变成了 **32,628**。

还可以继续断管。已经断过的管道不会再参与选择。如果没有可用的替代管道，两个片区就保持分开。点「恢复原方案」可以重来。

## 两种算法为什么先选了不同的边？

打开[四点选边对照](https://zhangruitang.github.io/city-pulse/?scene=tiny)，原始数据只有 [5 条管道](data/tiny.csv)。

| 算法 | 第一步 | 选边顺序 | 总成本 |
| --- | --- | --- | ---: |
| Prim | 从节点 1 出发，与它相连的管道中 `#1` 最便宜 | `#1 → #2 → #3` | 6 |
| Kruskal | 从全图最便宜的管道开始，`#2` 连接节点 2 和 3 | `#2 → #3 → #1` | 6 |

按空格回放。普通播放时，Prim 直接铺设管道，Kruskal 先按权重排序。按 `D` 开启逐项推演，再用左右方向键查看每一步。想看一条管道为什么会被跳过，可以在[五节点双环](https://zhangruitang.github.io/city-pulse/?scene=classic&algorithm=kruskal&detail=1)走到第 9 项。此时节点 2 和 3 已经能经过节点 1 连通，再选 `#1` 就会成环。

## 网页版怎样运行

GitHub Pages 提供网页和数据文件。打开网页后，计算在你的浏览器里完成。无需登录，导入的 CSV 也不会上传。

- **计算**　[原始 C++ 程序](cpp/CityPipe.cpp)用链式前向星存图，Prim 用最小堆，Kruskal 用并查集。网页版把这份代码编译成 WebAssembly，由 [Web Worker](src/web/engine.worker.ts) 调用。切换场景时，旧场景的计算线程随之释放。
- **回放**　C++ 返回选中的管道、顺序和总权重。[回放代码](src/replay.ts)用原图和这两份选边序列还原邻边扫描、候选比较和成环判断。排序动画展示的是排序前后的顺序，`std::sort` 内部的每次交换并没有记录。
- **绘制**　Vue 和 TypeScript 管理时间轴、选中状态与故障记录，[Three.js](src/render/) 绘制节点和管线。大图按镜头距离绘制支线，求解仍使用全部管道。

如果原图本身分成多个片区，两种算法会在每个片区内分别建树，结果合起来就是最小生成森林。所有场景均为模拟数据，管线中的光流只用于展示。

## 在本地运行

使用 Node.js 24，在仓库根目录执行以下命令。Windows PowerShell 可用 `npm.cmd` 代替 `npm`。

```sh
npm ci
npm run build:web
npm run preview:web
```

打开终端显示的地址，路径以 `/city-pulse/` 结尾。仓库已包含编译好的 [WebAssembly 模块](web/citypipe.wasm)，构建网页无需安装 C++ 编译器。

如果想调试 C++，准备支持 C++17 的 `g++`，安装依赖后运行 `npm run build` 和 `npm start`。这个版本由本机 Node.js 服务启动原生计算进程，默认地址为 `http://127.0.0.1:5173/`。

[场景和操作说明](使用说明.txt) · [输入格式与算法细节](docs/algorithms.md) · [构建、测试与发布](docs/development.md)
