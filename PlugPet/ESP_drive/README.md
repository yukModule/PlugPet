# ESP32-S3 桌宠 · SD 配置驱动系统

ESP32-S3 上电后读取 `/sdcard/config.txt`，按编号加载动画和界面。Windows 上位机或插件宿主通过 UART0 发送文本命令。用 `cn:esp` 检查握手，收到 `bk:esp` 后发送 `sa:list` 查看已加载的动画。

屏幕、触摸电极、TF 卡和串口的引脚见 [根目录接线表](../../README.md#1-开发板和接线)。

## TF 卡资源目录

将 `release/sdcard/` 内的全部内容复制到 FAT32 TF 卡根目录。断电插卡后上电，检查启动日志中的挂载结果。固件把卡根目录挂载为 `/sdcard`。

如果 TF 卡挂载失败，固件会尝试挂载板载 Flash 的 12 MiB `petdata` 分区，读取其中已有的资源。若仍显示旧动画，请先确认启动日志里实际使用的存储介质。

当前固件已停用旧版串口文件上传和 PSRAM 临时播放入口。`sr` 只会重读设备本地配置。以下路径均相对于卡根目录。

```
/config.txt                     索引配置
/anim/neco_idle/neco_idle_0..9.espimg
/anim/neco_fly/neco_fly_0..7.espimg
/anim/neco_look/neco_look_0..6.espimg
```

`.espimg` = 32B 头（magic/版本/RGB565/大端/宽高/CRC32）+ RGB565 大端像素，
由 `utils/img2esp.py` 生成。

## config.txt

INI 风格：`#`/`;` 开头为注释，路径相对 `/sdcard`。

```ini
[system]              ; 旧 [sys] 仍兼容
bg=000000
mirror=               ; x / y / xy；留空不镜像（屏幕硬件镜像）

[always]              ; 常驻：初始化即加载，ul 不可卸载
lab=anim:1, anim:2    ; <class>:<num>，class = anim/img/ui

[anim:0]              ; 指令 sa:0
name=idle
dir=anim/neco_idle
frames=10
x=48
y=38
w=144
h=163
t=100                 ; ms/frame

[anim:1]
name=fly
dir=anim/neco_fly
frames=8
x=13
y=76
w=214
h=88
t=30

[anim:2]
name=look
dir=anim/neco_look
frames=7
x=72
y=41
w=95
h=158
t=110

# 静态图片（LVGL lv_img）
# [img:0]
# name=logo
# dir=images/logo.espimg   ; 也可写目录，自动找 <dir>/<name>.espimg
# x=0
# y=0
# w=240
# h=40

# UI 文本框（LVGL label）
[ui:0]
lab=Neco Arc
x=79
y=2
w=83
h=24
```

- 动画帧路径：`/sdcard/<dir>/<dir最后一级>_<n>.espimg`
- 动画 `x/y` 省略时居中；`w/h` 省略或 0 时使用原始尺寸
- 静态图片最多 8 个（`[img:0..7]`），UI 标签最多 8 个（`[ui:0..7]`）
- 动画索引范围 `0..15`；`[ui:X]` 的 `lab` 即显示文本

## 串口命令（UART0，115200 8N1）

### 更新 TF 卡配置

### 读取配置

发送 `cfg:read,0` 获取当前挂载存储的 config.txt 快照。设备回复 `cfg:file,<总字节数>,<8位CRC32>,<偏移>,<小写十六进制数据>`，每块最多 96 字节。按已接收的字节数继续发送 `cfg:read,<偏移>`。到达总长度后校验整份文件，大小限制为 1–65536 字节。读会话在末块或空闲超时后释放，不能用 cfg:end 提交。旧版固件需重新构建烧录。

### 实时信号

在 `[label]`、`[button]`、`[bar]` 或 `[arc]` 段内添加 `signal=clock|cpu|ram|psram|flash|wifi`。`clock` 只用于文字或按钮：`text=` 使用 `strftime` 格式（如 `%H:%M:%S`、`%Y-%m-%d`），设备 RTC 未校时显示 `--:--`。其余指标可用于四种控件，`bar` / `arc` 自动显示 0–100 百分比；文字和按钮的 `text=` 可用 `{value}` 表示数值、`{name}` 表示短名称，必须包含 `{value}`。设备每秒采样双核 CPU 占用、内部 RAM 与 PSRAM 堆占用、当前运行固件占应用分区的比例；Wi-Fi 按 RSSI 换算为 0–100%，未连接时为 0%。这些信号字段需要 ppnet-261205 或更新固件；旧的 `rtc=1` label 仍按 `signal=clock` 解释。指标信号每秒刷新；使用 `ef:1,rtc` 还会刷新时钟，关闭时保留时钟文字但指标仍更新。信号控件在界面重建或重新显示时重新绑定，无需重启。

### 组件变换

任意控件段可加 `rotate=0..359`（顺时针角度，默认 0）和 `mirror=x|y|xy`（左右、上下或同时翻转，默认不镜像）。变换绕控件所在的图层框中心，先镜像再旋转；两者可同时使用，适合图片、文字、按钮、进度条、圆弧、矩形和折线。`rotate=` / `mirror=` 需要 ppnet-261207 或更新固件。设备把原控件渲染成带透明通道的 PSRAM 快照，再做最近邻镜像和旋转；分配或渲染失败时保留未变换的原控件。具有实时信号的变换控件会随信号更新重新生成图像，动态 `ml` 组件也可移动/销毁。变换输出可能超出原图框，屏幕外部分会被裁切；示例和描述文件中的 `[system] mirror=` / `rotate=` 仍是整屏硬件设置，与控件字段互不影响。旧固件会忽略控件段内的这两个字段，WebUI 工程请先升级两端再导出使用。

### 组件按键绑定

在 ui 描述文件的组件段内添加 bind=事件号,动作。左、中、右键按下分别为 1、5、9，抬起分别为 0、4、8。动作仅接受 toggle、sa:0 至 sa:15、sa:stop、su:0 至 su:7。例如 bind=1,toggle 让左键按下切换本组件显隐，bind=9,su:2 让右键按下跳转至界面 2。只响应可见页面，组件绑定与 config.txt 全局事件同时有效。可用 ev:1 测试左键按下，ev:0 模拟抬起。

### 增量写入画布

WebUI 通过以下文本协议操作 TF 卡上的 ui/webN.txt。仅允许编号 0–7，单个文本文件最多 64 KiB。需要更新固件后才能使用。

- cfg:image,<CRC32 或 ->,<图片相对路径> 检查 ESPIMG 文件。内嵌图片比较校验值，外部图片仅检查是否存在。不会通过串口传图。
- cfg:webread,<偏移>,<编号> 回读已注册的 webN 界面，响应格式同 cfg:read。
- cfg:web,<字节数>,<界面 CRC32>,<编号>,<原配置 CRC32>[,<旧界面 CRC32>] 开始写入。继续使用 cfg:data 和 cfg:end。在提交前校验设备配置与原界面，防止基于过期快照覆盖数据。
- 新增时先写入界面，再在配置末尾追加索引。已占用编号和同名文件拒绝覆盖。更新已有 webN 时必须提供旧界面 CRC32，仅替换该界面。写入后重新加载；如断电导致新增文件未被索引，先备份并核对同名文件，再手动处理。
- WebUI 提交后回读校验。若提交超时，先重新读取设备，避免重复新增。

### 写入配置

上位机「设备 → 发送配置」只更新卡根目录的 `config.txt`，最大 64 KiB。首次使用需从当前源码构建并烧录固件。图片、动画帧和字体仍通过读卡器更新。

1. 发送 `cfg:begin,<字节数>,<8位十六进制CRC32>`，等待 `cfg:ack,0`。
2. 发送 `cfg:data,<十进制偏移>,<小写十六进制文本>`，每块最多 160 字节原文，等待 `cfg:ack,<下一偏移>`。校验覆盖原文件字节，包括换行。
3. 发送 `cfg:end`。设备校验、写卡并重载，成功回复 `cfg:ok`。收到 `cfg:err,<原因>` 或超时后从头重试。传输中断 10 秒后释放接收缓存。

重载会停止当前播放。用 `sa:list` 查看动画，或用 `ev:12` 测试开机动作。

规范见 `document/功能指令表.xlsx`：

| 命令 | 行为 |
|---|---|
| `sa:<idx>[,<x>,<y>,<m>,<times>,<stop>,<clean>,<back>[,<ov>]]` | 播放动画，可指定位置、镜像、次数/结束帧/清除帧、完成回包及画面叠加（整段缓存则不读 SD；长动画按帧读取 TF 卡） |
| `sa:stop` | 停止动画；非常驻缓存释放，常驻缓存保留 |
| `clr:ui` / `clr:anim` / `clr:img` / `clr:all` | 仅隐藏当前界面、动画、图片或全部画面；保留资源缓存、播放状态和动态组件 |
| `sa:list` | 打印动画索引/帧数/位置/t/缓存状态 |
| `pl:anim,<n>` / `pl:ui,<n>` | 预加载动画或界面 |
| `pl:img,<n>` | 预加载图片 |
| `pl:img,<n>,<x>,<y>,<w>,<h>,<mirror>,<ov>` | 读完图片索引后立即显示，可定位、缩放、镜像或叠加 |
| `ul:anim,<n>` / `ul:img,<n>` / `ul:ui,<n>` | 卸载资源；常驻的拒绝 |
| `ul:all` | 卸载所有非常驻资源 |
| `cn:ram` | 查询 PSRAM，应答 `bk:ram,<百分比>\n` |
| `cn:esp` | 握手，应答 `bk:esp\n`（旧 `cn esp` → `bk esp\n`） |
| `cn:touch` | 返回三路触摸状态，供 PC_Assistant 的「触摸监控」读取 |
| `sr` | 重新读取 `config.txt`、重建控件、重新预加载常驻 |
| `help` / `?` | 命令帮助 |

触摸应答是 `bk:touch,<按下阈值%>,<松开阈值%>,<方向>,...`。后续按左、中、右顺序
各返回一组 `GPIO,原始计数,中值滤波计数,开机基线,按下状态`。方向为 `1`，表示触摸时
计数上升。按下状态为 `0` 或 `1`，基线为 `0` 表示尚无有效校准。

`sa` 字段：

| 字段 | 说明 |
|---|---|
| `idx` | 动画索引（`[anim:idx]`） |
| `x,y` | 本次播放位置；留空用配置默认值 |
| `m` | 镜像：`x` / `y` / `xy`；留空不镜像 |
| `times` | 播放次数；`0` 或留空 = 无限循环 |
| `stop` | 播完指定次数后：`0` 继续播放，`1` 停在最后一帧 |
| `back` | 非空（如 `b`）= 播完后串口返回 `sa:<idx> over\n` |
| `ov` | 第 9 个字段：`1` 保留已有画面并叠加到最上层，`0` 先替换整屏；留空保持旧规则 |

示例：

```text
sa:1,0,0,,2,0      在 (0,0) 播放 1 号动画 2 次，完成后继续
sa:1,2,3,x,2,0     在 (2,3) 播放 2 次，沿 x 轴镜像
sa:1,0,0,xy,1,0    在 (0,0) 播放 1 次，xy 都镜像
sa:1,0,0,,2,1      播放 2 次后停止（停在最后一帧）
sa:1,0,0,,2,0,b    播放 2 次后返回 "sa:1 over"，继续播放
sa:1,30,40,xy,1,5,2,b,1  位置 (30,40)、双向镜像、叠加播放一次，结束帧 5、清除帧 2 并回报
pl:img,0,20,30,120,60,x,1  显示 0 号图片到 (20,30)，缩放到 120×60，左右镜像并叠加
su:2,1,1,-8,12     将 2 号界面上层叠加到 (-8,12)，保留已有画面
```

- 固定命令（`sa:stop`/`sa:list`/`sr`/`help`/`cn:ram`/`cn:esp`/`ul:all`）最后字符到达即执行；
  `sa:`/`pl:`/`ul:`/`cn:`/`clr:` 参数指令在最后一个字节后 **50ms 静默**提交（串口助手不回车也可用），带回车也兼容。
- 兼容全角字符（`ｓａ：１` → `sa:1`）；未知命令打印帮助。

**画面位置、缩放与叠加（ppnet-261208）**

- 动画第 9 字段 `ov` 缺省时沿用旧的动画/界面互斥与层级逻辑；显式写 `ov=0` 会停止当前动画、隐藏已有界面和图片，再显示目标；显式 `ov=1` 会把目标移到最前并保留已有画面。动画叠加会把发起前的整屏冻结为背景快照，再在该背景上播放新动画，旧动画不会继续运动。
- `pl:img` 只有编号时仍是旧版预载命令。完整形式固定为 7 个逗号分隔参数（编号、X、Y、宽、高、镜像、`ov`），解析后重读图片索引并显示；X/Y 留空沿用配置，宽高留空或 `0` 使用原图，填 1–240 会同时缩放宽高。显式叠加图片可压在继续播放的动画或已有界面上，非叠加则先替换整屏。
- `su:idx,lv,ov,x,y` 的 `lv` 只允许 `0`（动画下层）或 `1`（动画上层），`ov=1` 时显式叠加自动置顶并保留已有内容，`ov=0` 时替换。`x,y` 可为 `-240..239` 的整数偏移，留空为 0。旧的 `su:idx`、`su:idx,lv` 不携带显式叠加，仍按旧互斥规则显示。
- 三类显式叠加的 `x,y` 都使用 240×240 屏幕坐标，可为负值实现部分出屏；图片宽高上限 240，镜像仅接受 `x`、`y`、`xy` 或留空。`pl:img` 的完整格式或多写的字段不合法时不会修改当前画面。`ml` 动态组件不受这些换屏命令管理，原有缓存/资源管理规则不变。
- **清除画面（ppnet-261209）**：`clr:ui`、`clr:anim`、`clr:img`、`clr:all` 只隐藏对应显示层，不释放素材缓存、不删除动态组件；`clr:anim` 会停止当前动画播放并隐藏动画叠加冻结的背景。清除后仍可用相应显示指令重新显示，`su`/`sa`/完整参数 `pl:img` 的 `ov=1` 也可在清理后的画面上叠加。
- **无线投屏透明度（ppnet-261210）**：`/cast` 只接受普通 JPEG，或 `PPA0` 加 14400 字节四级 alpha 掩码再跟 JPEG；后者在黑底上按透明度合成，投屏期间不保留或合成桌宠底层。旧客户端的 `PPA1` 叠加包不再接受。浏览器与 Windows 后台串流均已移除「叠加显示」；背景抠色仍可让透明区域显示为纯黑、半透明边缘与黑色混合。投屏结束或断线约 3 秒后照常恢复之前的显示。指令中的 `sa` / `su` / `pl:img` 叠加是显示层功能，与这里的 `/cast` 投屏无关。

## 资源策略（多动画缓存 + 常驻/预加载）

- 每个 `[anim:X]` 有独立缓存。短动画把基础帧整段缓存到 PSRAM（最多 64 帧，且不超过动画缓存预算的一半），播放和切换只换 LVGL 描述符，**不再读取 SD**。
- 超过 64 帧或整段超出预算的动画只缓存首帧，其余帧用两块 PSRAM 缓冲按播放顺序从 TF 卡流式读取，不再截断。镜像在解码时直接处理；首帧之后的播放速度受 TF 读取速度限制。流式帧缺失或 CRC 错误时保留最后显示帧并停止推进。
- 流式路径在播放开始时顺序扫描一次帧目录，记录每帧起始簇和大小，再沿 FAT32 链合并连续簇，用 32 KB 内部 DMA 缓冲按物理扇区批量读取；首帧也复用该路径。仅在 FAT32 TF 卡上启用，映射建立失败或使用内部 Flash 资源时回退到 VFS 读取。512 B 簇卡上的 90 帧 240×240 动画实测约 14 帧/秒，低于配置的 20 帧/秒仍受逐帧绘制与刷屏耗时限制。
- 整段缓存使用不镜像的基础帧，`x` 变体在后台预加载时生成（启动阶段跳过），其它缺失的 `x / y / xy` 变体在播放时按需生成并缓存。镜像不额外读取 SD。
- **常驻**：`[always] lab=anim:1, anim:2` 在 `sr`/上电后自动加载并 `pinned`；
  `ul` 与 LRU 都不会卸载它。只有 `sr` 会重建（随后重新预加载）。
- **预加载**：`pl:anim,N` 立即加载但**不 pin**，之后可被 `ul` 或内存不足时的 LRU 淘汰。
- **卸载**：`ul:anim,N` / `ul:img,N` / `ul:ui,N`；`ul:all` 卸载所有非常驻资源。
- **内存上限**：动画缓存共 6MB（含流式双缓冲的预留）。短动画整段缓存需要超过 6MB 的一半时会改为只缓存首帧并流式播放，为常驻和其它动作留出空间。超限时按 LRU 淘汰非常驻、非当前播放的动画缓存。分配失败时镜像回退为不镜像并告警。
- `sa:stop` 停止播放并释放当前非常驻动画缓存；常驻缓存保留。`stop=1` 播完停在最后一帧并保留缓存。
- **PSRAM 查看**：`cn:ram` 应答 `bk:ram,<百分比>`；串口日志同时打印 used/total/free
  与每个动画缓存的帧数/字节/pin 状态。
- 静态图片在配置加载时读入并作为 LVGL `lv_img` 显示；`ul:img` 可卸载，`pl:img` 重建，
  `sr` 全部释放重载。
- 屏幕镜像 `[system] mirror=` 走 ST7789 MADCTL，和动画资源镜像互不影响。
- 帧缺失/CRC 错误会放弃本次加载并打印具体路径。

## LVGL UI

- 依赖：`main/idf_component.yml` 声明 `lvgl/lvgl: ^8.3.0`，实际拉取 **8.4.0** 到 `managed_components/`。
- 精简配置（`sdkconfig.defaults`）：RGB565、`LV_COLOR_16_SWAP=y`、48KB 内存、Montserrat 14，
  关闭示例/透明屏（16 位色透明屏会变成 3 字节 ARGB8565 缓冲）。
- 渲染结构：
  - 背景色 = `[system] bg`（兼容 `[sys]`）；
  - 每个 `[img:X]` 是一个 LVGL `lv_img`；
  - 动画是一个 LVGL `lv_img`，每帧通过 `lv_img_set_src()` 切换；
  - 每个 `[ui:X]` 是一个 LVGL `lv_label`（深色框、蓝边，文本居中）；
  - LVGL `full_refresh=1`，整屏渲染到 `s_lcd_fb`（面板字节序）后统一刷屏。
- 移动 UI：`lv_obj_set_pos()` / `lv_anim`；动画帧数据坐标/镜像已在加载阶段处理。
- **镜像说明**：LVGL 8.4 的 `lv_img_set_zoom` 是 `uint16_t`，不支持负缩放/翻转；
  因此镜像用 PSRAM 变体缓存实现（x/y/xy 预生成），不依赖 LVGL 变换。
- 启动自检：`ui check[0]: 'Neco Arc' (79,2)-(161,25), nonblack=...`。

## 编译 / 烧录 / 监视

只想烧录现成镜像时，可直接运行发布包的 `release\PlugPetFlash.exe [COM口]`。烧录器内置引导程序、分区表、诊断镜像、Python 和 esptool。正式应用优先读取 `release/ESP_Firmware/firmware.bin`，单独复制 EXE 时使用内置应用。默认使用随包镜像；需要更新发布文件时先执行 `PlugPetFlash.exe --stage`。

网络、自动校时与 OTA 已集成在默认环境中。参见 [网络版使用说明](../../release/NETWORK.md)。

### VS Code + PlatformIO

安装 **PlatformIO IDE** 扩展，在 VS Code 打开 `PlugPet/ESP_drive/`，选择环境
`esp32s3_n16r8`。按 **Build → Upload → Monitor** 编译、烧录并查看 UART0
日志。首次编译会自动安装工具链和 LVGL 8.4.0。

```sh
pio run -e esp32s3_n16r8                           # 编译
pio device list                        # 查看串口
pio run -e esp32s3_n16r8 -t upload --upload-port COM7  # 把 COM7 换成实际端口
pio device monitor -e esp32s3_n16r8 --port COM7       # 115200
```

- 编译产物位于 `.pio/build/esp32s3_n16r8/`。`firmware.bin` 是应用镜像。首次烧录请使用 **Upload**，它也会写入 bootloader 和分区表。
- `platformio.ini` 固定 espressif32 6.11.0 和 ESP-IDF 5.4.2。`boards/plugpet_n16r8.json` 定义 16 MB Flash，`sdkconfig.defaults.esp32s3` 启用 Octal PSRAM。引脚集中在 `main/board_pins.h`。
- CH340N 板若上传停在 `Connecting…`，先关闭串口监视，再按住 BOOT、按一下 RESET、松开 BOOT 后上传。烧录完成后若未自动重启，再按一下 RESET。

#### Windows 首次配置缺少组件管理器

如果 CMake 报 `No module named 'idf_component_manager'`，在 VS Code 的 PowerShell
终端中，把缺少的依赖装进日志显示的 ESP-IDF 虚拟环境。以下是默认安装路径。

```powershell
$idfPython = "$env:USERPROFILE\.platformio\penv\.espidf-5.4.2\Scripts\python.exe"
& $idfPython -m pip install "idf-component-manager~=1.5.2"
& $idfPython -c "import idf_component_manager.prepare_components; print('IDF component manager OK')"
```

看到 `IDF component manager OK` 后，先在 PlatformIO 点 **Build**，通过后再点 **Upload**。
`Could NOT find Git` 是单独的警告。可在 Windows 终端用 `git --version` 检查
Git 是否在 PATH 中。安装 Git 或改完 PATH 后，完全退出并重开 VS Code。

### 逐路触摸阈值

默认按下阈值为 15%，松开阈值为 5%。在资源目录的
`config.txt` 中可按需覆盖某一路。每行依次填写按下百分比和松开百分比，要求
`1 ≤ 松开 < 按下 ≤ 100`。下例把左路调到 12% / 4%，中路调到 18% / 6%。

```ini
[touch]
left=12,4
middle=18,6
```

省略的通道使用默认值。更新卡上配置并重启后，在 Windows 上位机的「触摸监控」查看三路实际阈值。

### 原生 ESP-IDF

在 ESP-IDF 5.4.4 命令提示符进入 `PlugPet/ESP_drive/`。两种构建方式共用
`main/`、`sdkconfig.defaults` 和 `partitions.csv`。

```bat
build.bat
flash.bat COM7
flash.bat COM7 115200
monitor.bat COM7
```

没有 `sdkconfig` 时，`build.bat` 初始化 ESP32-S3 配置。已有配置时按配置
继续增量构建。烧录默认波特率为 `460800`，连接不稳时可用第二个参数调整。

实测（COM6，按功能指令表）：

```
config loaded: 3 anim(s), 0 img(s), 1 ui(s), bg=0x000000, mirror=none, always=2
[always] anim [1] fly pinned ... (1205248 B)
[always] anim [2] look pinned ... (840560 B)
ui check[0]: 'Neco Arc' (79,2)-(161,25), nonblack=1992
cn:ram             -> bk:ram,25   (常驻 fly+look 已加载)
pl:anim,0          -> cached idle (10 frames, 1833 KB), cn:ram -> bk:ram,48
sa:0,0,0,,1,1,b    -> cache=reused, "sa:0 over", stopped
ul:anim,0          -> released 1791 KB, cn:ram -> bk:ram,25
ul:anim,1          -> pinned by [always], refused
sa:1,0,0,x,1,1,b   -> mirror x variant reused, instant, "sa:1 over"
ul:ui,0 / pl:ui,0  -> label released/recreated
ul:all             -> keep pinned anim 1/2, release non-pinned
cn:esp -> bk:esp   ; cn esp -> bk esp (PC_Monitor 兼容)
sr                 -> reload + re-pin always (播放中也可安全重建)
```
