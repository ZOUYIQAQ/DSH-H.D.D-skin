# 皮肤兼容性回归验证

测试在独立的无头 Chromium 中加载 `lib/client.js`，使用包含真实组件类名的最小页面结构，验证球体、原标题隐藏、角色卡、内置头像、发送按钮、背景透明及英文标题宽度；离开空会话页后，球体应隐藏。分别覆盖原版组件类名和 DSH 0.2.2-rc.5 的组件类名。

测试不连接 DSH、不读取账号、不发送消息或告警。它验证选择器与渲染结果，不替代完整 DSH 窗口验收，也不覆盖可选视频壁纸服务或开关动画。

在隔离的 Python 环境中安装 Playwright 后运行：

```sh
python -m venv .venv
.venv/bin/python -m pip install 'playwright>=1.50,<2'
.venv/bin/python -m playwright install chromium
.venv/bin/python tests/test_compat.py
```

也可设置 `FAIRY_TEST_BROWSER` 为本机 Chrome 可执行文件路径，复用已有浏览器；测试仍使用独立的临时配置，不接管日常 Chrome。
