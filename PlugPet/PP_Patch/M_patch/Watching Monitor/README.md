# 全屏观影监控

每个分析周期检查各显示器上可见的全屏窗口。副屏上的视频可以继续触发观影，键盘焦点可留在主屏。插件只上报一次，取匹配窗口的最高分。

| 条件 | 分数 |
|---|---|
| 前台全屏播放器（`watch_exe`） | `prob_player`，默认 95 |
| 全屏浏览器（`browser_exe`）与正在播放的系统媒体会话匹配 | `prob_browser`，默认 80 |
| 其他全屏程序与正在播放的系统媒体会话匹配 | `prob_fullscreen`，默认 60 |

窗口客户区要覆盖整块屏幕（容差 2 像素），且屏幕中心可见。浏览器进程、窗口标题和 Windows 媒体会话的应用与曲名或视频标题要匹配，会话状态需为播放中。只在本机内存比对标题，插件不记录标题。进程同时位于两份名单时按浏览器处理。

普通网页按 F11 或暂停播放本身不会触发。网页未提供系统媒体会话、播放标题与窗口标题不一致，或其他窗口遮住屏幕中心时可能漏判。Edge 可能把视频标成音乐，插件不按媒体类型过滤。因此全屏音频页面、全屏网页中的小视频或同名标签页也可能命中。

## 配置（`watching_config.json`）

| 键 | 默认 | 说明 |
|---|---|---|
| `prob_player` | 95 | 播放器全屏 |
| `prob_browser` | 80 | 浏览器全屏且匹配播放会话 |
| `prob_fullscreen` | 60 | 其它全屏窗口且匹配播放会话 |
| `watch_exe` | vlc/potplayer/mpc/mpv | 逗号或分号分隔 |
| `browser_exe` | chrome/edge/firefox/iexplore/brave/opera | 逗号或分号分隔 |

修改 **`m_watching.dll` 同目录**的 `watching_config.json`
（发布版 `release/PP_Monitor/M_patch/watching/`，开发版 `PlugPet/PP_Patch/M_patch/Watching Monitor/`）
后宿主 2 秒内热重载（调用插件的 `reconfigure`）。

## 绑定

```json
"bindings": {
  "watching": [ "coin_rain" ]
}
```

识别到全屏观影后启用 Coin Rain（金币字母雨）。离开全屏或暂停后，若冷却结束时没有新模式胜出，`persist=true` 会保留上次响应，`persist=false` 则停止响应。

## 构建

```bat
cd PlugPet\PP_Patch\M_patch\Watching Monitor
make SHELL=cmd.exe
make SHELL=cmd.exe test
```

构建输出 `m_watching.dll`。测试通过后可运行 `watching_test.exe --live`，检查当前桌面的显示器数量、观影分数和耗时。
