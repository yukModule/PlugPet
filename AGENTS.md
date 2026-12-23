# PlugPet 开发指南

PlugPet 是 ESP32-S3 插件化电子桌宠。Windows 上的 M 插件识别行为，PC_Monitor 按概率选择模式并启用绑定的 R 插件。R 插件通过串口发送指令，设备从 TF 卡加载资源，用 LVGL 在 240×240 的 ST7789 屏幕上显示。设备也可以独立响应开机和触摸事件。

本文件维护项目的开发约定，`CLAUDE.md` 只引用本文件。接手时先看 [README.md](README.md)、[CHANGELOG.md](CHANGELOG.md) 和相关模块的 README。文档有出入时，用当前源码、构建脚本和实际发布配置核对。历史测试结果不能代替本次验证。

## 按任务定位源码

| 要改什么 | 从哪里开始 |
| --- | --- |
| WebUI 画布、导航、工程与导出 | [PC_Assistant_WebUI](PlugPet/PC_Assistant_WebUI/README.md) 是首选上位机。Vue 3 + TypeScript + Vite。看 `src/App.vue`、`project.ts`、`geometry.ts`、`drafts.ts` |
| 设备工作区、触摸、素材 | WebUI 的 `src/Workspace.vue`、`workspace.ts`、`touch.ts`、`Media.vue`、`media.ts` |
| 插件连线、本机服务、共享串口 | WebUI 的 `src/Monitor.vue`、`Graph.vue`、`bridge.ts`，后端 `Host.cs`、`bridge.c`，共享实现 [shared/serial_bus.h](shared/serial_bus.h) |
| 行为识别与响应调度 | [PC_Monitor](PlugPet/PC_Monitor/README.md) 的 `main.cpp` 管托盘、生命周期和自检，`src/keyboard.cpp` 管键盘，`src/plugin_host.cpp` 管调度，`src/serial_win.cpp` 管串口 |
| 新增或调整 DLL | [PC_Patch](PlugPet/PC_Patch/README.md) 的 `M_patch/`、`R_patch/`，示例在 `devkit/`，接口在 [plugin_api.h](PlugPet/PC_Patch/include/plugin_api.h) |
| 固件、协议、显示、触摸 | [ESP_drive](PlugPet/ESP_drive/README.md) 的 [main/main.c](PlugPet/ESP_drive/main/main.c)，引脚见 [board_pins.h](PlugPet/ESP_drive/main/board_pins.h)，指令表见 [功能指令表](document/功能指令表.xlsx) |
| 旧版原生上位机 | [PC_Assistant](PlugPet/PC_Assistant/README.md) 使用 LCUI 3.0。业务代码在 `app/`，重点看 `config_io.c`、`esp_link.c`、`moncfg.c`、`uipreview.cpp` |
| 发布、资源、外壳 | [release](release/README.md) 是运行包。`assets/` 存素材，`utils/` 有 GIF 拆帧、精灵表切片和 ESPIMG 转换工具，`shell/` 只存模型，[装配说明](document/shell/README.md) 和铜箔模板在 `document/shell/`，本地建模脚本在 `temp/shell/` |

## Windows 构建与验证

下表命令按 `cmd.exe` 写法列出。PowerShell 中运行当前目录的批处理或程序时加 `.\`。按改动范围选择验证步骤。

| 工作目录 | 操作 |
| --- | --- |
| `PlugPet/PC_Assistant_WebUI/` | 使用 Node.js 24。首次安装运行 `npm ci`，开发用 `npm run dev`，测试用 `npm test`，类型检查和打包用 `npm run build` |
| `PlugPet/PC_Assistant_WebUI/` | `build_host.bat` 用 x64 MinGW-w64 和 .NET Framework 4.x 编译器构建 `PlugPetBus.dll`、`PlugPetWeb.exe`。Windows 的 `tests/host.mjs` 会从根目录的 `release/` 复制宿主、HTML 和插件配置，先确保这些产物已更新 |
| 根目录 | `build_release.bat` 使用 MinGW-w64、GNU Make 和 .NET Framework 编译器构建五个插件、Monitor 和 WebUI 宿主。可传入独立输出目录。已有监控配置、插件参数及 `sdcard/` 会保留 |
| `PlugPet/PC_Monitor/` 或单个插件源码目录 | `make SHELL=cmd.exe`，若安装的是 MinGW Make 则用 `mingw32-make SHELL=cmd.exe` |
| `release/PC_Monitor/` | `PC_Monitor.exe --selftest` 检查按键，`PC_Monitor.exe --plugin-selftest` 离线检查插件。调试日志用 `--console` |
| `PlugPet/PC_Assistant/` | `build.bat` 构建旧版助手。维护 LCUI 时保留本地的文本选区、鼠标离窗和重绘修复 |
| `PlugPet/ESP_drive/` | PlatformIO 用 `pio run -e esp32s3_n16r8`。原生 ESP-IDF 在已初始化的命令提示符中运行 `build.bat`，环境检查见 `idf-run.bat`。修改 `sdkconfig.defaults` 后核对实际生效的 `sdkconfig` |

**发布顺序**：前端改动先在 WebUI 目录执行 `npm run build`，再按需运行根目录 [build_release.bat](build_release.bat)。前者通过 `publish.mjs` 更新两个目录下的 `PC_Assistant.html`，后者只复制现有 HTML。直接改生成的 HTML 会在下次构建时丢失。固件独立构建，`release\PlugPetFlash.exe --stage` 只整理固件镜像。

## 上位机与插件

- 发布入口是 [Start_WebUI.bat](release/Start_WebUI.bat)，本机访问 http://127.0.0.1:8765/ 。脚本默认绑定所有网卡，页面无登录验证。仅本机使用可设 `WEBUI_HOST=127.0.0.1`。保留 `/bridge` 的回环地址、Host、Origin 和请求头校验。离线 HTML 可编辑，插件管理和共享串口依赖本机服务。
- WebUI 与 Monitor 在同账户、同会话、同权限下共享串口。先断开旧版助手。共享连接限一个页面，回包广播且没有请求编号，避免并发发送同类请求。Web Serial 直连独占端口。关闭 WebUI 后 Monitor 可继续运行，关闭日志窗口只会隐藏窗口。
- WebUI 主控制连接保持单通道（USB 或 Wi-Fi），用于配置和终端以避免回包冲突；「无线投屏」另有独立 Wi-Fi 目标，USB 连接可保持不断开，投屏仍直接走设备 Wi-Fi。不要为了投屏切换或释放主连接。
- 更新流程：`releases.ts` 只缓存查询，`updateSelection.ts` 统一选通道版本（预览通道同号优先正式版），`webUpdate.ts` 负责 WebUI 检查/预下载/空闲应用，`Network.vue` 负责固件自动比对/拉取/UART 空闲 OTA。`Host.cs` 的 `webUpdate` 用 `prepare/poll` 把页面留在内存 staging，只有 `apply`（以及旧 `start`）在无串口租约、无烧录、无后台投屏时原子替换并保留 `.bak`；45 秒内新页面未 `ready` 自动回滚。修改更新动作或页面协议必须递增 `hostApi`（当前 2），并重建 `PlugPetWeb.exe`、`PC_Assistant.html` 和 manifest。
- 运行时读 [release/PC_Monitor/config.json](release/PC_Monitor/config.json)。当前配置格式 v3，DLL 接口为 ABI v4，导出 `plugin_get_api()`。宿主程序名为 `PC_Monitor.exe`。新增插件时同步检查配置、manifest 端口和发布脚本。
- M 插件 `activity`、`watching` 默认每 5 秒并行分析，最高概率达到 50 时按模式启用 R，按胜出 M 的冷却时间暂停分析。冷却期间 R 继续运行。冷却后无模式达标时检查 `persist` 和 `always`。有 `links` 时优先匹配监控插件与模式，检查 `behaviors` 中启用前的指令、延时和等待回包。
- R 插件有 `letter_rain`、`coin_rain` 和通用响应 `response`。简单的打字动画切换可配置 `enter`、`after`、`delay_ms`、`exit`。各插件只清理自己创建的 `ml` 槽位。键盘回调保持短小，串口发送走队列，避免在钩子里阻塞。
- 插件参数优先使用 DLL 同目录的 `<name>_config.json`。通常约 2 秒热重载，`hidden_start` 只在启动时读取。保存时保留已有设置及未编辑字段，避免覆盖用户配置。

## 设备、资源与协议

- ESP32-S3 N16R8，16 MiB Flash、8 MiB Octal PSRAM，LVGL 8.4。SPI 屏 SCLK/MOSI/CS/DC/RST/BL 对应 GPIO 12/11/10/9/8/3。四位 SDMMC 的 CLK/CMD/D0/D1/D2/D3 对应 15/16/17/18/21/14。左、中、右电容键接 4/5/6，开机校准时松手。
- [release/sdcard/config.txt](release/sdcard/config.txt) 是发布工作副本，也是本地 PC 的 sdcard 母本。将 `release/sdcard/` 内的内容放到 FAT32 TF 卡根目录。资源路径相对卡根目录，编号取自配置段。动画 0–15，静态图和界面各 0–7。保留用户资源，挂载失败时不要自动格式化。
- **本地 sdcard 同步**：每次制作素材、整理资源或调整配置后，除了写入设备，还必须把最终文件和配置按相同相对路径同步到本地 `release/sdcard/`（包括新增素材以及修改、删除后的目录状态）。不要只保存在浏览器草稿、临时目录、设备或 Wi-Fi 上传结果里。这样用户既可以把 `release/sdcard/` 全部内容直接拷到 TF 卡根目录，也可以在工作区选择这些素材通过 Wi-Fi 写卡。不得用旧模板或构建产物覆盖用户已有的资源修改。
- UART0 使用 115200 8N1，调试建议以 LF 结尾。保留固定命令即时识别及静默提交机制，见 `line_ready_short()` 和 `input_task()`。握手 `cn:esp` → `bk:esp`。查询用 `cn:touch`、`cn:ram`、`sa:list`。
- `sa:<编号>` 播动画，完整字段为 `sa:index,x,y,m,times,stop,clean,back[,ov]`，省略中间参数时保留逗号。`su:<编号>` 显示界面，扩展为 `su:index[,lv[,ov[,x,y]]]`；`pl:img,<编号>` 预载图片，完整 7 个参数可即时定位/缩放/镜像/叠加显示。`ml:c`、`ml:k` 管理动态组件，`pl`、`ul` 管理缓存，`sr` 重读配置并重建资源；叠加与旧格式兼容规则见下方“资源显示指令”。
- 配套固件支持 `cfg:read` 回读配置、`cfg:begin/data/end` 分块写入配置、`cfg:web` 增量写入界面 TXT。保留备份、版本冲突检查、CRC32 和回读校验。超时后先回读。动画帧、图片、字体通过读卡器复制。历史 `DL_SD` 二进制上传流程已停用。
- `[event]` 共 13 个事件，`ev:0..11` 按左、中、右分组，每组依次为 U、D、B、O，`ev:12` 为 `upSD`。每个事件最多 4 条动作，每条最多 80 字节。D 按下，U 抬起，B 等抬起且 D/U 的回包均完成后执行，O 在 B 完成后收尾。当前界面组件先于全局触摸事件响应。

## 固件修改注意事项

- 从 `app_main()` 跟踪初始化。串口和触摸任务向 `s_cmd_queue` 投递命令，`render_task()` 中的 `sys_cmd_apply()` 负责应用。运行时 LVGL 控件、播放状态和缓存由渲染任务管理。卸载界面后检查 RTC 注册表，避免保留已释放的控件指针。
- 保持整帧 DMA 缓冲和异步刷屏完成同步。当前 16 位色开启 `LV_COLOR_16_SWAP`，ESPIMG 的 RGB565 已按面板字节序保存，不要再次交换。保持屏幕不透明，透明素材用独立 alpha 通道。
- PSRAM 动画缓存预算 6 MiB，优先淘汰非常驻、非当前播放的缓存。释放前解除 LVGL 引用。保持 `anim_load_pump()` 分片预加载，播放时复用内存帧。`[always]` 资源受保护，`ul:all` 还会清除所有动态组件。
- **长动画播放**：WebUI 的 `src/media.ts` 和固件都允许最多 999 帧。不超过 64 帧且能放入动画缓存预算一半的动画会整段缓存；超过 64 帧或超出预算时只缓存首帧，其余帧用两块 PSRAM 缓冲流式读取，镜像在解码时应用。FAT32 TF 卡上的流式路径用一次目录索引和 FAT 连续簇映射，以 32 KB 内部 DMA 缓冲直读扇区，CRC32 用 `esp_rom_crc32_le`，首帧也走该路径；映射失败回退 VFS。排查卡顿时检查首帧后的缺帧/CRC 日志、TF 读取速度和帧间隔，并用实机 90 帧/240×240 场景验收。
- **实时信号**：画布 `label` / `button` / `bar` / `arc` 可设 `signal=clock|cpu|ram|psram|flash|wifi`；`bar` / `arc` 用 0–100 百分比，文字和按钮用 `text` 模板（`{value}`、`{name}`）或时钟 `strftime` 格式，导入旧 `rtc=1` 转为 `clock`。信号定义集中在 `PC_Assistant_WebUI/src/signals.ts`，固件控件解析与刷新位于 `ESP_drive/main/main.c`，CPU 依赖 FreeRTOS 运行时间统计；新增信号须同步两端、文档和往返测试，并升级 `PlugPet/VERSION` 及发布清单。
- **控件变换**：UI 段 `rotate=0..359`、`mirror=x|y|xy` 是单控件变换，绕图层名义框中心、先镜像再顺时针旋转，与系统屏幕旋转/镜像及动画素材镜像无关。WebUI 的 `Layer` 始终保存默认 `rotate:0, mirror:""`，导出只写非默认值；固件 `ui_part_t` 只保留按需分配的内部小结构 `ui_view_t *view`，其中保存隐藏原控件 `source`、实际显示的 `lv_img` 快照和 PSRAM 像素。实时信号仍写入 `source`，随后由 `ui_transforms_refresh()` 重拍，`ml` 移动/销毁和释放路径要同时处理两对象及像素。信号注册表也按需从 PSRAM 分配，避免压缩启动时的内部 RAM 导致 HTTP 服务无法创建。改解析或渲染时须补前端往返、非法值测试与真机各角度/镜像/动态信号验证，并升级两端版本。
- **资源显示指令**：工作区 `src/commands.ts` 是动画 `sa`、图片 `pl:img`、界面 `su`、清除 `clr:ui|anim|img|all` 参数表单与原始文本之间的唯一转换点，`tests/commands.mjs` 覆盖往返和边界。规范输出显式带叠加位 `ov`：`sa:id,x,y,mirror,loops,stop,clean,back,ov`、`pl:img,id,x,y,w,h,mirror,ov`、`su:id,level,ov,x,y`；解析仍兼容旧的 `sa`、无 `ov` 的 `su:id[,level]`、预载 `pl:img,id`，未知字段不截断。`clr` 是固定/参数命令，只隐藏指定显示层，不释放缓存、不改画面位置、不删除动态组件。固件由 `handle_sa_fields`、`handle_res_cmd`、`handle_su` 解析，`SYS_CMD_SHOW_UI` 传位置/叠加；`ov=1` 保留其它层并置顶，`ov=0` 替换整屏，动画叠加用独立 PSRAM 整屏冻结快照作为背景，图片/界面叠加保留运行动画。`composition_clear` 负责停止动画、隐藏界面/图片和叠加快照；注意旧命令不可改变其历史图层行为，输入非法时不能先改画面。改显示协议须同步前端预览、固件、README/CHANGELOG 和双端版本。
- **无线投屏显示**：无线投屏不提供叠加显示，投屏时暂时遮住桌宠，停止或断线后恢复；背景抠色只负责透明，透明区域在设备上按黑色合成。浏览器（`Cast.vue`）和 Windows 后台（`BackgroundCast.cs`）两条编码路径只在开启抠色时用 `chroma.ts` 生成 PPA0 和四级掩码，未抠色发送普通 JPEG。`network.c` 的 `network_cast` 只接受普通 JPEG / PPA0，不再解析或合成 PPA1，也不传入桌面帧。不要恢复叠加选项或全不透明掩码传输；工作区指令编辑器的画面叠加是另一套 `sa` / `su` / `pl:img` 显存层功能，不受此条影响。
- **工作区实际素材预览**：`Workspace.vue` 将已加载素材目录中的 `espimg` / 图片 / 动画帧传给 `UiPreview.vue`，`uiScene.ts` 是解析描述型 UI 的纯函数层；界面必须按真实布局、透明度、缩放、镜像与控件属性绘制，动态时钟和信号只能标为示意值。不能退回“名称占位卡片”代替已加载的界面或图片；缺失项要列出并继续绘制其它内容。`tests/uiScene.mjs` 与 `tests/commands.mjs` 分别覆盖渲染算法和指令往返，改预览时同步更新 WebUI README / CHANGELOG。

## 联调与交付

1. 固件联调前用 `pio device list` 核对实际端口。烧录前断开上位机并退出 Monitor，保留用户的 `Tools/UartAssist.exe`。原生构建可用 `PlugPet\ESP_drive\flash.bat COM7`，发布包用 `release\PlugPetFlash.exe COM7`，将示例端口换成目标端口。
2. 真机按 [项目检查](document/项目检查.md) 验收。确认 TF 卡挂载、握手和触摸读数，再用 `sa:list` 核对帧数，播放有效编号，检查界面、触摸及打字后恢复待机的行为。
3. 改动跨端协议时同步核对固件解析、WebUI、原生助手与相关插件。区分已执行的离线测试和实机验证，列出未验证的硬件行为。维护 Windows 批处理时保留既有 ASCII 和 CRLF 格式。
