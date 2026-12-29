// 打字监控只记录按键时间，按统计窗口报告 typing 概率。
#include "plugin_api.h"

#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

namespace {

struct Config {
    int typing_min_keys;
    int typing_window_ms;
    int typing_prob;
};

constexpr int kKeyRing = 16;

Config s_cfg;
const plugin_host_api *g_host = nullptr;
bool s_enabled = false;
uint64_t s_key_times[kKeyRing];
int s_key_pos = 0;

/* ---------- 配置解析 ---------- */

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

void parse_config(const char *json)
{
    s_cfg.typing_min_keys = clamp_int(cfg_int(json, "typing_min_keys", 3),
                                      1, kKeyRing);
    s_cfg.typing_window_ms = clamp_int(cfg_int(json, "typing_window_ms", 5000),
                                       500, 60000);
    s_cfg.typing_prob = clamp_int(cfg_int(json, "typing_prob", 88), 0, 100);
}

/* ---------- 插件生命周期 ---------- */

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
    memset(s_key_times, 0, sizeof(s_key_times));
    s_key_pos = 0;
    return 0;
}

void plugin_disable()
{
    s_enabled = false;
}

void plugin_on_key(const plugin_key_event *ev)
{
    if (!s_enabled || ev == nullptr) {
        return;
    }
    // 宿主也会传入 [F11]、[Left]、[Ctrl+C] 等按键标签，不能作为文本统计。
    if (ev->win || ev->ctrl != ev->alt) return;
    bool editing = ev->vk == VK_RETURN || ev->vk == VK_BACK || ev->vk == VK_SPACE;
    bool text = ev->text && ev->text_len > 0 &&
                !(ev->text_len > 1 && ev->text[0] == '[' && ev->text[ev->text_len - 1] == ']');
    if ((editing || text) && g_host && g_host->now_ms) {
        s_key_times[s_key_pos] = g_host->now_ms(g_host->ctx);
        s_key_pos = (s_key_pos + 1) % kKeyRing;
    }
}

void plugin_on_analyze(uint64_t now_ms)
{
    if (!s_enabled) {
        return;
    }

    int keys = 0;
    for (int i = 0; i < kKeyRing; i++) {
        uint64_t t = s_key_times[i];
        if (t != 0 && now_ms >= t &&
            now_ms - t <= static_cast<uint64_t>(s_cfg.typing_window_ms)) {
            keys++;
        }
    }

    if (keys >= s_cfg.typing_min_keys && g_host && g_host->report_probability) {
        int prob = clamp_int(s_cfg.typing_prob + keys, 0, 100);
        g_host->report_probability(g_host->ctx, "typing", prob);
    }
}

int plugin_reconfigure(const char *config_json)
{
    parse_config(config_json);
    return 0;
}

const plugin_port_desc s_outputs[] = {
    {"typing", "打字", "最近窗口内按键数达到 typing_min_keys"},
};

const plugin_manifest s_manifest = {
    "打字监控",
    "根据统计窗口内的文字按键数识别打字。",
    "M",
    0,
    nullptr,
    1,
    s_outputs,
};

const plugin_api s_api = {
    PLUGIN_API_VERSION,
    "type",
    "1.3.0",
    0,                              /* 不需要快速 tick，分析由宿主周期驱动 */
    plugin_init,
    plugin_shutdown,
    plugin_enable,
    plugin_disable,
    plugin_on_key,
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
