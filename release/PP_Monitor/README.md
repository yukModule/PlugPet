# PP_Monitor — 测试发布版

右键托盘图标，勾选「开机自启」即可随当前 Windows 用户登录启动，再次点击取消。默认关闭。移动发布目录前先取消勾选，再从新位置启用。升级前请退出旧监视器，保留配置和插件。

在同一 Windows 会话和账户下，以相同权限启动 WebUI 与 Monitor。在 WebUI 选择「共享连接」共用串口。烧录前请断开 WebUI 并从托盘退出 Monitor。

新版 WebUI 在「插件管理 → 响应连线」中自动扫描 M_patch 和 R_patch。将可信的 x64 ABI v4 插件放到对应目录，空闲页面约 4 秒内会显示新节点。勾选插件并按需连线，再点「保存全部修改」。旧连线的模式不再匹配时，可点「改用」选择插件当前的输出。无需重新编译 PlugPet.exe 或 PP_Assistant.html。

每个插件独立一个目录，DLL 与 `<name>_config.json` 放在一起：

```
release/PP_Monitor/
  PP_Monitor.exe
  config.json                       分析周期/冷却/模式绑定
  M_patch/
    type/
      m_type.dll                打字监控
      type_config.json
    music/
      m_music.dll                   听音乐监控
      music_config.json
    watching/
      m_watching.dll                全屏播放识别
      watching_config.json
  R_patch/
    letter_rain/
      letter_rain.dll               打字字母雨
      letter_rain_config.json
    coin_rain/
      coin_rain.dll                 金币字母雨
      coin_rain_config.json
    response/
      response.dll                  激活、延时与退出响应
      response_config.json
```

宿主优先读取 **DLL 同目录** 的 `<name>_config.json`，其次才是 `PP_Monitor.exe`
同目录（兼容旧结构）。

## 运行

```bat
cd release\PP_Monitor
PP_Monitor.exe                  :: 托盘静默常驻；右键 重载/开机自启/退出，双击显示日志窗口
PP_Monitor.exe --console        :: 保持控制台可见（调试，Ctrl+C 退出）
PP_Monitor.exe --plugin-selftest
PP_Monitor.exe --demo HELLO     :: 真机联调：注入按键
PP_Monitor.exe --demo-watch     :: 真机联调：强制全屏观影 → 金币雨
```

双击 `PP_Monitor.exe` 不会弹出控制台，只在通知区域（任务栏隐藏区）显示右下角带摄像机标记的独立图标。双击图标可显示黑底等宽字体的日志窗口，内容
包含从启动开始的完整日志。**点 X 只隐藏窗口，程序继续在托盘运行**；退出
必须使用右键托盘图标 →「退出」。同一时间只运行一个常驻实例。

## 行为

- 每 `analysis_interval_ms`（5s）所有 M 插件并行分析一次：
  - `type` 仅报告 typing 概率；
  - `music` 默认识别 MusicBee 播放，后台也生效，默认 70 分。未连线时只在「Monitor 终端」显示评分。
  - `watching` 识别前台全屏播放器。浏览器和其它全屏应用通过 Windows 媒体会话的播放状态与标题匹配，支持副屏。
- 宿主取概率最高（≥ 50）的模式，启用绑定 R，然后进入该 M 的
  `cooldown_ms`（10s）冷却；冷却期间 R 继续执行。
- 当前绑定：

```json
"bindings": {
  "typing":   [ "typewriter" ],
  "watching": [ "coin_rain" ],
  "music": [ "coin_rain" ],
  "always": []
}
```

- 打字 → Typewriter 在顶部显示三行文字。打字监控连线进入时依次发送 `ul:all` 和 `sa:7,0,0,,0,,,0,0`。在「响应连线」编辑进入及退出动作。
- 听音乐和全屏观影分别连到金币雨。全屏观影还会执行原有的动画 5 指令。音乐未连接通用响应，播放音乐不会发送通用响应的进入、延时或退出指令。
- 金币雨和通用响应都可连接任意 M 输出。勾选插件只允许宿主加载它，响应由已保存的连线决定。勾选「常驻」的 R 插件会独立运行。
- 金币默认 `slot_count=16`、`spawn_interval_ms=500`；屏幕卡顿时继续调大
  `spawn_interval_ms` 或调小 `slot_count`（都在 `coin_rain_config.json`）。
- 冷却后没有模式达标时，是否保留原响应取决于上一个 M 的 `persist` 设置。

## 自检

```bat
PP_Monitor.exe --plugin-selftest
```

期望包含：

```
[plugins] M:type ... / M:watching ... / R:letter_rain ... / R:coin_rain ...
[analysis] winner M:type mode=typing prob=91 -> switch cooldown=10000ms
[analysis] no mode >= 50 (best -1), stop current R
[analysis] winner M:watching mode=watching prob=60 -> switch cooldown=10000ms
[plugin-selftest] M=2 R=2 bindings=2 captured=10 letter=1 coin=6 kill=3
plugin-selftest: PASS
```

## 修改

- 改 `config.json` 或插件目录内的 `*_config.json`：运行中 2 秒内自动重载；
- 改插件源码：在仓库根目录运行 `build_release.bat` 重新装配；
- 串口被 UartAssist 等占用时宿主打印 `cannot open` 并继续运行。
