[English](README.md) · [한국어](README.ko.md) · [中文](README.zh.md)

# 视频播放列表

把一串曲目渲染成一段连续视频的 model-compose 工作流和浏览器编辑器。每首曲目可以是 yt-dlp 支持的任意网站的链接，也可以是你上传的音频或视频文件。

## 快速开始

```bash
pip install model-compose pedalboard pyloudnorm
playwright install chromium
cd video-to-playlist
model-compose up
```

编辑器在 http://localhost:8081 打开，HTTP API 在 http://localhost:8080/api 打开。`ffmpeg`、Chrome、`deno` 等需要另外安装的内容见 `前置条件`。

## 结构

| 路径 | 内容 |
| :---: | --- |
| `model-compose.yml` | 工作流、组件、HTTP 服务器（`8080`）和静态 Web UI（`8081`） |
| `ui/index.html` | 编辑器页面 |
| `ui/src/` | 编辑器模块，负责曲目列表、预览、选色、执行渲染和 WebSocket 客户端 |
| `ui/styles/` | 编辑器样式表 |
| `ui/templates/` | 画面模板，以及编辑器和模板共同读取的画面比例、频段数、颜色角色、封面使用与否和默认颜色 |
| `ui/.output/` | 上传的文件、封面和成品视频 |
| `.output/` | 下载的音频和中间音频 |

## 概述

`render-playlist` 接收一个 `tracks` 列表，为每首曲目准备音频、渲染成片段，再拼接成一段。单首曲目的处理交给两个私有子工作流 `resolve-source` 和 `render-track`。

```text
tracks
  │
  ▼
resolve-sources        每首曲目执行 resolve-source，一次一首
  │
  ▼
attach-sources         去掉没准备好的曲目，分配 track_index
  │
  ▼
render-tracks          每首曲目执行 render-track，同时 RENDER_CONCURRENCY 首，保持顺序
  │
  ▼
check-failed-tracks    去掉渲染失败的片段，一个都没有时失败
  │
  ▼
check-track-count ─┬─► merge ────────────┬─► publish
                   └─► use-single-clip ──┘
```

- `merge` → 片段有两个以上时，用 `video-mixer` 拼接
- `use-single-clip` → 只有一个片段时原样使用
- `publish` → 通过 `result-store` 存到 `ui/.output/<task_id>.mp4`，并返回 `path` 和 `url`

### 曲目渲染

```text
check-cover ─► process-cover | skip-cover ──────────────────┐
                                                            │
normalize-audio ─► encode-audio ─► fanout-audio             │
                                   ├─► extract-spectrum ────┤
                                   │                        ▼
                                   │                  render-frames
                                   │                        │
                                   │                        ▼
                                   └───────────────────► encode
```

| 作业 | 作用 |
| :---: | --- |
| `normalize-audio` | 响度归一化。 |
| `encode-audio` | 编码为 MP3（`libmp3lame`，`192k`）。 |
| `fanout-audio` | 把同一段音频分成频谱用和封装用两路。 |
| `extract-spectrum` | 提取逐帧频谱，`band_count` 个频段，对数频率。 |
| `check-cover` | 有 `cover_image` 时用 `process-cover` 保存封面，否则走 `skip-cover`。 |
| `render-frames` | 在无头浏览器里用 HTML 模板把每一帧渲染成 JPEG。 |
| `encode` | 把画面和音频封装成 H.264 MP4。 |

## 编辑器

编辑器不下载链接，而是通过三个工作流填好默认值。渲染引用的是这些工作流返回的服务端路径，所以同一个文件不会传两次。

| 工作流 | 输入 | 作用 |
| :---: | :---: | --- |
| `resolve-link-defaults` | `url` | 从链接读取标题、艺术家和封面。 |
| `resolve-file-defaults` | `file`、`format` | 把文件留在 `ui/.output/`，并从标签里读出标题和艺术家。 |
| `resolve-cover-defaults` | `cover_image` | 保存封面，返回预览和渲染要用的路径。 |

## 登录

链接逐个下载，这样同一时间最多只有一个登录在等待。

- 先在不打开浏览器的情况下下载
- 错误信息里有 `sign in`、`--cookies`、`members only` 之类的字样 → 判定为需要已登录的会话
- 需要时用 Chrome 窗口打开这个链接并暂停运行
- 在那个窗口里登录后按 `Resume` → 只带着这个链接和登录结束页面的 cookie 重新下载
- 其他错误 → 再试一次，仍然失败的曲目会被去掉

## 模板

[`ui/templates/`](./ui/templates/) 里的模板是画面长什么样的唯一事实来源。工作流只把封面图、配色和频谱交给它们，自己完全不做像素处理。每个模板是共享同一个文件名的三个文件，这个文件名就是选中它的 `style` 值。

| 文件 | 作用 |
| :---: | --- |
| `<style>.html` | 标记 |
| `<style>.css` | 样式 |
| `<style>.js` | 每帧运行一次的绘制脚本 |

- 自带的 `style` → `minimal`、`refined`、`monochrome`、`stacked`
- 模板按五种画面比例（`16:9`、`4:3`、`1:1`、`3:4`、`9:16`）的逻辑舞台排版 → 共享运行时再把它缩放到渲染的分辨率
- 编辑器的预览跑的是同一份代码 → 真正的频谱要到渲染时才提取，所以用合成频谱顶替

### 添加模板

1. 把三个文件复制成新名字
2. 让复制出来的 `.html` 指向自己的 `.css` 和 `.js`
3. 把这个名字登记到 `model-compose.yml` 里的两处 `style` 选项
4. 把这个名字登记到按样式区分的常量 `ui/templates/band-counts.js`、`ui/templates/color-roles.js`、`ui/templates/cover-usage.js`

## 颜色

配色（`primary`、`secondary`、`accent`、`text`）只是输入，`model-compose.yml` 不会计算它。

- 每个 `tracks[]` 条目带着自己的 `colors` → 渲染原样转发拿到的值，没有时回落到 `ui/templates/track-colors.js` 里的中性默认值
- 从封面推导配色完全发生在浏览器里 → 编辑器对封面颜色做量化，给出一套可以接受也可以修改的配色
- 提交时手里的值原样发出 ∴ 渲染不自己算颜色，不会和预览不一致
- 在命令行里要自己跑一遍提取，再把结果作为 `colors` 传进去

## 响度

链接和文件的母带响度因来源而异，所以由不同来源拼起来的播放列表在每个片段边界都会跳音量。归一化用的是现成组件 `loudness-normalizer`，而且模式比数值更重要。当前设置是 `mode: lufs`、`level: -14.0`、`true_peak_ceiling: -1.0`。

| 模式 | 测量 | 额外的包 | 局限 |
| :---: | --- | :---: | --- |
| `lufs` | 整体响度（ITU-R BS.1770）而不是振幅，并把增益压在真峰值上限之下 | `pedalboard`、`pyloudnorm` | ✗。 |
| 带峰值限制的 `rms` | 振幅 | ✗，只用 numpy | 没法对齐两首曲目实际听起来有多响。 |

## 准备工作

### 前置条件

- model-compose 0.4.119 或更高版本
- `PATH` 中有 `ffmpeg` 和 `ffprobe`
- Playwright Chromium → `playwright install chromium`
- 需要登录的链接要用到 Google Chrome
- YouTube 链接需要 `PATH` 中有 `deno` 之类的 JS 运行时
- `pedalboard` 和 `pyloudnorm` → `pip install pedalboard pyloudnorm`，仅 `lufs` 模式需要，替代方案见 `响度`

### 环境配置

| 变量 | 默认值 | 说明 |
| :---: | :---: | --- |
| `RENDER_CONCURRENCY` | `2` | 同时渲染的曲目数，响度归一化会把整首解码后的曲目放在内存里，所以提高并发先耗尽的是内存而不是 CPU。 |
| `BROWSER_CHANNEL` | `chrome` | 登录时打开的浏览器（`chrome`、`msedge` 等）。 |
| `BROWSER_PROFILE` | ✗ | 保存登录状态的浏览器配置目录的绝对路径，留空时服务停止后登录状态也会丢失。 |

## 运行方式

1. 启动服务

   ```bash
   model-compose up
   ```

2. 打开编辑器 → http://localhost:8081

   - 添加曲目 → 粘贴链接，或选择音频或视频文件
   - 来源里有的标题、艺术家、封面和配色会自己填好
   - 改你想改的 → 在顶栏选好样式和输出设置 → 按 `Render`

3. 或者通过 HTTP 触发渲染

   `render-track` 是私有的，所以 `render-playlist` 是唯一公开的渲染工作流，单首曲目也要作为只有一项的 `tracks` 列表发送。

   ```bash
   curl -X POST http://localhost:8080/api/workflows/runs \
     -H 'Content-Type: application/json' \
     -d '{"workflow_id":"render-playlist","wait_for_completion":true,"output_only":true,
          "input":{"fps":30,"width":1080,"height":1920,
                   "tracks":[{"url":"https://www.youtube.com/watch?v=...",
                              "title":"Track Title","artist":"Artist Name"},
                             {"audio_path":"/path/to/track.mp3"}]}}'
   ```

   | 字段 | 位置 | 说明 |
   | :---: | :---: | --- |
   | `url` | `tracks[]` | yt-dlp 支持的网站的链接，没有 `audio_path` 时必填。 |
   | `audio_path` | `tracks[]` | 服务端直接打开的音频或视频文件路径。 |
   | `title`、`artist` | `tracks[]` | 可选，默认值 `Untitled`、`Unknown Artist`。 |
   | `cover_image` | `tracks[]` | 可选，是文件系统路径而不是 URL，省略时在没有封面图的情况下渲染。 |
   | `colors` | `tracks[]` | 可选，该曲目的配色。 |
   | `style` | `input` | 可选，模板的文件名，默认值 `minimal`。 |
   | `fps` | `input` | 可选，`24`、`30`、`60` 之一，默认值 `30`。 |
   | `width`、`height` | `input` | 可选，默认值 `1280`、`720`。 |
   | `band_count` | `input` | 可选，频谱的频段数，默认值 `18`。 |

   - 响应 → 成品视频的 `path` 和提供它的 `url`
   - 遇到需要已登录会话的链接 → 任务会暂停，所以关掉 `wait_for_completion` 来运行，登录后向 `POST /api/tasks/<task_id>/resume` 发送 `{}` 或 `{"answer":{"<interrupt id>":...}}` 继续

## 注意事项

- 请遵守各网站的使用条款，只使用你拥有权利的音频、视频和封面
- 上传的文件、封面和视频存到 `ui/.output/`，好让编辑器通过 HTTP 提供它们，下载的音频和中间音频存到 `.output/`
- `ui/.output/` 和 `.output/` 都在 `.gitignore` 里
