#include "media_session.h"
#include <memory>
#include "video_activity.h"
#include "plugin_api.h"

#include <windows.h>
#include <ctype.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

namespace {

constexpr int kMaxExes = 8;
constexpr int kExeLen = 64;

struct ExeList {
    char items[kMaxExes][kExeLen];
    int count;
};

struct Config {
    int prob_player;
    int prob_browser;
    int prob_fullscreen;
    ExeList watch;
    ExeList browser;
};

Config s_cfg;
const plugin_host_api *g_host = nullptr;
bool s_enabled = false;

int clamp_int(int v, int lo, int hi)
{
    return v < lo ? lo : (v > hi ? hi : v);
}

int cfg_int(const char *json, const char *key, int def)
{
    if (json == nullptr || key == nullptr) {
        return def;
    }
    char pat[64];
    snprintf(pat, sizeof(pat), "\"%s\"", key);
    const char *p = strstr(json, pat);
    if (p == nullptr) {
        return def;
    }
    p += strlen(pat);
    while (*p == ' ' || *p == '\t' || *p == '\r' || *p == '\n') {
        p++;
    }
    if (*p != ':') {
        return def;
    }
    p++;
    while (*p == ' ' || *p == '\t' || *p == '\r' || *p == '\n') {
        p++;
    }
    char *end = nullptr;
    long v = strtol(p, &end, 10);
    return end == p ? def : static_cast<int>(v);
}

bool cfg_string(const char *json, const char *key, char *out, int cap)
{
    if (json == nullptr || key == nullptr || out == nullptr || cap <= 0) {
        return false;
    }
    char pat[64];
    snprintf(pat, sizeof(pat), "\"%s\"", key);
    const char *p = strstr(json, pat);
    if (p == nullptr) {
        return false;
    }
    p += strlen(pat);
    while (*p == ' ' || *p == '\t' || *p == '\r' || *p == '\n') {
        p++;
    }
    if (*p != ':') {
        return false;
    }
    p++;
    while (*p == ' ' || *p == '\t' || *p == '\r' || *p == '\n') {
        p++;
    }
    if (*p != '"') {
        return false;
    }
    p++;
    int n = 0;
    while (*p != '\0' && *p != '"') {
        char c = *p++;
        if (c == '\\') {
            char e = *p++;
            switch (e) {
            case 'n': c = '\n'; break;
            case 't': c = '\t'; break;
            case 'r': c = '\r'; break;
            case '"': c = '"'; break;
            case '\\': c = '\\'; break;
            case '/': c = '/'; break;
            default: c = e; break;
            }
        }
        if (n + 1 < cap) {
            out[n++] = c;
        }
    }
    out[n] = '\0';
    return true;
}

void list_add(ExeList *l, const char *s, int len)
{
    while (len > 0 && isspace(static_cast<unsigned char>(*s))) {
        s++;
        len--;
    }
    while (len > 0 && isspace(static_cast<unsigned char>(s[len - 1]))) {
        len--;
    }
    if (len <= 0 || l->count >= kMaxExes) {
        return;
    }
    int n = len < kExeLen - 1 ? len : kExeLen - 1;
    for (int i = 0; i < n; i++) {
        l->items[l->count][i] =
            static_cast<char>(tolower(static_cast<unsigned char>(s[i])));
    }
    l->items[l->count][n] = '\0';
    l->count++;
}

void parse_list(const char *csv, ExeList *l)
{
    l->count = 0;
    if (csv == nullptr) {
        return;
    }
    const char *start = csv;
    for (const char *p = csv;; p++) {
        if (*p == ',' || *p == ';' || *p == '\0') {
            list_add(l, start, static_cast<int>(p - start));
            if (*p == '\0') {
                break;
            }
            start = p + 1;
        }
    }
}

void set_defaults()
{
    s_cfg.prob_player = 95;
    s_cfg.prob_browser = 80;
    s_cfg.prob_fullscreen = 60;
    parse_list("vlc.exe,potplayermini64.exe,potplayermini.exe,mpc-hc64.exe,mpc-hc.exe,mpv.exe",
               &s_cfg.watch);
    parse_list("chrome.exe,msedge.exe,firefox.exe,iexplore.exe,brave.exe,opera.exe",
               &s_cfg.browser);
}

void parse_config(const char *json)
{
    set_defaults();
    s_cfg.prob_player = clamp_int(cfg_int(json, "prob_player", 95), 0, 100);
    s_cfg.prob_browser = clamp_int(cfg_int(json, "prob_browser", 80), 0, 100);
    s_cfg.prob_fullscreen = clamp_int(cfg_int(json, "prob_fullscreen", 60), 0, 100);

    char buf[256];
    if (cfg_string(json, "watch_exe", buf, sizeof(buf))) {
        parse_list(buf, &s_cfg.watch);
    }
    if (cfg_string(json, "browser_exe", buf, sizeof(buf))) {
        parse_list(buf, &s_cfg.browser);
    }
}

bool in_list(const ExeList *l, const char *exe)
{
    if (exe == nullptr || exe[0] == '\0') {
        return false;
    }
    for (int i = 0; i < l->count; i++) {
        if (strcmp(l->items[i], exe) == 0) {
            return true;
        }
    }
    return false;
}

int plugin_init(const plugin_host_api *host, const char *config_json)
{
    if (host == nullptr || host->api_version != PLUGIN_API_VERSION) {
        return 1;
    }
    g_host = host;
    parse_config(config_json);
    return 0;
}

void plugin_shutdown()
{
    g_host = nullptr;
}

int plugin_enable()
{
    s_enabled = true;
    return 0;
}

void plugin_disable()
{
    s_enabled = false;
}

int score(const char *exe, bool playing)
{
    if (!exe || !*exe) return 0;
    if (in_list(&s_cfg.browser, exe)) return playing ? s_cfg.prob_browser : 0;
    if (in_list(&s_cfg.watch, exe)) return s_cfg.prob_player;
    return playing ? s_cfg.prob_fullscreen : 0;
}

struct Analysis {
    int best = 0;
    std::unique_ptr<media::PlaybackSessions> sessions;
};

// Check the exposed window on each screen. A full-screen browser may remain
// visible while keyboard focus moves to a different monitor.
BOOL CALLBACK check_monitor(HMONITOR, HDC, LPRECT screen, LPARAM context)
{
    auto &analysis = *reinterpret_cast<Analysis *>(context);
    HWND window = video::visible_window(*screen);
    if (!video::fullscreen_client(window) || window == GetShellWindow() ||
        window == GetDesktopWindow()) return TRUE;

    wchar_t exe[MAX_PATH];
    char name[128];
    if (!video::executable(window, exe, MAX_PATH) ||
        !WideCharToMultiByte(CP_UTF8, 0, exe, -1, name, sizeof(name), nullptr, nullptr)) return TRUE;
    CharLowerBuffA(name, static_cast<DWORD>(strlen(name)));
    int prob = score(name, true);
    if (prob <= analysis.best) return TRUE;

    wchar_t title[1024];
    if (!GetWindowTextW(window, title, 1024)) return TRUE;
    if (!analysis.sessions) analysis.sessions.reset(new media::PlaybackSessions);
    if (analysis.sessions->playing(exe, title) && video::fullscreen_client(window)) {
        analysis.best = prob;
    }
    return TRUE;
}

void plugin_on_analyze(uint64_t)
{
    if (!s_enabled || !g_host || !g_host->report_probability) return;
    Analysis analysis;
    // Preserve the foreground player rule and the host's simulated player.
    plugin_foreground fg{};
    if (g_host->get_foreground && !g_host->get_foreground(g_host->ctx, &fg)) return;
    if (g_host->is_fullscreen && g_host->is_fullscreen(g_host->ctx)) {
        analysis.best = score(fg.exe, false);
    }
    if (!analysis.best)
        EnumDisplayMonitors(nullptr, nullptr, check_monitor, reinterpret_cast<LPARAM>(&analysis));
    if (analysis.best > 0)
        g_host->report_probability(g_host->ctx, "watching", analysis.best);
}

int plugin_reconfigure(const char *config_json)
{
    parse_config(config_json);
    return 0;
}

const plugin_port_desc s_outputs[] = {
    {"watching", "观影", "前台全屏播放器，或与正在播放的媒体会话匹配的全屏窗口"},
};

const plugin_manifest s_manifest = {
    "全屏观影监控",
    "支持多屏观影。浏览器全屏且匹配正在播放的系统媒体会话时，默认报告 80 分。",
    "M",
    0,
    nullptr,
    1,
    s_outputs,
};

const plugin_api s_api = {
    PLUGIN_API_VERSION,
    "watching",
    "1.3.0",
    0,
    plugin_init,
    plugin_shutdown,
    plugin_enable,
    plugin_disable,
    nullptr,                        /* on_key */
    nullptr,                        /* on_tick */
    plugin_on_analyze,
    plugin_reconfigure,
    &s_manifest,
};

} // namespace

extern "C" __declspec(dllexport) const plugin_api *plugin_get_api(void)
{
    return &s_api;
}
