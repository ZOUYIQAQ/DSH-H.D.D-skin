# media/ · 皮肤素材槽位

这两个文件都由**路径直读**，不内联 base64；缺文件不报错，按下面的回落走。

| 文件 | 用途 | 缺失时 |
|---|---|---|
| `boot-intro.mp4` | H.D.D 入场片头。有就播，超过 3 秒截断，最短按片长播完 | 回落内置动画（圆环 / 网格 / 扫描线） |
| `fairy-line.wav` | 启动台词原声（「系统启动完成，我是……，你好，主人。」） | 浏览器 TTS 合成 |

- 支持格式：mp4 建议 H.264 + AAC；wav 建议 44.1kHz 16-bit 单声道。片头默认静音播放，声音只走台词 wav。
- 现在的 `fairy-line.wav` 是 **SAPI 合成的占位**（Microsoft Huihui，2.86s），等看门狗找到原声片段后直接覆盖同名文件即可，不用改代码、不用重启（客户端每次进场都重新探活）。
- 查找目录顺序：`FAIRY_SKIN_MEDIA` 环境变量 → 插件目录 `media/` → `E:\AI成图实践\Fairy\dsh-skin\media`。
- 路由：`GET/HEAD /fairy-skin/media/boot-intro.mp4`、`/fairy-skin/media/fairy-line.wav`（支持 Range，206；文件不在 404）。
