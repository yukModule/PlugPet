# PlugPet — 插件化 ESP32 电子桌宠

> 本项目在开发与 README 编写过程中使用了 AI 辅助。

PlugPet 是基于 ESP32 的电子桌宠，能对用户的打字、观影、听音等行为做出响应。动画资源与 UI 全部由设备从 TF 卡读取加载，监控与响应程序均采用插件化设计。

![1798529844383](image/README/1798529844383.jpg)

---


| 我想做什么                 | 从哪里开始                                                                       |
| -------------------------- | -------------------------------------------------------------------------------- |
| 组装、烧录与点亮第一块屏幕 | [接线与烧录](#快速上手)                                                           |
| 直接使用 Windows 发布包    | [发布目录说明](release/README.md) · [网络与 OTA](release/NETWORK.md)              |
| 用 WebUI 制作素材并播放    | [WebUI 使用说明](PlugPet/PP_Assistant/README.md)                                  |
| 查看固件配置与串口指令     | [固件说明](PlugPet/PP_drive/README.md) · [指令表](document/功能指令表.xlsx)       |
| 编写或调整插件             | [插件开发](PlugPet/PP_Patch/README.md) · [宿主配置](PlugPet/PP_Monitor/README.md) |
| 3D 打印外壳与装配          | [外壳说明](document/shell/README.md)                                              |
| 构建与实机验收             | [项目检查](document/项目检查.md) · [更新日志](CHANGELOG.md)                       |

## 快速上手

### 1. 开发板和接线

使用 **ESP32-S3 N16R8**、FAT32 TF 卡和 WLK1501SPI-8P 240×240 SPI 屏。断电接线，开发板可用 USB 供电，屏幕和卡座取 3.3 V，所有 GND 共地。表中为开发板丝印 GPIO 号；完整的引脚定义见 [board_pins.h](PlugPet/PP_drive/main/board_pins.h)。

**ST7789 屏幕**

| 屏幕引脚   | GPIO      | 用途                 |
| ---------- | --------- | -------------------- |
| SCL / SCK  | 12        | SPI 时钟             |
| SDA / MOSI | 11        | SPI 数据             |
| CS         | 10        | SPI 片选，低电平有效 |
| DC         | 9         | 指令与数据选择       |
| RES / RST  | 8         | 屏幕复位             |
| BL / BLK   | 3         | 背光使能，高电平点亮 |
| VCC / GND  | 3V3 / GND | 供电                 |

WLK1501 在 3.3 V 供电时 U3 不装、J1 短接（屏幕模块上的供电选择焊盘），选供电方式前先核对模块版本。

**触摸电极**

| 触摸电极     | GPIO                      |
| ------------ | ------------------------- |
| 左 / 中 / 右 | 4 / 5 / 6（T4 / T5 / T6） |

每个输入接一片独立电极（如外壳内侧铜箔），开机校准时先松手。飞线尽量短，避开屏幕时钟、SD 时钟与天线。

**TF 卡（4 位 SDMMC）**

| 信号        | GPIO      |
| ----------- | --------- |
| CLK / CMD   | 15 / 16   |
| DAT0 / DAT1 | 17 / 18   |
| DAT2 / DAT3 | 21 / 14   |
| VDD / GND   | 3V3 / GND |

CMD 和 DAT0–DAT3 各用约 10 kΩ 上拉到 3V3，卡座已带上拉时可沿用（[Espressif 上拉说明](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-reference/peripherals/sd_pullup_requirements.html)）。

**USB 转串口**：板载 CH340N、CP210x 等芯片时直接用数据线接对应 USB 口，DevKitC-1 双 USB 口选标注 **UART** 的口。外置适配器须为 3.3 V 逻辑电平，单独供电时只接 TXD→GPIO44、RXD→GPIO43、GND。固件经 **UART0、115200 8N1** 与 PC 通信。

### 2. Windows 烧录

**免安装（发布包）**：解压发布包，关闭占用串口的串口助手、监视器或上位机连接，双击 `release/PlugPetFlash.exe` 选择模式与串口。程序内置 Python、esptool 和镜像。

```bat
release\PlugPetFlash.exe COM7
release\PlugPetFlash.exe COM7 115200
release\PlugPetFlash.exe --stage    :: 只从 PP_drive 构建目录刷新 PP_Firmware
```

默认烧录随包镜像；完整刷写会重置 OTA 槽位，保留 TF 卡和 `petdata`。旧单分区设备须先经 USB 刷入完整包，后续 OTA 只选 `release/PP_Firmware/firmware.bin`。详见 [发布目录说明](release/README.md) 与 [网络与 OTA](release/NETWORK.md)。

**从源码（PlatformIO）**：用 VS Code PlatformIO 打开 `PlugPet/PP_drive/`，在 `esp32s3_n16r8` 环境依次执行 Build → Upload → Monitor，或在终端运行：

```powershell
pio device list
pio run -e esp32s3_n16r8
pio run -e esp32s3_n16r8 -t upload --upload-port COM7
pio device monitor -e esp32s3_n16r8 --port COM7 --echo --eol LF
```

停在 `Connecting…` 时可按住 **BOOT** 轻按 **RESET/EN** 再松开（下载时 GPIO46 悬空或接地）；无 COM 口先排查数据线、USB 口与驱动。编译报 `No module named 'idf_component_manager'` 见 [PlatformIO 常见错误](PlugPet/PP_drive/README.md#windows-首次配置缺少组件管理器)，原生 ESP-IDF 见 [固件目录批处理](PlugPet/PP_drive/README.md#原生-esp-idf)。

### 3. 准备 TF 卡

将 `release/sdcard/` 全部内容复制到 FAT32 TF 卡根目录（应为 `config.txt`、`anim/`、`ui/`、`img/`、`fonts/`、`sys/`），安全弹出后断电插卡上电。`release/sdcard/` 同时是 WebUI 的本地母本，制作素材后须同步回该目录。

在 WebUI「串口终端」或独立串口终端（先断开上位机，115200 8N1、行尾 LF）验证：

| 指令         | 预期                   |
| ------------ | ---------------------- |
| `cn:esp`   | 回复`bk:esp`         |
| `cn:touch` | 回复三路基线与按下状态 |
| `sa:list`  | 列出已加载动画与帧数   |
| `sa:0`     | 播放示例动画 0         |

串口正常但屏幕仍黑时，检查 3V3、GND、BL 和 CS；长杜邦线可缩短 SPI 走线，或把 `board_pins.h` 中屏幕时钟从 80 MHz 降到 40 MHz 重试。

### 4. 打开 PlugPet 上位机程序

双击 `release/Start_WebUI.bat`（或 `release/PlugPet.exe` 托盘统一管理），本机访问 http://127.0.0.1:8765/ 。默认监听所有网卡、页面无登录，仅本机使用可设 `WEBUI_HOST=127.0.0.1`。详细流程见 [发布目录说明](release/README.md) 与 [WebUI 说明](PlugPet/PP_Assistant/README.md)。

1. 「连接设备」选择 COM 口并「共享连接」；旧版上位机需先断开，Monitor 可保留。
2. 「工作区」读取或编辑配置；UART 只传文本，新增动画和图片经读卡器、Wi-Fi 写卡或素材制作同步。
3. 「插件管理」启动 PP_Monitor，设置识别/响应插件、参数与连线。关闭 WebUI 后 Monitor 仍可独立运行。

共享串口要求 PlugPet 与 PP_Monitor 同账户、同会话、同权限，且只允许一个页面；烧录前断开 WebUI 并退出 Monitor。Monitor 常用命令：

```bat
PP_Monitor.exe                  :: 默认自动扫描 COM 口并握手
PP_Monitor.exe --console        :: 保留真实控制台的调试模式
PP_Monitor.exe --plugin-selftest
PP_Monitor.exe --demo HELLO     :: 测试打字模式
PP_Monitor.exe --demo-watch     :: 测试观影模式
```

常驻启动只在托盘显示摄像机图标：双击打开日志窗口，点 X 仅隐藏窗口，右键可重载或退出。`config.json` 中 `"hidden_start": true` 为全隐藏启动（无托盘和窗口，仅任务管理器可结束，仅启动时读取），启动时会关闭同路径旧实例。

## 插件化架构

```
Windows：全局键盘钩子 / 前台窗口 / 全屏检测 / 空闲时间
   └─ PP_Monitor 宿主
        ├─ M 插件（监控型，并行分析）  type、watching、music
        ├─ 概率仲裁（最高且 ≥ 阈值）+ 冷却
        └─ R 插件（执行型）            typewriter、letter_rain、coin_rain、response
                │ UART 115200 8N1（cn:esp 握手）
ESP32-S3：PP_drive 固件
   指令 sa / su / pl / ml / ev / clr …，资源来自 TF 卡 config.txt + anim/ + ui/
   LVGL 8.4 + ST7789 240×240
```

- **M 插件**常驻，按 `analysis_interval_ms`（默认 5 s）并行分析，用 `report_probability()` 报告各模式概率。
- **R 插件**仅在绑定模式胜出时启用并保持到冷却结束，期间继续运行；冷却后无新模式达标时按 `persist` / `always` 决定去留。
- 插件是导出 `plugin_get_api()` 的 DLL，ABI v4，接口见 [plugin_api.h](PlugPet/PP_Patch/include/plugin_api.h)；一个模式口只连一个 R，一个 R 可被多个 M 连接，连线可配置进入/退出动作。插件配置 `<name>_config.json` 与 DLL 同目录，约 2 秒热重载。详见 [插件开发](PlugPet/PP_Patch/README.md)。

## 目录结构

```
仓库根目录/
├─ PlugPet/                 固件与 Windows 源码
│  ├─ PP_drive/             ESP32-S3 固件（PlatformIO / ESP-IDF）
│  ├─ PP_Assistant/         Vue 编辑器、本机服务与串口桥接
│  ├─ PP_Monitor/           Windows 插件宿主
│  ├─ PP_Patch/             插件 ABI、示例及 M/R 插件
│  └─ PP_Tray/              托盘与更新模块
├─ shared/                  上位机与宿主共享串口代码
├─ release/                 免编译运行包（PlugPet.exe、WebUI、Monitor、烧录工具）
│  ├─ Start_WebUI.bat       上位机入口
│  ├─ PP_Monitor/           宿主 + M/R 插件 + 配置
│  └─ sdcard/               TF 卡内容与本地母本
├─ shell/                   外壳零件与 STL 模型
├─ document/                功能指令表、外壳装配说明与项目检查
├─ assets/                  动画素材工程
├─ utils/                   GIF 拆帧、精灵表切片、ESPIMG 转换等工具
├─ build_release.bat        构建上位机、宿主和插件并装配
├─ push_git.bat             推送双仓库
└─ LICENSE                  Apache-2.0
```

## 构建

修改前端后先更新 HTML，再按需运行根目录 `build_release.bat`（会保留已有监控配置、插件参数和 `sdcard/`）：

```bat
pushd PlugPet\PP_Assistant
call npm ci
call npm run build
popd

build_release.bat
build_release.bat "D:\PlugPet 发布"

pushd PlugPet\PP_Monitor
make SHELL=cmd.exe
popd
```

前端需要 Node.js 24，`npm test` 跑测试、`npm run build` 做类型检查并打包；`PlugPet/PP_Assistant/build_host.bat` 用 x64 MinGW-w64 与 .NET Framework 4.x 编译 `PlugPetBus.dll`、`PlugPet.exe`。各项构建与验收命令见 [AGENTS.md](AGENTS.md) 和 [项目检查](document/项目检查.md)。

## 设备端要点

固件由 TF 卡配置驱动：`config.txt` 为 INI 风格，含 `[system]`、`[always]`、`[anim:0..15]`、`[ui:0..7]`、`[img:0..7]`、`[event]` 及触摸阈值等段；`.espimg` 由 32 B 头加像素组成（`format=0` RGB565，`format=1` 带 alpha8）。动画优先级为整段缓存 → 紧凑全帧缓存 → 流式播放，缓存上限 6 MB。描述型 UI 用 `key=value` 描述 240×240 界面，支持 `[rect] [label] [image] [bar] [arc] [line] [button]`、实时信号（`signal=clock|cpu|ram|psram|flash|wifi`）与控件 `rotate` / `mirror`。无线投屏期间暂时遮住桌宠，透明区域在设备上按黑色合成。

常用指令：`sa`（动画）、`su`（界面）、`pl`（图片/预加载）、`ul`（卸载）、`clr`（清除画面）、`ml`（动态组件）、`ev`（事件）、`cn:esp` / `cn:touch` / `cn:ram`、`sr`（重载配置）。完整语法、字段与协议见 [固件说明](PlugPet/PP_drive/README.md)、[功能指令表](document/功能指令表.xlsx) 和 [网络与投屏说明](release/NETWORK.md)。

资源流水线工具（需 Pillow，示例使用项目 `.venv`）：

```bat
.venv\Scripts\python.exe utils\gif2img.py  input.gif  output_dir
.venv\Scripts\python.exe utils\sprite2img.py sheet.png temp\sprite name --frame 72x81 --interval 100
.venv\Scripts\python.exe utils\img2esp.py  output_dir release\sdcard\anim\name -q
```

WebUI 的素材制作页可独立完成 GIF/图片导入、`.espimg` 生成并写入 `config.txt`，无需命令行。

## 插件使用

[听音乐监控](PlugPet/PP_Patch/M_patch/Music%20Monitor/README.md)默认识别 MusicBee 后台播放。在「Monitor 终端」查看分数，在「插件参数」设置播放器和概率。发布配置中，听音乐和全屏观影分别连到金币雨。

发布包默认将 `type` 的打字模式连到[打字机](PlugPet/PP_Patch/R_patch/Typewriter/README.md)：在「插件管理 → 插件参数 → 打字机」设置字号、文字颜色、文本框底色、边框颜色和背景透明度。动画在「响应连线」的进入和退出动作中配置。插件会显示全局按键，输入敏感信息前请暂停监控；只需切换动画时可改接[通用响应](PlugPet/PP_Patch/README.md#通用响应)。宿主 `config.json` 的 `hidden_start`、`analysis_interval_ms`、`min_probability`、`monitors`、`executors`、`bindings`、`links`、`behaviors` 等字段说明见 [PP_Monitor 说明](PlugPet/PP_Monitor/README.md)。

## 已知限制

- **中文显示**：固件不编译中文字库，`font=` 仅 Montserrat ASCII；个别汉字或图标可转为 `.espimg` 用 `[image]` 显示。
- **RTC**：无电池，掉电后需主机用 `cn:rtc` 重设时间（联网后由 NTP 校时）。
- **输入法**：低级键盘钩子读取物理按键，拼音输入会被当作打字。
- **权限**：普通权限收不到管理员程序窗口的按键。
- **观影识别**：支持副屏全屏播放。浏览器需与正在播放的 Windows 媒体会话匹配，站点未提供会话或标题不一致时可能漏判。
- **TF 卡**：仅支持 FAT32（不支持 exFAT），挂载失败不会自动格式化。

## 相关文档

- [固件配置、串口指令与 LVGL 显示](PlugPet/PP_drive/README.md) · [串口功能指令表](document/功能指令表.xlsx)
- [插件宿主时序与配置](PlugPet/PP_Monitor/README.md) · [M/R 插件开发与 ABI](PlugPet/PP_Patch/README.md)
- [WebUI 各页面说明](PlugPet/PP_Assistant/README.md) · [发布目录说明](release/README.md) · [网络与 OTA](release/NETWORK.md)
- [项目检查与实机验收](document/项目检查.md) · [更新日志](CHANGELOG.md)

`push_git.bat` 在本地提交后推送两个仓库，`pre` / `main` 参数分别对应 `yukModule/PlugPet:pre` 与 `ChlorophyTeio/PlugPet-pre:main`。

## License

[Apache-2.0](LICENSE)
